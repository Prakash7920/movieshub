import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import {
  MediaContentDescriptor,
  MediaContentRating,
  MediaContentReviewStatus,
  Prisma,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/security/admin-session";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-identity";
import { hasValidJsonContentType, isSameOriginRequest } from "@/lib/security/request-guards";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";
import { logSafeError } from "@/lib/security/safe-log";

export const runtime = "nodejs";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,299}$/;
const referenceSchema = z.string().trim().min(3).max(300).regex(REFERENCE_PATTERN)
  .refine(value => !value.includes("..") && !value.includes("://"), "Use a restricted evidence-vault reference, not a URL.");

const createSchema = z.object({
  assetVersionId: z.string().min(1).max(64),
  contentPolicyVersion: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/),
  inspectionEvidenceReference: referenceSchema,
  inspectionEvidenceSha256: z.string().trim().regex(SHA256_PATTERN).transform(value => value.toLowerCase()),
  inspectionCompletedAt: z.string().datetime(),
  proposedRating: z.nativeEnum(MediaContentRating),
  contentDescriptors: z.array(z.nativeEnum(MediaContentDescriptor)).max(12)
    .refine(values => new Set(values).size === values.length, "Content descriptors must be unique."),
}).strict();

const decisionSchema = z.object({
  id: z.string().min(1).max(64),
  status: z.enum(["APPROVED", "NEEDS_CHANGES", "REJECTED"]),
  reviewNotes: z.string().trim().min(3).max(1000).optional(),
  contentInspected: z.boolean().optional(),
  prohibitedContentClear: z.boolean().optional(),
  contextAndSafetyReviewed: z.boolean().optional(),
  classificationConfirmed: z.boolean().optional(),
  metadataAccuracyConfirmed: z.boolean().optional(),
  accessibilityReviewed: z.boolean().optional(),
}).strict();

async function requireAdmin(request: Request) {
  const ip = getClientIp(request.headers);
  try {
    if (ip) {
      const ipLimit = await consumeRateLimit("media-content-review-admin-ip", ip, 60, 60);
      if (!ipLimit.allowed) return {
        error: NextResponse.json({ error: "Too many administrative requests." }, {
          status: 429, headers: { ...PRIVATE_HEADERS, "Retry-After": String(ipLimit.retryAfterSeconds) },
        }),
      };
    }
    const session = await getAdminSession();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) return { error: NextResponse.json({ error: "Sign in required." }, { status: 401, headers: PRIVATE_HEADERS }) };

    const userLimit = await consumeRateLimit("media-content-review-admin-user", userId, 120, 60);
    if (!userLimit.allowed) return {
      error: NextResponse.json({ error: "Too many administrative requests." }, {
        status: 429, headers: { ...PRIVATE_HEADERS, "Retry-After": String(userLimit.retryAfterSeconds) },
      }),
    };

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, isBanned: true } });
    if (!user || user.isBanned || !["ADMIN", "SUPERADMIN"].includes(user.role)) {
      return { error: NextResponse.json({ error: "Admin access required." }, { status: 403, headers: PRIVATE_HEADERS }) };
    }
    return { userId };
  } catch (error) {
    logSafeError("Media content-review admin authorization failed", error);
    return { error: NextResponse.json({ error: "Administrative service is temporarily unavailable." }, { status: 503, headers: PRIVATE_HEADERS }) };
  }
}

function metadataSnapshotHash(revision: {
  id: string;
  revisionNumber: number;
  title: string;
  synopsis: string;
  originalLanguage: string;
  runtimeMinutes: number;
  releaseYear: number;
  contentType: string;
}) {
  const canonical = JSON.stringify({
    submissionRevisionId: revision.id,
    revisionNumber: revision.revisionNumber,
    title: revision.title,
    synopsis: revision.synopsis,
    originalLanguage: revision.originalLanguage.trim().toLowerCase(),
    runtimeMinutes: revision.runtimeMinutes,
    releaseYear: revision.releaseYear,
    contentType: revision.contentType,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

async function loadEligibleAsset(tx: Prisma.TransactionClient, assetVersionId: string, now: Date) {
  const asset = await tx.mediaAssetVersion.findUnique({
    where: { id: assetVersionId },
    include: {
      uploadIntent: true,
      technicalReview: true,
      submissionRevision: { include: { creatorSubmission: true } },
    },
  });
  if (!asset) return { kind: "NOT_FOUND" as const };
  if (
    asset.status !== "READY_FOR_REVIEW" ||
    !asset.validatedAt ||
    !asset.storageProvider ||
    !asset.storageAssetRef ||
    asset.technicalReview?.status !== "APPROVED" ||
    !["COMPLETED", "CONSUMED"].includes(asset.uploadIntent.status) ||
    asset.submissionRevision.status !== "APPROVED_FOR_CATALOGUE" ||
    asset.submissionRevision.creatorSubmission.status !== "APPROVED_FOR_CATALOGUE" ||
    !asset.uploadIntent.territoryCode
  ) return { kind: "ASSET_NOT_ELIGIBLE" as const };

  const rights = await tx.creatorRightsReview.findFirst({
    where: { submissionRevisionId: asset.submissionRevisionId },
    orderBy: { sequence: "desc" },
    include: { reviewedBy: { select: { role: true, isBanned: true } } },
  });
  if (
    !rights ||
    rights.status !== "APPROVED" ||
    rights.expiryDate <= now ||
    rights.startDate > now ||
    !rights.evidenceReference ||
    !SHA256_PATTERN.test(rights.evidenceSha256) ||
    !rights.evidenceInspected ||
    !rights.rightsScopeConfirmed ||
    !rights.ownerApprovalConfirmed ||
    !rights.legalApprovalConfirmed ||
    !rights.uploadAllowed ||
    !rights.hostingAllowed ||
    !rights.processingAllowed ||
    !rights.ottVodStreamingAllowed ||
    rights.downloadsAllowed ||
    !rights.allowedTerritories.includes(asset.uploadIntent.territoryCode) ||
    !rights.allowedLanguages.includes(asset.submissionRevision.originalLanguage.trim().toLowerCase()) ||
    !rights.permittedMediaRoles.includes(asset.uploadIntent.mediaRole) ||
    !rights.reviewedBy ||
    rights.reviewedBy.isBanned ||
    !["ADMIN", "SUPERADMIN"].includes(rights.reviewedBy.role)
  ) return { kind: "RIGHTS_REVIEW_REQUIRED" as const };

  return { kind: "READY" as const, asset };
}

const reviewSelect = {
  id: true,
  assetVersionId: true,
  status: true,
  contentPolicyVersion: true,
  inspectionEvidenceReference: true,
  inspectionEvidenceSha256: true,
  sourceSha256: true,
  metadataSha256: true,
  titleSnapshot: true,
  originalLanguageSnapshot: true,
  runtimeMinutesSnapshot: true,
  releaseYearSnapshot: true,
  contentTypeSnapshot: true,
  proposedRating: true,
  contentDescriptors: true,
  inspectionCompletedAt: true,
  contentInspected: true,
  prohibitedContentClear: true,
  contextAndSafetyReviewed: true,
  classificationConfirmed: true,
  metadataAccuracyConfirmed: true,
  accessibilityReviewed: true,
  submittedByUserId: true,
  reviewedAt: true,
  reviewedByUserId: true,
  reviewNotes: true,
  createdAt: true,
  assetVersion: {
    select: {
      id: true,
      versionNumber: true,
      status: true,
      sourceSha256: true,
      fileSizeBytes: true,
      detectedMimeType: true,
      durationSeconds: true,
      widthPixels: true,
      heightPixels: true,
      uploadIntent: { select: { mediaRole: true, territoryCode: true, status: true } },
      submissionRevision: {
        select: { id: true, revisionNumber: true, title: true, synopsis: true, originalLanguage: true, runtimeMinutes: true, releaseYear: true, contentType: true },
      },
    },
  },
  submittedBy: { select: { id: true, email: true } },
  reviewedBy: { select: { id: true, email: true } },
} satisfies Prisma.MediaContentReviewSelect;

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;
  try {
    const result = await prisma.$transaction(async tx => {
      const rawCandidates = await tx.mediaAssetVersion.findMany({
        where: {
          status: "READY_FOR_REVIEW",
          validatedAt: { not: null },
          storageProvider: { not: null },
          storageAssetRef: { not: null },
          technicalReview: { is: { status: "APPROVED" } },
          contentReview: null,
          uploadIntent: { status: { in: ["COMPLETED", "CONSUMED"] }, territoryCode: { not: null } },
          submissionRevision: {
            status: "APPROVED_FOR_CATALOGUE",
            creatorSubmission: { status: "APPROVED_FOR_CATALOGUE" },
          },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: {
          id: true,
          versionNumber: true,
          sourceSha256: true,
          fileSizeBytes: true,
          detectedMimeType: true,
          durationSeconds: true,
          widthPixels: true,
          heightPixels: true,
          storageProvider: true,
          submissionRevision: {
            select: { id: true, revisionNumber: true, title: true, synopsis: true, originalLanguage: true, runtimeMinutes: true, releaseYear: true, contentType: true },
          },
          uploadIntent: { select: { mediaRole: true, territoryCode: true, status: true } },
        },
      });
      const candidates = [];
      for (const item of rawCandidates) {
        const eligible = await loadEligibleAsset(tx, item.id, new Date());
        if (eligible.kind === "READY") candidates.push({
          ...item,
          fileSizeBytes: item.fileSizeBytes.toString(),
        });
      }
      const reviews = await tx.mediaContentReview.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        select: reviewSelect,
      });
      return { candidates, reviews };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    return NextResponse.json({
      candidates: result.candidates,
      reviews: result.reviews.map(item => ({
        ...item,
        assetVersion: { ...item.assetVersion, fileSizeBytes: item.assetVersion.fileSizeBytes.toString() },
      })),
    }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    logSafeError("Media content-review queue lookup failed", error);
    return NextResponse.json({ error: "Unable to load content-review queue." }, { status: 503, headers: PRIVATE_HEADERS });
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: PRIVATE_HEADERS });
  if (!(await hasValidJsonContentType(request, 8 * 1024))) return NextResponse.json({ error: "A valid JSON request is required." }, { status: 415, headers: PRIVATE_HEADERS });
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  try {
    let body: unknown;
    try { body = await request.json(); }
    catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: PRIVATE_HEADERS }); }
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid content-inspection evidence." }, { status: 400, headers: PRIVATE_HEADERS });
    const data = parsed.data;
    const inspectionCompletedAt = new Date(data.inspectionCompletedAt);
    const now = new Date();
    if (!Number.isFinite(inspectionCompletedAt.getTime()) || inspectionCompletedAt > now) {
      return NextResponse.json({ error: "The inspection completion time must be a valid time in the past." }, { status: 400, headers: PRIVATE_HEADERS });
    }

    const result = await prisma.$transaction(async tx => {
      const eligible = await loadEligibleAsset(tx, data.assetVersionId, now);
      if (eligible.kind !== "READY") return eligible;
      const existing = await tx.mediaContentReview.findUnique({ where: { assetVersionId: eligible.asset.id }, select: { id: true } });
      if (existing) return { kind: "EXISTS" as const };

      const revision = eligible.asset.submissionRevision;
      const metadataSha256 = metadataSnapshotHash(revision);
      const saved = await tx.mediaContentReview.create({
        data: {
          assetVersionId: eligible.asset.id,
          contentPolicyVersion: data.contentPolicyVersion,
          inspectionEvidenceReference: data.inspectionEvidenceReference,
          inspectionEvidenceSha256: data.inspectionEvidenceSha256,
          sourceSha256: eligible.asset.sourceSha256,
          metadataSha256,
          titleSnapshot: revision.title,
          originalLanguageSnapshot: revision.originalLanguage.trim().toLowerCase(),
          runtimeMinutesSnapshot: revision.runtimeMinutes,
          releaseYearSnapshot: revision.releaseYear,
          contentTypeSnapshot: revision.contentType,
          proposedRating: data.proposedRating,
          contentDescriptors: data.contentDescriptors,
          inspectionCompletedAt,
          submittedByUserId: auth.userId,
        },
        select: { id: true, assetVersionId: true, status: true, inspectionEvidenceSha256: true, proposedRating: true },
      });
      await writeAdminAuditEvent(tx, {
        actorUserId: auth.userId,
        action: "MEDIA_CONTENT_REVIEW_SUBMITTED",
        resourceType: "MediaAssetVersion",
        resourceId: eligible.asset.id,
        metadata: {
          contentReviewId: saved.id,
          inspectionEvidenceSha256: saved.inspectionEvidenceSha256,
          proposedRating: saved.proposedRating,
          contentDescriptors: data.contentDescriptors,
          contentPolicyVersion: data.contentPolicyVersion,
        },
      });
      return { kind: "CREATED" as const, reviewId: saved.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "NOT_FOUND") return NextResponse.json({ error: "Media asset version not found." }, { status: 404, headers: PRIVATE_HEADERS });
    if (result.kind === "ASSET_NOT_ELIGIBLE") return NextResponse.json({ error: "Only a private asset with independent technical approval can enter content review." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "RIGHTS_REVIEW_REQUIRED") return NextResponse.json({ error: "Current exact-revision rights approval is required before content review." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "EXISTS") return NextResponse.json({ error: "A content-review record already exists for this immutable asset version; create a new asset version for resubmission." }, { status: 409, headers: PRIVATE_HEADERS });
    return NextResponse.json({
      message: "Inspection evidence and proposed classification recorded as PENDING. A different administrator must independently review the actual content and evidence.",
      reviewId: result.reviewId,
      status: MediaContentReviewStatus.PENDING,
    }, { status: 201, headers: PRIVATE_HEADERS });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return NextResponse.json({ error: "The content-review record changed concurrently. Reload the queue and retry." }, { status: 409, headers: PRIVATE_HEADERS });
    }
    logSafeError("Media content-inspection evidence submission failed", error);
    return NextResponse.json({ error: "Unable to save content-inspection evidence." }, { status: 503, headers: PRIVATE_HEADERS });
  }
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: PRIVATE_HEADERS });
  if (!(await hasValidJsonContentType(request, 8 * 1024))) return NextResponse.json({ error: "A valid JSON request is required." }, { status: 415, headers: PRIVATE_HEADERS });
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  try {
    let body: unknown;
    try { body = await request.json(); }
    catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400, headers: PRIVATE_HEADERS }); }
    const parsed = decisionSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid content-review decision." }, { status: 400, headers: PRIVATE_HEADERS });
    const decision = parsed.data;
    if (decision.status === "APPROVED" && (
      decision.contentInspected !== true ||
      decision.prohibitedContentClear !== true ||
      decision.contextAndSafetyReviewed !== true ||
      decision.classificationConfirmed !== true ||
      decision.metadataAccuracyConfirmed !== true ||
      decision.accessibilityReviewed !== true
    )) {
      return NextResponse.json({ error: "Approval requires explicit independent confirmation of actual content inspection, prohibited-content screening, context/safety, classification, metadata and accessibility." }, { status: 400, headers: PRIVATE_HEADERS });
    }
    if (decision.status !== "APPROVED" && (!decision.reviewNotes || decision.reviewNotes.length < 3)) {
      return NextResponse.json({ error: "Needs-changes and rejection decisions require a reason of at least three characters." }, { status: 400, headers: PRIVATE_HEADERS });
    }

    const now = new Date();
    const result = await prisma.$transaction(async tx => {
      const current = await tx.mediaContentReview.findUnique({
        where: { id: decision.id },
        include: { assetVersion: { include: { submissionRevision: true } } },
      });
      if (!current) return { kind: "NOT_FOUND" as const };
      if (current.status !== MediaContentReviewStatus.PENDING) return { kind: "LOCKED" as const };
      if (current.submittedByUserId === auth.userId) return { kind: "SAME_REVIEWER" as const };

      const eligible = await loadEligibleAsset(tx, current.assetVersionId, now);
      if (eligible.kind !== "READY") return { kind: "RIGHTS_OR_ASSET_GATE" as const };
      const revision = eligible.asset.submissionRevision;
      if (
        current.sourceSha256 !== eligible.asset.sourceSha256 ||
        current.metadataSha256 !== metadataSnapshotHash(revision) ||
        current.titleSnapshot !== revision.title ||
        current.originalLanguageSnapshot !== revision.originalLanguage.trim().toLowerCase() ||
        current.runtimeMinutesSnapshot !== revision.runtimeMinutes ||
        current.releaseYearSnapshot !== revision.releaseYear ||
        current.contentTypeSnapshot !== revision.contentType
      ) return { kind: "METADATA_OR_ASSET_CHANGED" as const };

      if (decision.status === "APPROVED" && current.proposedRating === MediaContentRating.A) {
        return { kind: "ADULT_RATING_BLOCKED" as const };
      }
      if (decision.status === "APPROVED" && (
        !current.inspectionEvidenceReference ||
        !SHA256_PATTERN.test(current.inspectionEvidenceSha256) ||
        current.inspectionCompletedAt > now ||
        !SHA256_PATTERN.test(current.sourceSha256) ||
        !SHA256_PATTERN.test(current.metadataSha256)
      )) return { kind: "EVIDENCE_INVALID" as const };

      const updated = await tx.mediaContentReview.update({
        where: { id: current.id },
        data: {
          status: decision.status,
          reviewedAt: now,
          reviewedByUserId: auth.userId,
          reviewNotes: decision.reviewNotes ?? null,
          contentInspected: decision.status === "APPROVED",
          prohibitedContentClear: decision.status === "APPROVED",
          contextAndSafetyReviewed: decision.status === "APPROVED",
          classificationConfirmed: decision.status === "APPROVED",
          metadataAccuracyConfirmed: decision.status === "APPROVED",
          accessibilityReviewed: decision.status === "APPROVED",
        },
        select: { id: true, assetVersionId: true, status: true, proposedRating: true, contentDescriptors: true },
      });
      if (decision.status === "APPROVED" || decision.status === "REJECTED") {
        const targetAssetStatus = decision.status === "APPROVED" ? "CONTENT_APPROVED" : "REJECTED";
        const assetState = await tx.mediaAssetVersion.findUnique({
          where: { id: current.assetVersionId },
          select: { status: true },
        });
        if (!assetState) return { kind: "NOT_FOUND" as const };
        // The migration's AFTER trigger may already have applied this exact state.
        // Skip a same-value update so status guards remain forward-only and idempotent.
        if (assetState.status !== targetAssetStatus) {
          await tx.mediaAssetVersion.update({
            where: { id: current.assetVersionId },
            data: { status: targetAssetStatus },
          });
        }
      }
      await writeAdminAuditEvent(tx, {
        actorUserId: auth.userId,
        action: decision.status === "APPROVED"
          ? "MEDIA_CONTENT_REVIEW_APPROVED"
          : decision.status === "NEEDS_CHANGES"
            ? "MEDIA_CONTENT_REVIEW_NEEDS_CHANGES"
            : "MEDIA_CONTENT_REVIEW_REJECTED",
        resourceType: "MediaAssetVersion",
        resourceId: updated.assetVersionId,
        metadata: {
          contentReviewId: updated.id,
          decision: updated.status,
          proposedRating: updated.proposedRating,
          contentDescriptors: updated.contentDescriptors,
          attestations: decision.status === "APPROVED"
            ? {
              contentInspected: true,
              prohibitedContentClear: true,
              contextAndSafetyReviewed: true,
              classificationConfirmed: true,
              metadataAccuracyConfirmed: true,
              accessibilityReviewed: true,
            }
            : { rejectedOrChangesRequired: true },
        },
      });
      return { kind: "UPDATED" as const, status: updated.status, rating: updated.proposedRating };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "NOT_FOUND") return NextResponse.json({ error: "Content-review record not found." }, { status: 404, headers: PRIVATE_HEADERS });
    if (result.kind === "LOCKED") return NextResponse.json({ error: "This content review already has a terminal decision." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "SAME_REVIEWER") return NextResponse.json({ error: "A different administrator must perform the independent content review." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "RIGHTS_OR_ASSET_GATE") return NextResponse.json({ error: "The exact asset, technical approval or current rights gate is no longer eligible." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "METADATA_OR_ASSET_CHANGED") return NextResponse.json({ error: "The immutable asset or exact revision metadata no longer matches the submitted review snapshot." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "ADULT_RATING_BLOCKED") return NextResponse.json({ error: "A-rated content is not eligible for approval in the initial creator pilot." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "EVIDENCE_INVALID") return NextResponse.json({ error: "The restricted inspection evidence or exact source snapshot is invalid." }, { status: 409, headers: PRIVATE_HEADERS });

    return NextResponse.json({
      message: result.status === "APPROVED"
        ? "Human content moderation approved this exact asset version. It is CONTENT_APPROVED only; publication, catalogue visibility and playback remain separately gated and disabled."
        : result.status === "NEEDS_CHANGES"
          ? "Changes are required. This immutable asset version cannot be resubmitted; a new version must pass rights, technical and content review again."
          : "Content moderation rejected this exact asset version. It remains blocked from publication and playback.",
      status: result.status,
      proposedRating: result.rating,
    }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return NextResponse.json({ error: "The content-review decision changed concurrently. Reload the queue and retry." }, { status: 409, headers: PRIVATE_HEADERS });
    }
    logSafeError("Media content-review decision failed", error);
    return NextResponse.json({ error: "Unable to record the content-review decision." }, { status: 503, headers: PRIVATE_HEADERS });
  }
}
