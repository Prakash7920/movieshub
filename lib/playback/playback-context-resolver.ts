import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type {
  PlaybackAuthorizationContext,
  PlaybackReleaseDecision as PolicyReleaseDecision,
} from "./playback-authorization";
import { getApiSession } from "@/lib/security/api-session";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { hashShareSecret, isWellFormedShareSecret } from "@/lib/security/share-secret";
import type { PlaybackVersionBinding } from "./playback-delivery-adapter";

type ApiSession = Awaited<ReturnType<typeof getApiSession>>;

export type ResolvePlaybackContextInput = Readonly<{
  videoId: string;
  /** Raw bearer secret supplied by a trusted same-origin server handler only. */
  unlistedShareSecret?: unknown;
  /** Server-derived client identifier (for example, trusted edge IP); never body/query data. */
  rateLimitIdentifier?: string;
}>;

export type PlaybackContextFailureCode =
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "VIDEO_NOT_FOUND"
  | "ASSET_SOURCE_UNBOUND"
  | "RENDITION_NOT_BOUND"
  | "INVALID_SHARE_CREDENTIAL"
  | "RATE_LIMITED"
  | "CONTEXT_UNAVAILABLE";

export type PlaybackContextResolution =
  | Readonly<{
      ok: true;
      context: PlaybackAuthorizationContext;
      /** Server-internal references only. Never serialize these to a client. */
      internalVersionRefs: Readonly<{
        assetId: string | null;
        uploadIntentId: string | null;
        sourceVersionId: string | null;
        sourceObjectKey: string | null;
        sourceObjectVersion: string | null;
        sourceSha256: string | null;
        sourceFileSizeBytes: string | null;
        sourceMimeType: string | null;
        renditions: readonly Readonly<{
          id: string;
          profileKey: string;
          revision: number;
          storageObjectKey: string;
          storageObjectVersion: string;
          sha256: string;
          fileSizeBytes: string;
          mimeType: string;
        }>[];
        moderationDecisionId: string | null;
        copyrightDecisionId: string | null;
        shareCredentialId: string | null;
      }>;
    }>
  | Readonly<{
      ok: false;
      code: PlaybackContextFailureCode;
      retryAfterSeconds?: number;
    }>;

type RateLimitResult = Awaited<ReturnType<typeof consumeRateLimit>>;
type ResolverDependencies = Readonly<{
  database: PrismaClient;
  getSession: () => Promise<ApiSession>;
  consumeRateLimit: (scope: string, identifier: string, limit: number, windowSeconds: number) => Promise<RateLimitResult>;
  now?: () => Date;
}>;

type ReleaseRow = Prisma.VideoPlaybackReleaseDecisionGetPayload<{
  include: {
    decidedBy: { select: { id: true; email: true; isBanned: true; isEmailVerified: true } };
    moderationCase: { select: { id: true; videoId: true; status: true; assignedToUserId: true } };
    copyrightClaim: { select: { id: true; videoId: true; status: true; reviewedByUserId: true; claimantEmail: true } };
  };
}>;

type TrustedRelease = Readonly<{
  decision: PolicyReleaseDecision;
  decisionId: string;
}>;

const SHARE_RATE_LIMIT = 30;
const SHARE_RATE_WINDOW_SECONDS = 15 * 60;
const ACTIVE_MODERATION_CASE_STATUSES = ["OPEN", "REVIEWING"] as const;
const ACTIVE_COPYRIGHT_CLAIM_STATUSES = ["OPEN", "NEEDS_INFORMATION", "REVIEWING"] as const;

function validClock(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validDecisionChain(rows: readonly ReleaseRow[]): boolean {
  if (rows.length === 0) return false;
  let previousId: string | null = null;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.sequence !== index + 1 || row.supersedesDecisionId !== previousId) return false;
    previousId = row.id;
  }
  return true;
}

async function hasCurrentReviewerAuthority(
  tx: Prisma.TransactionClient,
  row: ReleaseRow,
  videoOwnerUserId: string,
  now: Date,
): Promise<boolean> {
  const actor = row.decidedBy;
  if (
    !actor ||
    actor.isBanned ||
    !actor.isEmailVerified ||
    actor.id === videoOwnerUserId ||
    !row.policyVersion.trim() ||
    !row.reasonCode.trim() ||
    !row.authorityPolicyVersion.trim() ||
    !validClock(row.decidedAt) ||
    row.decidedAt.getTime() > now.getTime()
  ) {
    return false;
  }

  if (row.gateType === "MODERATION") {
    const sourceCase = row.moderationCase;
    if (
      !sourceCase ||
      sourceCase.videoId !== row.videoId ||
      !["ACTIONED", "DISMISSED"].includes(sourceCase.status) ||
      sourceCase.assignedToUserId !== actor.id
    ) {
      return false;
    }

    const assignment = await tx.playbackReviewerCapabilityAssignment.findFirst({
      where: {
        userId: actor.id,
        capability: "MODERATION_RELEASE",
        moderationCaseId: sourceCase.id,
        copyrightClaimId: null,
        authorityPolicyVersion: row.authorityPolicyVersion,
        assignedAt: { lte: row.decidedAt },
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { id: true },
    });
    return assignment !== null;
  }

  const sourceClaim = row.copyrightClaim;
  if (
    !sourceClaim ||
    sourceClaim.videoId !== row.videoId ||
    !["RESOLVED", "DISMISSED"].includes(sourceClaim.status) ||
    sourceClaim.reviewedByUserId !== actor.id ||
    sourceClaim.claimantEmail.trim().toLowerCase() === actor.email.trim().toLowerCase()
  ) {
    return false;
  }

  const assignment = await tx.playbackReviewerCapabilityAssignment.findFirst({
    where: {
      userId: actor.id,
      capability: "COPYRIGHT_CLEARANCE",
      copyrightClaimId: sourceClaim.id,
      moderationCaseId: null,
      authorityPolicyVersion: row.authorityPolicyVersion,
      assignedAt: { lte: row.decidedAt },
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true },
  });
  return assignment !== null;
}

async function loadTrustedRelease(
  tx: Prisma.TransactionClient,
  videoId: string,
  gateType: "MODERATION" | "COPYRIGHT",
  ownerUserId: string,
  now: Date,
): Promise<TrustedRelease | null> {
  const rows = await tx.videoPlaybackReleaseDecision.findMany({
    where: { videoId, gateType },
    orderBy: { sequence: "asc" },
    include: {
      decidedBy: { select: { id: true, email: true, isBanned: true, isEmailVerified: true } },
      moderationCase: { select: { id: true, videoId: true, status: true, assignedToUserId: true } },
      copyrightClaim: { select: { id: true, videoId: true, status: true, reviewedByUserId: true, claimantEmail: true } },
    },
  });

  if (!validDecisionChain(rows)) return null;
  const head = rows[rows.length - 1];
  if (!(await hasCurrentReviewerAuthority(tx, head, ownerUserId, now))) return null;

  if (gateType === "MODERATION") {
    const openCase = await tx.moderationCase.findFirst({
      where: { videoId, status: { in: [...ACTIVE_MODERATION_CASE_STATUSES] } },
      select: { id: true },
    });
    if (openCase) return null;
  } else {
    const openClaim = await tx.copyrightClaim.findFirst({
      where: { videoId, status: { in: [...ACTIVE_COPYRIGHT_CLAIM_STATUSES] } },
      select: { id: true },
    });
    if (openClaim) return null;
  }

  return {
    decision: {
      decision: head.decision,
      policyVersion: head.policyVersion,
      decidedByUserId: head.decidedByUserId,
      reviewerAuthorized: true,
      decidedAt: head.decidedAt,
    },
    decisionId: head.id,
  };
}

/**
 * Builds a server-only snapshot for Phase 4.2 policy evaluation.
 * It never issues a playback grant or returns provider/storage identifiers to a client.
 */
export function createPlaybackContextResolver(dependencies: ResolverDependencies) {
  return async function resolvePlaybackContext(
    input: ResolvePlaybackContextInput,
  ): Promise<PlaybackContextResolution> {
    if (
      !input ||
      typeof input.videoId !== "string" ||
      input.videoId.trim().length === 0 ||
      input.videoId.length > 128
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    let session: ApiSession;
    try {
      session = await dependencies.getSession();
    } catch {
      return { ok: false, code: "CONTEXT_UNAVAILABLE" };
    }

    let viewerId: string | null = null;
    if (session !== null) {
      const candidate = session?.user?.id;
      if (typeof candidate !== "string" || candidate.trim().length === 0 || candidate.length > 128) {
        // A session-shaped identity without a valid subject is not anonymous playback.
        return { ok: false, code: "UNAUTHORIZED" };
      }
      viewerId = candidate;
    }

    const now = dependencies.now?.() ?? new Date();
    if (!validClock(now)) return { ok: false, code: "CONTEXT_UNAVAILABLE" };

    const secretSupplied = input.unlistedShareSecret !== undefined;
    if (secretSupplied) {
      const identifier = input.rateLimitIdentifier;
      if (typeof identifier !== "string" || identifier.trim().length === 0 || identifier.length > 200) {
        return { ok: false, code: "CONTEXT_UNAVAILABLE" };
      }
      try {
        const limit = await dependencies.consumeRateLimit(
          "playback-unlisted-share",
          identifier,
          SHARE_RATE_LIMIT,
          SHARE_RATE_WINDOW_SECONDS,
        );
        if (!limit.allowed) return { ok: false, code: "RATE_LIMITED", retryAfterSeconds: limit.retryAfterSeconds };
      } catch {
        // A failed abuse-control dependency is fail-closed for bearer-secret verification.
        return { ok: false, code: "CONTEXT_UNAVAILABLE" };
      }
      if (!isWellFormedShareSecret(input.unlistedShareSecret)) {
        return { ok: false, code: "INVALID_SHARE_CREDENTIAL" };
      }
    }

    try {
      return await dependencies.database.$transaction(async (tx) => {
        const video = await tx.video.findUnique({
          where: { id: input.videoId },
          select: {
            id: true,
            channelId: true,
            visibility: true,
            status: true,
            publishedAt: true,
            channel: {
              select: {
                id: true,
                ownerUserId: true,
                status: true,
                owner: { select: { id: true, isBanned: true, isEmailVerified: true } },
              },
            },
            asset: {
              select: {
                id: true,
                videoId: true,
                storageObjectKey: true,
                sourceSha256: true,
                fileSizeBytes: true,
                mimeType: true,
                status: true,
              },
            },
          },
        });
        if (!video) return { ok: false as const, code: "VIDEO_NOT_FOUND" as const };

        const viewerAccount = viewerId
          ? await tx.user.findUnique({
              where: { id: viewerId },
              select: { id: true, isBanned: true, isEmailVerified: true },
            })
          : null;
        if (viewerId && !viewerAccount) return { ok: false as const, code: "UNAUTHORIZED" as const };

        const isOwner = viewerId !== null && viewerId === video.channel.ownerUserId;
        let shareCredentialId: string | null = null;

        if (secretSupplied && video.visibility !== "UNLISTED") {
          return { ok: false as const, code: "INVALID_SHARE_CREDENTIAL" as const };
        }

        if (video.visibility === "UNLISTED" && !isOwner && secretSupplied) {
          const secret = input.unlistedShareSecret as string;
          const tokenHash = hashShareSecret(secret);
          const credential = await tx.videoShareCredential.findFirst({
            where: {
              tokenHash,
              videoId: video.id,
              createdByUserId: video.channel.ownerUserId,
              revokedAt: null,
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            select: { id: true, createdAt: true, expiresAt: true },
          });
          if (
            !credential ||
            credential.createdAt.getTime() > now.getTime() ||
            (credential.expiresAt !== null && credential.expiresAt.getTime() <= now.getTime())
          ) {
            return { ok: false as const, code: "INVALID_SHARE_CREDENTIAL" as const };
          }
          shareCredentialId = credential.id;
        }

        let mappedAsset: PlaybackAuthorizationContext["asset"] = null;
        let uploadIntentId: string | null = null;
        let sourceVersionId: string | null = null;
        let sourceObjectKey: string | null = null;
        let sourceObjectVersion: string | null = null;
        let sourceSha256: string | null = null;
        let sourceFileSizeBytes: string | null = null;
        let sourceMimeType: string | null = null;
        const renditionRefs: Array<{
          id: string;
          profileKey: string;
          revision: number;
          storageObjectKey: string;
          storageObjectVersion: string;
          sha256: string;
          fileSizeBytes: string;
          mimeType: string;
        }> = [];

        if (video.asset) {
          mappedAsset = {
            id: video.asset.id,
            videoId: video.asset.videoId,
            status: video.asset.status,
            sourceSha256: video.asset.sourceSha256,
          };

          if (video.asset.status === "READY") {
            if (
              !/^[a-f0-9]{64}$/.test(video.asset.sourceSha256) ||
              video.asset.storageObjectKey.trim().length === 0
            ) {
              return { ok: false as const, code: "ASSET_SOURCE_UNBOUND" as const };
            }

            // Phase 4.8 is authoritative: the current mutable asset snapshot must match
            // the latest immutable source version and its completed upload receipt exactly.
            const sourceVersion = await tx.videoAssetSourceVersion.findFirst({
              where: { assetId: video.asset.id, videoId: video.id },
              orderBy: { version: "desc" },
              include: {
                uploadIntent: {
                  select: {
                    id: true,
                    videoId: true,
                    storageObjectKey: true,
                    declaredBytes: true,
                    declaredMimeType: true,
                    state: true,
                    verifiedBytes: true,
                    sourceSha256: true,
                    objectVersion: true,
                    verifiedAt: true,
                    completedAt: true,
                  },
                },
              },
            });

            const upload = sourceVersion?.uploadIntent;
            if (
              !sourceVersion ||
              !upload ||
              upload.id !== sourceVersion.uploadIntentId ||
              upload.state !== "COMPLETED" ||
              upload.videoId !== video.id ||
              upload.storageObjectKey !== sourceVersion.sourceObjectKey ||
              upload.objectVersion !== sourceVersion.sourceObjectVersion ||
              upload.sourceSha256 !== sourceVersion.sourceSha256 ||
              upload.declaredBytes !== sourceVersion.sourceFileSizeBytes ||
              upload.verifiedBytes !== sourceVersion.sourceFileSizeBytes ||
              upload.declaredMimeType !== sourceVersion.sourceMimeType ||
              upload.verifiedAt === null ||
              upload.completedAt === null ||
              sourceVersion.sourceObjectKey !== video.asset.storageObjectKey ||
              sourceVersion.sourceSha256 !== video.asset.sourceSha256 ||
              sourceVersion.sourceFileSizeBytes !== video.asset.fileSizeBytes ||
              sourceVersion.sourceMimeType !== video.asset.mimeType
            ) {
              return { ok: false as const, code: "ASSET_SOURCE_UNBOUND" as const };
            }

            sourceVersionId = sourceVersion.id;
            sourceObjectKey = sourceVersion.sourceObjectKey;
            sourceObjectVersion = sourceVersion.sourceObjectVersion;
            sourceSha256 = sourceVersion.sourceSha256;
            sourceFileSizeBytes = sourceVersion.sourceFileSizeBytes.toString();
            sourceMimeType = sourceVersion.sourceMimeType;
            uploadIntentId = upload.id;

            // Resolve only the newest immutable revision for each profile. Historical
            // revisions remain addressable for audit but are never selected implicitly.
            const renditionRows = await tx.videoRenditionVersion.findMany({
              where: {
                sourceVersionId: sourceVersion.id,
                assetId: video.asset.id,
                videoId: video.id,
                sourceSha256: sourceVersion.sourceSha256,
              },
              orderBy: [{ profileKey: "asc" }, { revision: "desc" }],
              select: {
                id: true,
                profileKey: true,
                revision: true,
                storageObjectKey: true,
                storageObjectVersion: true,
                sha256: true,
                fileSizeBytes: true,
                mimeType: true,
              },
            });

            const seenProfiles = new Set<string>();
            for (const rendition of renditionRows) {
              if (seenProfiles.has(rendition.profileKey)) continue;
              seenProfiles.add(rendition.profileKey);
              if (
                rendition.revision < 1 ||
                rendition.storageObjectKey.trim().length === 0 ||
                rendition.storageObjectVersion.trim().length === 0 ||
                !/^[a-f0-9]{64}$/.test(rendition.sha256) ||
                rendition.fileSizeBytes <= 0n ||
                rendition.mimeType.trim().length === 0
              ) {
                return { ok: false as const, code: "RENDITION_NOT_BOUND" as const };
              }
              renditionRefs.push({ ...rendition, fileSizeBytes: rendition.fileSizeBytes.toString() });
            }

            if (renditionRefs.length === 0) {
              return { ok: false as const, code: "RENDITION_NOT_BOUND" as const };
            }
          }
        }

        const owner = video.channel.owner
          ? {
              id: video.channel.owner.id,
              isBanned: video.channel.owner.isBanned,
              isEmailVerified: video.channel.owner.isEmailVerified,
            }
          : null;
        const viewer = viewerAccount
          ? {
              id: viewerAccount.id,
              sessionValid: true,
              isBanned: viewerAccount.isBanned,
              isEmailVerified: viewerAccount.isEmailVerified,
            }
          : null;

        const [moderationRelease, copyrightRelease] = await Promise.all([
          loadTrustedRelease(tx, video.id, "MODERATION", video.channel.ownerUserId, now),
          loadTrustedRelease(tx, video.id, "COPYRIGHT", video.channel.ownerUserId, now),
        ]);

        const context: PlaybackAuthorizationContext = {
          now,
          video: {
            id: video.id,
            ownerUserId: video.channel.ownerUserId,
            channelId: video.channelId,
            visibility: video.visibility,
            status: video.status,
            publishedAt: video.publishedAt,
          },
          asset: mappedAsset,
          channel: {
            id: video.channel.id,
            ownerUserId: video.channel.ownerUserId,
            status: video.channel.status,
          },
          owner,
          viewer,
          unlistedShareCredentialValid: shareCredentialId !== null,
          moderationRelease: moderationRelease?.decision ?? null,
          copyrightRelease: copyrightRelease?.decision ?? null,
        };

        return {
          ok: true as const,
          context,
          internalVersionRefs: {
            assetId: video.asset?.id ?? null,
            uploadIntentId,
            sourceVersionId,
            sourceObjectKey,
            sourceObjectVersion,
            sourceSha256,
            sourceFileSizeBytes,
            sourceMimeType,
            renditions: renditionRefs,
            moderationDecisionId: moderationRelease?.decisionId ?? null,
            copyrightDecisionId: copyrightRelease?.decisionId ?? null,
            shareCredentialId,
          },
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 3000,
        timeout: 5000,
      });
    } catch {
      return { ok: false, code: "CONTEXT_UNAVAILABLE" };
    }
  };
}


/**
 * Convert a successful resolver result into the exact provider-neutral version
 * binding. Callers must keep this value server-side and must not serialize it.
 */
export function toPlaybackVersionBinding(
  resolution: PlaybackContextResolution,
): PlaybackVersionBinding | null {
  if (!resolution.ok) return null;
  const refs = resolution.internalVersionRefs;
  if (
    !refs.assetId ||
    !resolution.context.asset ||
    refs.assetId !== resolution.context.asset.id ||
    !refs.sourceVersionId ||
    !refs.sourceObjectKey ||
    !refs.sourceObjectVersion ||
    !refs.sourceSha256 ||
    !/^[a-f0-9]{64}$/.test(refs.sourceSha256) ||
    refs.sourceSha256 !== resolution.context.asset.sourceSha256 ||
    !refs.sourceFileSizeBytes ||
    !/^[1-9][0-9]{0,19}$/.test(refs.sourceFileSizeBytes) ||
    !refs.sourceMimeType ||
    refs.sourceMimeType.trim().length === 0 ||
    refs.renditions.length === 0
  ) {
    return null;
  }

  return {
    sourceVersion: {
      id: refs.sourceVersionId,
      storageObjectKey: refs.sourceObjectKey,
      storageObjectVersion: refs.sourceObjectVersion,
      sha256: refs.sourceSha256,
    },
    renditions: refs.renditions.map((rendition) => ({
      ...rendition,
      sourceVersionId: refs.sourceVersionId!,
    })),
  };
}

export const resolvePlaybackContext = createPlaybackContextResolver({
  database: prisma,
  getSession: getApiSession,
  consumeRateLimit,
});
