import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";

type GateType = "MODERATION" | "COPYRIGHT";
type ReleaseDecision = "ALLOW" | "HOLD" | "REMOVE";
type ReviewerCapability = "MODERATION_RELEASE" | "COPYRIGHT_CLEARANCE";

export type PlaybackWriteFailureCode =
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_SOURCE"
  | "REVIEWER_AUTHORITY_REQUIRED"
  | "CONFLICT"
  | "INVALID_DECISION_CHAIN"
  | "WRITE_FAILED";

export type PlaybackWriteResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: PlaybackWriteFailureCode }>;

export type GrantPlaybackReviewerInput = Readonly<{
  actorUserId: string;
  reviewerUserId: string;
  authorityPolicyVersion: string;
  moderationCaseId?: string;
  copyrightClaimId?: string;
  expiresAt?: Date | null;
}>;

export type RevokePlaybackReviewerInput = Readonly<{
  actorUserId: string;
  assignmentId: string;
}>;

export type AppendPlaybackReleaseDecisionInput = Readonly<{
  actorUserId: string;
  videoId: string;
  gateType: GateType;
  decision: ReleaseDecision;
  policyVersion: string;
  reasonCode: string;
  authorityPolicyVersion: string;
  moderationCaseId?: string;
  copyrightClaimId?: string;
  evidenceReference?: string | null;
  evidenceSha256?: string | null;
}>;

type Dependencies = Readonly<{
  database: PrismaClient;
  now?: () => Date;
}>;

const MODERATION_CAPABILITY = "video.moderation.release";
const COPYRIGHT_CAPABILITY = "video.copyright.clearance";
const ACTIVE_MODERATION_CASE_STATUSES = ["OPEN", "REVIEWING"] as const;
const ACTIVE_COPYRIGHT_CLAIM_STATUSES = ["OPEN", "NEEDS_INFORMATION", "REVIEWING"] as const;

function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128;
}

function validPolicyVersion(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 64;
}

function validReasonCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(value);
}

function validClock(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function databaseFailure(error: unknown): PlaybackWriteFailureCode {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (code === "P2002" || code === "P2034" || code === "P2004" || code === "P2010") {
      return "CONFLICT";
    }
  }
  return "WRITE_FAILED";
}

function adminEligible(user: { role: string; isBanned: boolean; isEmailVerified: boolean } | null): boolean {
  return !!user && !user.isBanned && user.isEmailVerified && (user.role === "ADMIN" || user.role === "SUPERADMIN");
}

function accountEligible(user: { isBanned: boolean; isEmailVerified: boolean } | null): boolean {
  return !!user && !user.isBanned && user.isEmailVerified;
}

async function takeTransactionLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
  // Parameterized PostgreSQL transaction-scoped advisory lock. Hash collisions can only
  // serialize unrelated writes; they cannot weaken authorization or split a decision chain.
  await tx.$queryRawUnsafe<Array<{ locked: boolean }>>(
    "SELECT pg_advisory_xact_lock(hashtext($1)) IS NULL AS locked",
    key,
  );
}

function oneScope(input: Pick<GrantPlaybackReviewerInput, "moderationCaseId" | "copyrightClaimId">):
  | { capability: ReviewerCapability; scopeId: string }
  | null {
  const hasModeration = validId(input.moderationCaseId);
  const hasCopyright = validId(input.copyrightClaimId);
  if (hasModeration === hasCopyright) return null;
  return hasModeration
    ? { capability: "MODERATION_RELEASE", scopeId: input.moderationCaseId as string }
    : { capability: "COPYRIGHT_CLEARANCE", scopeId: input.copyrightClaimId as string };
}

export function createPlaybackWriteServices(dependencies: Dependencies) {
  const database = dependencies.database;
  const clock = dependencies.now ?? (() => new Date());

  async function grantPlaybackReviewerCapability(
    input: GrantPlaybackReviewerInput,
  ): Promise<PlaybackWriteResult<{ assignmentId: string; capability: ReviewerCapability }>> {
    if (
      !input ||
      !validId(input.actorUserId) ||
      !validId(input.reviewerUserId) ||
      input.actorUserId === input.reviewerUserId ||
      !validPolicyVersion(input.authorityPolicyVersion)
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    const scope = oneScope(input);
    if (!scope) return { ok: false, code: "INVALID_INPUT" };

    const now = clock();
    if (!validClock(now)) return { ok: false, code: "INVALID_INPUT" };
    const expiresAt = input.expiresAt ?? null;
    if (expiresAt !== null && (!validClock(expiresAt) || expiresAt.getTime() <= now.getTime())) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    try {
      return await database.$transaction(async (tx) => {
        await takeTransactionLock(tx, "playback-reviewer-scope:" + scope.scopeId);

        const [grantor, reviewer] = await Promise.all([
          tx.user.findUnique({
            where: { id: input.actorUserId },
            select: { id: true, role: true, isBanned: true, isEmailVerified: true },
          }),
          tx.user.findUnique({
            where: { id: input.reviewerUserId },
            select: { id: true, email: true, isBanned: true, isEmailVerified: true },
          }),
        ]);
        if (!grantor) return { ok: false as const, code: "UNAUTHORIZED" as const };
        if (!adminEligible(grantor)) return { ok: false as const, code: "FORBIDDEN" as const };
        if (!reviewer || !accountEligible(reviewer)) return { ok: false as const, code: "FORBIDDEN" as const };

        if (scope.capability === "MODERATION_RELEASE") {
          const source = await tx.moderationCase.findUnique({
            where: { id: scope.scopeId },
            select: {
              id: true,
              assignedToUserId: true,
              video: { select: { channel: { select: { ownerUserId: true } } } },
            },
          });
          if (!source) return { ok: false as const, code: "NOT_FOUND" as const };
          if (
            source.assignedToUserId !== reviewer.id ||
            source.video.channel.ownerUserId === reviewer.id
          ) {
            return { ok: false as const, code: "INVALID_SOURCE" as const };
          }
        } else {
          const source = await tx.copyrightClaim.findUnique({
            where: { id: scope.scopeId },
            select: {
              id: true,
              reviewedByUserId: true,
              claimantEmail: true,
              video: { select: { channel: { select: { ownerUserId: true } } } },
            },
          });
          if (!source) return { ok: false as const, code: "NOT_FOUND" as const };
          if (
            source.reviewedByUserId !== reviewer.id ||
            source.video.channel.ownerUserId === reviewer.id ||
            source.claimantEmail.trim().toLowerCase() === reviewer.email.trim().toLowerCase()
          ) {
            return { ok: false as const, code: "INVALID_SOURCE" as const };
          }
        }

        const activeAssignment = await tx.playbackReviewerCapabilityAssignment.findFirst({
          where: scope.capability === "MODERATION_RELEASE"
            ? { moderationCaseId: scope.scopeId, capability: scope.capability, revokedAt: null }
            : { copyrightClaimId: scope.scopeId, capability: scope.capability, revokedAt: null },
          select: { id: true },
        });
        if (activeAssignment) return { ok: false as const, code: "CONFLICT" as const };

        const assignment = await tx.playbackReviewerCapabilityAssignment.create({
          data: {
            userId: reviewer.id,
            grantedByUserId: grantor.id,
            capability: scope.capability,
            moderationCaseId: scope.capability === "MODERATION_RELEASE" ? scope.scopeId : null,
            copyrightClaimId: scope.capability === "COPYRIGHT_CLEARANCE" ? scope.scopeId : null,
            authorityPolicyVersion: input.authorityPolicyVersion.trim(),
            assignedAt: now,
            expiresAt,
          },
          select: { id: true },
        });

        await writeAdminAuditEvent(tx, {
          actorUserId: grantor.id,
          action: "PLAYBACK_REVIEWER_CAPABILITY_GRANTED",
          resourceType: "PLAYBACK_REVIEWER_ASSIGNMENT",
          resourceId: assignment.id,
          metadata: {
            capability: scope.capability,
            reviewerUserId: reviewer.id,
            scopeId: scope.scopeId,
            authorityPolicyVersion: input.authorityPolicyVersion.trim(),
            expiresAt: expiresAt?.toISOString() ?? null,
          },
        });

        return { ok: true as const, value: { assignmentId: assignment.id, capability: scope.capability } };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  async function revokePlaybackReviewerCapability(
    input: RevokePlaybackReviewerInput,
  ): Promise<PlaybackWriteResult<{ assignmentId: string; revokedAt: Date }>> {
    if (!input || !validId(input.actorUserId) || !validId(input.assignmentId)) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    const now = clock();
    if (!validClock(now)) return { ok: false, code: "INVALID_INPUT" };

    try {
      return await database.$transaction(async (tx) => {
        await takeTransactionLock(tx, "playback-reviewer-assignment:" + input.assignmentId);
        const actor = await tx.user.findUnique({
          where: { id: input.actorUserId },
          select: { id: true, role: true, isBanned: true, isEmailVerified: true },
        });
        if (!actor) return { ok: false as const, code: "UNAUTHORIZED" as const };
        if (!adminEligible(actor)) return { ok: false as const, code: "FORBIDDEN" as const };

        const assignment = await tx.playbackReviewerCapabilityAssignment.findUnique({
          where: { id: input.assignmentId },
          select: {
            id: true,
            userId: true,
            capability: true,
            moderationCaseId: true,
            copyrightClaimId: true,
            revokedAt: true,
          },
        });
        if (!assignment) return { ok: false as const, code: "NOT_FOUND" as const };
        if (assignment.revokedAt !== null) return { ok: false as const, code: "CONFLICT" as const };

        const changed = await tx.playbackReviewerCapabilityAssignment.updateMany({
          where: { id: assignment.id, revokedAt: null },
          data: { revokedAt: now },
        });
        if (changed.count !== 1) return { ok: false as const, code: "CONFLICT" as const };

        await writeAdminAuditEvent(tx, {
          actorUserId: actor.id,
          action: "PLAYBACK_REVIEWER_CAPABILITY_REVOKED",
          resourceType: "PLAYBACK_REVIEWER_ASSIGNMENT",
          resourceId: assignment.id,
          metadata: {
            capability: assignment.capability,
            reviewerUserId: assignment.userId,
            moderationCaseId: assignment.moderationCaseId,
            copyrightClaimId: assignment.copyrightClaimId,
          },
        });

        return { ok: true as const, value: { assignmentId: assignment.id, revokedAt: now } };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  async function appendPlaybackReleaseDecision(
    input: AppendPlaybackReleaseDecisionInput,
  ): Promise<PlaybackWriteResult<{ decisionId: string; sequence: number; supersedesDecisionId: string | null }>> {
    if (
      !input ||
      !validId(input.actorUserId) ||
      !validId(input.videoId) ||
      !validPolicyVersion(input.policyVersion) ||
      !validPolicyVersion(input.authorityPolicyVersion) ||
      !validReasonCode(input.reasonCode) ||
      !["MODERATION", "COPYRIGHT"].includes(input.gateType) ||
      !["ALLOW", "HOLD", "REMOVE"].includes(input.decision)
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    const moderationGate = input.gateType === "MODERATION";
    const sourceId = moderationGate ? input.moderationCaseId : input.copyrightClaimId;
    if (
      !validId(sourceId) ||
      (moderationGate ? validId(input.copyrightClaimId) : validId(input.moderationCaseId))
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    if (
      input.evidenceReference !== undefined &&
      input.evidenceReference !== null &&
      (typeof input.evidenceReference !== "string" || input.evidenceReference.trim().length === 0 || input.evidenceReference.length > 512)
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    if (
      input.evidenceSha256 !== undefined &&
      input.evidenceSha256 !== null &&
      (typeof input.evidenceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(input.evidenceSha256))
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    const now = clock();
    if (!validClock(now)) return { ok: false, code: "INVALID_INPUT" };
    const capability: ReviewerCapability = moderationGate ? "MODERATION_RELEASE" : "COPYRIGHT_CLEARANCE";
    const capabilityName = moderationGate ? MODERATION_CAPABILITY : COPYRIGHT_CAPABILITY;

    try {
      return await database.$transaction(async (tx) => {
        // The transaction-scoped lock serializes writers; READ COMMITTED ensures the next statement
        // sees the preceding writer's committed head after any lock wait.
        await takeTransactionLock(tx, "playback-release:" + input.videoId + ":" + input.gateType);

        const video = await tx.video.findUnique({
          where: { id: input.videoId },
          select: { id: true, channel: { select: { ownerUserId: true } } },
        });
        if (!video) return { ok: false as const, code: "NOT_FOUND" as const };

        const actor = await tx.user.findUnique({
          where: { id: input.actorUserId },
          select: { id: true, email: true, isBanned: true, isEmailVerified: true },
        });
        if (!actor) return { ok: false as const, code: "UNAUTHORIZED" as const };
        if (!accountEligible(actor) || actor.id === video.channel.ownerUserId) {
          return { ok: false as const, code: "FORBIDDEN" as const };
        }

        if (moderationGate) {
          const source = await tx.moderationCase.findUnique({
            where: { id: sourceId as string },
            select: { id: true, videoId: true, status: true, assignedToUserId: true },
          });
          if (!source) return { ok: false as const, code: "NOT_FOUND" as const };
          if (
            source.videoId !== video.id ||
            !["ACTIONED", "DISMISSED"].includes(source.status) ||
            source.assignedToUserId !== actor.id
          ) {
            return { ok: false as const, code: "INVALID_SOURCE" as const };
          }
          const unresolved = await tx.moderationCase.findFirst({
            where: { videoId: video.id, status: { in: [...ACTIVE_MODERATION_CASE_STATUSES] } },
            select: { id: true },
          });
          if (unresolved) return { ok: false as const, code: "INVALID_SOURCE" as const };
        } else {
          const source = await tx.copyrightClaim.findUnique({
            where: { id: sourceId as string },
            select: { id: true, videoId: true, status: true, reviewedByUserId: true, claimantEmail: true },
          });
          if (!source) return { ok: false as const, code: "NOT_FOUND" as const };
          if (
            source.videoId !== video.id ||
            !["RESOLVED", "DISMISSED"].includes(source.status) ||
            source.reviewedByUserId !== actor.id ||
            source.claimantEmail.trim().toLowerCase() === actor.email.trim().toLowerCase()
          ) {
            return { ok: false as const, code: "INVALID_SOURCE" as const };
          }
          const unresolved = await tx.copyrightClaim.findFirst({
            where: { videoId: video.id, status: { in: [...ACTIVE_COPYRIGHT_CLAIM_STATUSES] } },
            select: { id: true },
          });
          if (unresolved) return { ok: false as const, code: "INVALID_SOURCE" as const };
        }

        const assignment = await tx.playbackReviewerCapabilityAssignment.findFirst({
          where: moderationGate
            ? {
                userId: actor.id,
                capability,
                moderationCaseId: sourceId as string,
                copyrightClaimId: null,
                authorityPolicyVersion: input.authorityPolicyVersion.trim(),
                assignedAt: { lte: now },
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              }
            : {
                userId: actor.id,
                capability,
                copyrightClaimId: sourceId as string,
                moderationCaseId: null,
                authorityPolicyVersion: input.authorityPolicyVersion.trim(),
                assignedAt: { lte: now },
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              },
          select: { id: true },
        });
        if (!assignment) return { ok: false as const, code: "REVIEWER_AUTHORITY_REQUIRED" as const };

        const history = await tx.videoPlaybackReleaseDecision.findMany({
          where: { videoId: video.id, gateType: input.gateType },
          orderBy: { sequence: "asc" },
          select: { id: true, sequence: true, supersedesDecisionId: true },
        });
        let previousId: string | null = null;
        for (let index = 0; index < history.length; index += 1) {
          const row = history[index];
          if (row.sequence !== index + 1 || row.supersedesDecisionId !== previousId) {
            return { ok: false as const, code: "INVALID_DECISION_CHAIN" as const };
          }
          previousId = row.id;
        }
        const head = history.length === 0 ? null : history[history.length - 1];
        const sequence = history.length + 1;

        const release = await tx.videoPlaybackReleaseDecision.create({
          data: {
            videoId: video.id,
            gateType: input.gateType,
            decision: input.decision,
            sequence,
            policyVersion: input.policyVersion.trim(),
            reasonCode: input.reasonCode,
            decidedByUserId: actor.id,
            reviewerCapability: capabilityName,
            authorityPolicyVersion: input.authorityPolicyVersion.trim(),
            moderationCaseId: moderationGate ? sourceId as string : null,
            copyrightClaimId: moderationGate ? null : sourceId as string,
            supersedesDecisionId: head?.id ?? null,
            evidenceReference: input.evidenceReference ?? null,
            evidenceSha256: input.evidenceSha256 ?? null,
            decidedAt: now,
          },
          select: { id: true, sequence: true, supersedesDecisionId: true },
        });

        await writeAdminAuditEvent(tx, {
          actorUserId: actor.id,
          action: "PLAYBACK_RELEASE_DECISION_RECORDED",
          resourceType: "VIDEO_PLAYBACK_RELEASE_DECISION",
          resourceId: release.id,
          metadata: {
            videoId: video.id,
            gateType: input.gateType,
            decision: input.decision,
            sequence: release.sequence,
            sourceId: sourceId as string,
            reasonCode: input.reasonCode,
            policyVersion: input.policyVersion.trim(),
            authorityPolicyVersion: input.authorityPolicyVersion.trim(),
            evidenceSha256: input.evidenceSha256 ?? null,
          },
        });

        return {
          ok: true as const,
          value: {
            decisionId: release.id,
            sequence: release.sequence,
            supersedesDecisionId: release.supersedesDecisionId,
          },
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  return {
    grantPlaybackReviewerCapability,
    revokePlaybackReviewerCapability,
    appendPlaybackReleaseDecision,
  };
}

const defaultServices = createPlaybackWriteServices({ database: prisma });

export const grantPlaybackReviewerCapability = defaultServices.grantPlaybackReviewerCapability;
export const revokePlaybackReviewerCapability = defaultServices.revokePlaybackReviewerCapability;
export const appendPlaybackReleaseDecision = defaultServices.appendPlaybackReleaseDecision;
