import { NextResponse } from "next/server";
import { MediaTechnicalReviewStatus, Prisma } from "@prisma/client";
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
  scannerName: z.string().trim().min(2).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9 ._+-]*$/),
  scannerVersion: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9 ._+-]*$/),
  scanPolicyVersion: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/),
  evidenceReference: referenceSchema,
  evidenceSha256: z.string().trim().regex(SHA256_PATTERN).transform(value => value.toLowerCase()),
  malwareScanClean: z.boolean(),
  fileSignatureVerified: z.boolean(),
  mediaProbePassed: z.boolean(),
  parserSandboxPassed: z.boolean(),
  scanCompletedAt: z.string().datetime(),
}).strict();

const decisionSchema = z.object({
  id: z.string().min(1).max(64),
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewNotes: z.string().trim().min(3).max(1000).optional(),
  evidenceInspected: z.boolean().optional(),
  fileFactsMatched: z.boolean().optional(),
  technicalCriteriaConfirmed: z.boolean().optional(),
}).strict();

async function requireAdmin(request: Request) {
  const ip = getClientIp(request.headers);
  try {
    if (ip) {
      const ipLimit = await consumeRateLimit("media-technical-review-admin-ip", ip, 60, 60);
      if (!ipLimit.allowed) return {
        error: NextResponse.json({ error: "Too many administrative requests." }, {
          status: 429, headers: { ...PRIVATE_HEADERS, "Retry-After": String(ipLimit.retryAfterSeconds) },
        }),
      };
    }
    const session = await getAdminSession();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) return { error: NextResponse.json({ error: "Sign in required." }, { status: 401, headers: PRIVATE_HEADERS }) };

    const userLimit = await consumeRateLimit("media-technical-review-admin-user", userId, 120, 60);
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
    logSafeError("Media technical-review admin authorization failed", error);
    return { error: NextResponse.json({ error: "Administrative service is temporarily unavailable." }, { status: 503, headers: PRIVATE_HEADERS }) };
  }
}

async function loadEligibleAsset(tx: Prisma.TransactionClient, assetVersionId: string, now: Date) {
  const asset = await tx.mediaAssetVersion.findUnique({
    where: { id: assetVersionId },
    include: {
      uploadIntent: true,
      submissionRevision: { include: { creatorSubmission: true } },
    },
  });
  if (!asset) return { kind: "NOT_FOUND" as const };
  if (
    asset.status !== "TECHNICAL_REVIEW" ||
    !asset.validatedAt ||
    !asset.storageProvider ||
    !asset.storageAssetRef ||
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
  id: true, assetVersionId: true, status: true, scannerName: true, scannerVersion: true,
  scanPolicyVersion: true, evidenceReference: true, evidenceSha256: true, sourceSha256: true,
  fileSizeBytes: true, detectedMimeType: true, durationSeconds: true, widthPixels: true,
  heightPixels: true, malwareScanClean: true, fileSignatureVerified: true, mediaProbePassed: true,
  parserSandboxPassed: true, scanCompletedAt: true, evidenceInspected: true, fileFactsMatched: true,
  technicalCriteriaConfirmed: true, submittedByUserId: true, reviewedAt: true,
  reviewedByUserId: true, reviewNotes: true, createdAt: true,
  assetVersion: {
    select: {
      id: true, versionNumber: true, status: true, sourceSha256: true, fileSizeBytes: true,
      detectedMimeType: true, durationSeconds: true, widthPixels: true, heightPixels: true,
      storageProvider: true, validatedAt: true,
      uploadIntent: { select: { mediaRole: true, territoryCode: true, status: true } },
      submissionRevision: { select: { id: true, revisionNumber: true, title: true } },
    },
  },
  submittedBy: { select: { id: true, email: true } },
  reviewedBy: { select: { id: true, email: true } },
} satisfies Prisma.MediaTechnicalReviewSelect;

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;
  try {
    const [candidates, reviews] = await Promise.all([
      prisma.mediaAssetVersion.findMany({
        where: {
          status: "TECHNICAL_REVIEW",
          validatedAt: { not: null },
          storageProvider: { not: null },
          storageAssetRef: { not: null },
          technicalReview: null,
          uploadIntent: { status: { in: ["COMPLETED", "CONSUMED"] }, territoryCode: { not: null } },
          submissionRevision: {
            status: "APPROVED_FOR_CATALOGUE",
            creatorSubmission: { status: "APPROVED_FOR_CATALOGUE" },
          },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: {
          id: true, versionNumber: true, sourceSha256: true, fileSizeBytes: true, detectedMimeType: true,
          durationSeconds: true, widthPixels: true, heightPixels: true, storageProvider: true,
          submissionRevision: { select: { id: true, revisionNumber: true, title: true } },
          uploadIntent: { select: { mediaRole: true, territoryCode: true, status: true } },
        },
      }),
      prisma.mediaTechnicalReview.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        select: reviewSelect,
      }),
    ]);
    return NextResponse.json({
      candidates: candidates.map(item => ({ ...item, fileSizeBytes: item.fileSizeBytes.toString() })),
      reviews: reviews.map(item => ({
        ...item,
        fileSizeBytes: item.fileSizeBytes.toString(),
        assetVersion: { ...item.assetVersion, fileSizeBytes: item.assetVersion.fileSizeBytes.toString() },
      })),
    }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    logSafeError("Media technical-review queue lookup failed", error);
    return NextResponse.json({ error: "Unable to load technical-review queue." }, { status: 503, headers: PRIVATE_HEADERS });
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
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid technical scan evidence." }, { status: 400, headers: PRIVATE_HEADERS });
    const data = parsed.data;
    const scanCompletedAt = new Date(data.scanCompletedAt);
    const now = new Date();
    if (!Number.isFinite(scanCompletedAt.getTime()) || scanCompletedAt > now) {
      return NextResponse.json({ error: "The scan completion time must be a valid time in the past." }, { status: 400, headers: PRIVATE_HEADERS });
    }

    const result = await prisma.$transaction(async tx => {
      const eligible = await loadEligibleAsset(tx, data.assetVersionId, now);
      if (eligible.kind !== "READY") return eligible;
      const existing = await tx.mediaTechnicalReview.findUnique({ where: { assetVersionId: eligible.asset.id }, select: { id: true } });
      if (existing) return { kind: "EXISTS" as const };

      const saved = await tx.mediaTechnicalReview.create({
        data: {
          assetVersionId: eligible.asset.id,
          scannerName: data.scannerName,
          scannerVersion: data.scannerVersion,
          scanPolicyVersion: data.scanPolicyVersion,
          evidenceReference: data.evidenceReference,
          evidenceSha256: data.evidenceSha256,
          sourceSha256: eligible.asset.sourceSha256,
          fileSizeBytes: eligible.asset.fileSizeBytes,
          detectedMimeType: eligible.asset.detectedMimeType,
          durationSeconds: eligible.asset.durationSeconds,
          widthPixels: eligible.asset.widthPixels,
          heightPixels: eligible.asset.heightPixels,
          malwareScanClean: data.malwareScanClean,
          fileSignatureVerified: data.fileSignatureVerified,
          mediaProbePassed: data.mediaProbePassed,
          parserSandboxPassed: data.parserSandboxPassed,
          scanCompletedAt,
          submittedByUserId: auth.userId,
        },
        select: { id: true, assetVersionId: true, status: true, evidenceSha256: true },
      });
      await writeAdminAuditEvent(tx, {
        actorUserId: auth.userId,
        action: "MEDIA_TECHNICAL_REVIEW_SUBMITTED",
        resourceType: "MediaAssetVersion",
        resourceId: eligible.asset.id,
        metadata: {
          technicalReviewId: saved.id,
          evidenceSha256: saved.evidenceSha256,
          malwareScanClean: data.malwareScanClean,
          fileSignatureVerified: data.fileSignatureVerified,
          mediaProbePassed: data.mediaProbePassed,
          parserSandboxPassed: data.parserSandboxPassed,
        },
      });
      return { kind: "CREATED" as const, reviewId: saved.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "NOT_FOUND") return NextResponse.json({ error: "Media asset version not found." }, { status: 404, headers: PRIVATE_HEADERS });
    if (result.kind === "ASSET_NOT_ELIGIBLE") return NextResponse.json({ error: "Only a processed, private asset in TECHNICAL_REVIEW with a completed upload intent can be reviewed." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "RIGHTS_REVIEW_REQUIRED") return NextResponse.json({ error: "Current exact-revision rights approval is required before technical review." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "EXISTS") return NextResponse.json({ error: "A technical review already exists for this immutable asset version." }, { status: 409, headers: PRIVATE_HEADERS });
    return NextResponse.json({
      message: "Scan evidence recorded as PENDING. A different administrator must inspect the actual report and exact file facts before the asset can proceed to content review.",
      reviewId: result.reviewId,
      status: MediaTechnicalReviewStatus.PENDING,
    }, { status: 201, headers: PRIVATE_HEADERS });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return NextResponse.json({ error: "The technical-review record changed concurrently. Reload the queue and retry." }, { status: 409, headers: PRIVATE_HEADERS });
    }
    logSafeError("Media technical scan evidence submission failed", error);
    return NextResponse.json({ error: "Unable to save technical scan evidence." }, { status: 503, headers: PRIVATE_HEADERS });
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
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid technical-review decision." }, { status: 400, headers: PRIVATE_HEADERS });
    const decision = parsed.data;
    if (decision.status === "APPROVED" && (
      decision.evidenceInspected !== true ||
      decision.fileFactsMatched !== true ||
      decision.technicalCriteriaConfirmed !== true
    )) {
      return NextResponse.json({ error: "Approval requires explicit confirmation that the actual scan report, immutable file facts and all technical safety criteria were inspected." }, { status: 400, headers: PRIVATE_HEADERS });
    }
    if (decision.status === "REJECTED" && (!decision.reviewNotes || decision.reviewNotes.length < 3)) {
      return NextResponse.json({ error: "A rejection reason of at least three characters is required." }, { status: 400, headers: PRIVATE_HEADERS });
    }

    const now = new Date();
    const result = await prisma.$transaction(async tx => {
      const current = await tx.mediaTechnicalReview.findUnique({
        where: { id: decision.id },
        include: { assetVersion: true },
      });
      if (!current) return { kind: "NOT_FOUND" as const };
      if (current.status !== MediaTechnicalReviewStatus.PENDING) return { kind: "LOCKED" as const };
      if (current.submittedByUserId === auth.userId) return { kind: "SAME_REVIEWER" as const };
      if (
        current.assetVersion.status !== "TECHNICAL_REVIEW" ||
        !current.assetVersion.validatedAt
      ) return { kind: "ASSET_STATE_CHANGED" as const };

      const factsMatch =
        current.sourceSha256 === current.assetVersion.sourceSha256 &&
        current.fileSizeBytes === current.assetVersion.fileSizeBytes &&
        current.detectedMimeType === current.assetVersion.detectedMimeType &&
        current.durationSeconds === current.assetVersion.durationSeconds &&
        current.widthPixels === current.assetVersion.widthPixels &&
        current.heightPixels === current.assetVersion.heightPixels;
      if (!factsMatch) return { kind: "FILE_FACTS_MISMATCH" as const };

      if (decision.status === "APPROVED") {
        const eligible = await loadEligibleAsset(tx, current.assetVersionId, now);
        if (eligible.kind !== "READY") return { kind: "RIGHTS_OR_ASSET_GATE" as const };
        if (
          !current.evidenceReference ||
          !SHA256_PATTERN.test(current.evidenceSha256) ||
          !current.malwareScanClean ||
          !current.fileSignatureVerified ||
          !current.mediaProbePassed ||
          !current.parserSandboxPassed ||
          current.scanCompletedAt > now
        ) return { kind: "TECHNICAL_CHECKS_FAILED" as const };
      }

      const updated = await tx.mediaTechnicalReview.update({
        where: { id: current.id },
        data: {
          status: decision.status,
          reviewedAt: now,
          reviewedByUserId: auth.userId,
          reviewNotes: decision.reviewNotes ?? null,
          evidenceInspected: decision.status === "APPROVED",
          fileFactsMatched: decision.status === "APPROVED",
          technicalCriteriaConfirmed: decision.status === "APPROVED",
        },
        select: { id: true, assetVersionId: true, status: true, evidenceSha256: true },
      });
      await tx.mediaAssetVersion.update({
        where: { id: current.assetVersionId },
        data: { status: decision.status === "APPROVED" ? "READY_FOR_REVIEW" : "REJECTED" },
      });
      await writeAdminAuditEvent(tx, {
        actorUserId: auth.userId,
        action: decision.status === "APPROVED" ? "MEDIA_TECHNICAL_REVIEW_APPROVED" : "MEDIA_TECHNICAL_REVIEW_REJECTED",
        resourceType: "MediaAssetVersion",
        resourceId: updated.assetVersionId,
        metadata: {
          technicalReviewId: updated.id,
          evidenceSha256: updated.evidenceSha256,
          reviewerAttestations: decision.status === "APPROVED"
            ? { evidenceInspected: true, fileFactsMatched: true, technicalCriteriaConfirmed: true }
            : { rejected: true },
        },
      });
      return { kind: "UPDATED" as const, status: updated.status };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "NOT_FOUND") return NextResponse.json({ error: "Technical-review record not found." }, { status: 404, headers: PRIVATE_HEADERS });
    if (result.kind === "LOCKED") return NextResponse.json({ error: "This technical review already has a terminal decision." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "SAME_REVIEWER") return NextResponse.json({ error: "A different administrator must perform the independent technical review." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "ASSET_STATE_CHANGED") return NextResponse.json({ error: "The exact asset version is no longer in TECHNICAL_REVIEW." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "FILE_FACTS_MISMATCH") return NextResponse.json({ error: "Scan facts do not match the immutable file facts." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "RIGHTS_OR_ASSET_GATE") return NextResponse.json({ error: "The asset or current exact-revision rights gate is no longer eligible." }, { status: 409, headers: PRIVATE_HEADERS });
    if (result.kind === "TECHNICAL_CHECKS_FAILED") return NextResponse.json({ error: "All malware, signature, media-probe and parser-sandbox checks must pass before approval." }, { status: 409, headers: PRIVATE_HEADERS });

    return NextResponse.json({
      message: decision.status === "APPROVED"
        ? "Technical review approved. The exact asset version is now READY_FOR_REVIEW for separate human content moderation; it is not published and playback remains disabled."
        : "Technical review rejected. The exact asset version remains blocked from content review and publication.",
      status: result.status,
    }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "The technical-review decision changed concurrently. Reload the queue and retry." }, { status: 409, headers: PRIVATE_HEADERS });
    }
    logSafeError("Media technical-review decision failed", error);
    return NextResponse.json({ error: "Unable to record the technical-review decision." }, { status: 503, headers: PRIVATE_HEADERS });
  }
}
