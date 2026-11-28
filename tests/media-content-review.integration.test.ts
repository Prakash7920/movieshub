import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  CreatorContentType,
  CreatorMediaRole,
  CreatorProfileStatus,
  CreatorRightsReviewStatus,
  CreatorSubmissionRevisionStatus,
  CreatorSubmissionStatus,
  MediaContentReviewStatus,
  Role,
} from "@prisma/client";
import {
  GET as getContentReviews,
  PATCH as decideContentReview,
  POST as createContentReview,
} from "../app/api/admin/media-content-reviews/route";
import { prisma } from "../lib/prisma";
import { runWithAdminSessionForIntegrationTest } from "../lib/security/admin-session";

const prismaTest = prisma;
const suffix = randomUUID();
let submitterId: string | null = null;
let reviewerId: string | null = null;
let memberId: string | null = null;
let creatorId: string | null = null;
let creatorProfileId: string | null = null;
let submissionId: string | null = null;
let revisionId: string | null = null;
const assetVersionIds: string[] = [];
const uploadIntentIds: string[] = [];

function request(path: string, method: "GET" | "POST" | "PATCH", body?: Record<string, unknown>): Request {
  const origin = "https://media-content-review-test.example";
  return new Request(origin + path, {
    method,
    headers: { origin, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function asAdmin<T>(userId: string | null, callback: () => Promise<T>): Promise<T> {
  return runWithAdminSessionForIntegrationTest(userId ? { user: { id: userId } } : null, callback);
}
const approvals = {
  contentInspected: true,
  prohibitedContentClear: true,
  contextAndSafetyReviewed: true,
  classificationConfirmed: true,
  metadataAccuracyConfirmed: true,
  accessibilityReviewed: true,
};

async function createReadyForContentAsset(versionNumber: number) {
  const intent = await prismaTest.uploadIntent.create({
    data: {
      submissionRevisionId: revisionId!,
      mediaRole: CreatorMediaRole.PRIMARY_VIDEO,
      territoryCode: "IN",
      idempotencyKey: "content-review-" + suffix + "-" + versionNumber,
      maxFileSizeBytes: 4n * 1024n * 1024n * 1024n,
      allowedMimeTypes: ["video/mp4"],
      maxDurationSeconds: 10_800,
      expiresAt: new Date(Date.now() + 15 * 60_000),
    },
    select: { id: true },
  });
  uploadIntentIds.push(intent.id);
  await prismaTest.uploadIntent.update({ where: { id: intent.id }, data: { status: "AUTHORIZED", authorizedAt: new Date() } });
  await prismaTest.uploadIntent.update({ where: { id: intent.id }, data: { status: "COMPLETED", completedAt: new Date() } });

  const sourceSha256 = String(versionNumber).repeat(64);
  const asset = await prismaTest.mediaAssetVersion.create({
    data: {
      submissionRevisionId: revisionId!,
      uploadIntentId: intent.id,
      versionNumber,
      sourceSha256,
      fileSizeBytes: 12_345_678n,
      detectedMimeType: "video/mp4",
      durationSeconds: 720,
      widthPixels: 1920,
      heightPixels: 1080,
      storageProvider: "test-private",
      storageAssetRef: "quarantine/content-review/" + versionNumber,
    },
    select: { id: true },
  });
  assetVersionIds.push(asset.id);
  await prismaTest.mediaAssetVersion.update({
    where: { id: asset.id },
    data: { status: "PROCESSING" },
  });
  await prismaTest.mediaAssetVersion.update({
    where: { id: asset.id },
    data: { status: "TECHNICAL_REVIEW", validatedAt: new Date() },
  });
  const technical = await prismaTest.mediaTechnicalReview.create({
    data: {
      assetVersionId: asset.id,
      scannerName: "NexaFilm-Test-Scanner",
      scannerVersion: "1.0.0",
      scanPolicyVersion: "NEXAFILM-TECH-1",
      evidenceReference: "InspectionVault/NexaFilm/TECH-" + versionNumber,
      evidenceSha256: "b".repeat(64),
      sourceSha256,
      fileSizeBytes: 12_345_678n,
      detectedMimeType: "video/mp4",
      durationSeconds: 720,
      widthPixels: 1920,
      heightPixels: 1080,
      malwareScanClean: true,
      fileSignatureVerified: true,
      mediaProbePassed: true,
      parserSandboxPassed: true,
      scanCompletedAt: new Date(Date.now() - 60_000),
      submittedByUserId: submitterId!,
    },
    select: { id: true },
  });
  await prismaTest.mediaTechnicalReview.update({
    where: { id: technical.id },
    data: {
      status: "APPROVED",
      reviewedAt: new Date(),
      reviewedByUserId: reviewerId!,
      evidenceInspected: true,
      fileFactsMatched: true,
      technicalCriteriaConfirmed: true,
    },
  });
  await prismaTest.mediaAssetVersion.update({
    where: { id: asset.id },
    data: { status: "READY_FOR_REVIEW" },
  });
  return { id: asset.id, sourceSha256 };
}

function contentEvidence(assetVersionId: string, overrides: Record<string, unknown> = {}) {
  return {
    assetVersionId,
    contentPolicyVersion: "NEXAFILM-CONTENT-1",
    inspectionEvidenceReference: "ModerationVault/NexaFilm/CONTENT-REPORT-001",
    inspectionEvidenceSha256: "e".repeat(64),
    inspectionCompletedAt: new Date(Date.now() - 30_000).toISOString(),
    proposedRating: "UA_13_PLUS",
    contentDescriptors: ["VIOLENCE"],
    ...overrides,
  };
}

before(async () => {
  if (process.env.MOVIESHUB_E2E !== "true") throw new Error("Media content-review tests require MOVIESHUB_E2E=true.");
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is required.");
  const databaseUrl = new URL(raw);
  const databaseName = databaseUrl.pathname.split("/").filter(Boolean)[0] ?? "";
  if (!["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname) ||
    !["movieshub_test", "nexafilm_migration_test"].includes(databaseName)) {
    throw new Error("Media content-review tests may only use an isolated localhost test database.");
  }
  await prismaTest.$connect();

  const users = await prismaTest.user.createManyAndReturn({
    data: [
      { email: "content-submitter-" + suffix + "@example.invalid", role: Role.ADMIN, isEmailVerified: true },
      { email: "content-reviewer-" + suffix + "@example.invalid", role: Role.SUPERADMIN, isEmailVerified: true },
      { email: "content-member-" + suffix + "@example.invalid", role: Role.USER, isEmailVerified: true },
      { email: "content-creator-" + suffix + "@example.invalid", role: Role.USER, isEmailVerified: true },
    ],
    select: { id: true, email: true },
  });
  submitterId = users.find(user => user.email.startsWith("content-submitter-"))!.id;
  reviewerId = users.find(user => user.email.startsWith("content-reviewer-"))!.id;
  memberId = users.find(user => user.email.startsWith("content-member-"))!.id;
  creatorId = users.find(user => user.email.startsWith("content-creator-"))!.id;

  const profile = await prismaTest.creatorProfile.create({
    data: {
      userId: creatorId,
      publicName: "Content Review Fixture",
      adultEligibilityConfirmed: true,
      status: CreatorProfileStatus.APPROVED,
    },
    select: { id: true },
  });
  creatorProfileId = profile.id;
  const submission = await prismaTest.creatorSubmission.create({
    data: {
      creatorProfileId,
      title: "Content Review Integration Work",
      synopsis: "Synthetic fixture for exact asset-version content moderation.",
      originalLanguage: "ta",
      runtimeMinutes: 12,
      releaseYear: 2026,
      contentType: CreatorContentType.SHORT_FILM,
      status: CreatorSubmissionStatus.APPROVED_FOR_CATALOGUE,
      submittedAt: new Date(),
      reviewedAt: new Date(),
      reviewedByUserId: reviewerId,
    },
    select: { id: true },
  });
  submissionId = submission.id;
  const revision = await prismaTest.creatorSubmissionRevision.create({
    data: {
      creatorSubmissionId: submission.id,
      revisionNumber: 1,
      title: "Content Review Integration Work",
      synopsis: "Immutable revision fixture for exact asset-version moderation.",
      originalLanguage: "ta",
      runtimeMinutes: 12,
      releaseYear: 2026,
      contentType: CreatorContentType.SHORT_FILM,
      status: CreatorSubmissionRevisionStatus.APPROVED_FOR_CATALOGUE,
      submittedAt: new Date(),
      reviewedAt: new Date(),
      reviewedByUserId: reviewerId,
    },
    select: { id: true },
  });
  revisionId = revision.id;

  const rights = await prismaTest.creatorRightsReview.create({
    data: {
      submissionRevisionId: revisionId,
      sequence: 1,
      status: CreatorRightsReviewStatus.PENDING,
      rightsHolder: "Synthetic Rights Holder",
      evidenceReference: "LegalVault/NexaFilm/CONTENT-FIXTURE",
      evidenceSha256: "a".repeat(64),
      ownerApprovalReference: "OwnerApprovals/NexaFilm/CONTENT-FIXTURE",
      legalApprovalReference: "LegalReviews/NexaFilm/CONTENT-FIXTURE",
      allowedTerritories: ["IN"],
      allowedLanguages: ["ta"],
      permittedMediaRoles: [CreatorMediaRole.PRIMARY_VIDEO],
      startDate: new Date(Date.now() - 60_000),
      expiryDate: new Date(Date.now() + 7 * 86_400_000),
      uploadAllowed: true,
      hostingAllowed: true,
      processingAllowed: true,
      ottVodStreamingAllowed: true,
      downloadsAllowed: false,
      submittedByUserId: submitterId!,
    },
    select: { id: true },
  });
  await prismaTest.creatorRightsReview.update({
    where: { id: rights.id },
    data: {
      status: CreatorRightsReviewStatus.APPROVED,
      reviewedAt: new Date(),
      reviewedByUserId: reviewerId!,
      evidenceInspected: true,
      rightsScopeConfirmed: true,
      ownerApprovalConfirmed: true,
      legalApprovalConfirmed: true,
    },
  });

  await createReadyForContentAsset(1);
  await createReadyForContentAsset(2);
});

after(async () => {
  try {
    if (assetVersionIds.length) {
      await prismaTest.mediaContentReview.deleteMany({ where: { assetVersionId: { in: assetVersionIds } } });
      await prismaTest.mediaTechnicalReview.deleteMany({ where: { assetVersionId: { in: assetVersionIds } } });
      await prismaTest.mediaAssetVersion.deleteMany({ where: { id: { in: assetVersionIds } } });
    }
    if (revisionId) {
      await prismaTest.creatorRightsReview.deleteMany({ where: { submissionRevisionId: revisionId } });
      await prismaTest.uploadIntent.deleteMany({ where: { submissionRevisionId: revisionId } });
      await prismaTest.creatorSubmissionRevision.deleteMany({ where: { id: revisionId } });
    }
    if (submissionId) await prismaTest.creatorSubmission.deleteMany({ where: { id: submissionId } });
    if (creatorProfileId) await prismaTest.creatorProfile.deleteMany({ where: { id: creatorProfileId } });
    for (const id of [creatorId, memberId, submitterId, reviewerId]) {
      if (id) await prismaTest.user.deleteMany({ where: { id } });
    }
  } finally {
    await prismaTest.$disconnect();
  }
});

test("C3-I6 enforces independent exact-version content moderation and classification", async () => {
  assert.ok(submitterId && reviewerId && memberId && creatorId);
  const [assetOne, assetTwo] = assetVersionIds;

  const unauthenticated = await asAdmin(null, () => getContentReviews(request("/api/admin/media-content-reviews", "GET")));
  assert.ok(unauthenticated); assert.equal(unauthenticated.status, 401);
  const nonAdmin = await asAdmin(memberId, () => getContentReviews(request("/api/admin/media-content-reviews", "GET")));
  assert.ok(nonAdmin); assert.equal(nonAdmin.status, 403);

  const queue = await asAdmin(reviewerId, () => getContentReviews(request("/api/admin/media-content-reviews", "GET")));
  assert.ok(queue); assert.equal(queue.status, 200);
  const queueData = await queue.json() as { candidates: Array<{ id: string; sourceSha256: string; submissionRevision: { synopsis: string; releaseYear: number } }>; reviews: unknown[] };
  assert.ok(queueData.candidates.some(item => item.id === assetOne));
  assert.ok(queueData.candidates.some(item => item.id === assetTwo));
  const visibleMetadata = queueData.candidates.find(item => item.id === assetOne)?.submissionRevision;
  assert.ok(visibleMetadata?.synopsis.includes("Immutable revision fixture"));
  assert.equal(visibleMetadata?.releaseYear, 2026);

  if (process.env.MEDIA_CONTENT_REVIEW_MIGRATION_TEST === "true") {
    const bypass = await prismaTest.mediaAssetVersion.update({
      where: { id: assetOne },
      data: { status: "CONTENT_APPROVED" },
    }).then(() => false).catch(() => true);
    assert.equal(bypass, true, "direct status update must not bypass content approval");
  }

  const invalidReference = await asAdmin(submitterId, () => createContentReview(request(
    "/api/admin/media-content-reviews", "POST",
    contentEvidence(assetOne, { inspectionEvidenceReference: "https://outside.invalid/report.mp4" }),
  )));
  assert.ok(invalidReference); assert.equal(invalidReference.status, 400);

  const created = await asAdmin(submitterId, () => createContentReview(request(
    "/api/admin/media-content-reviews", "POST", contentEvidence(assetOne),
  )));
  assert.ok(created); assert.equal(created.status, 201, await created.clone().text());
  const createdData = await created.json() as { reviewId: string; status: string };
  assert.equal(createdData.status, "PENDING");

  const pending = await prismaTest.mediaContentReview.findUnique({ where: { assetVersionId: assetOne } });
  assert.ok(pending);
  assert.equal(pending.sourceSha256, "1".repeat(64));
  assert.equal(pending.submittedByUserId, submitterId);
  assert.equal(pending.reviewedByUserId, null);
  const audit = await prismaTest.adminAuditLog.findFirst({
    where: { resourceType: "MediaAssetVersion", resourceId: assetOne, action: "MEDIA_CONTENT_REVIEW_SUBMITTED" },
    select: { actorUserId: true, metadata: true },
  });
  assert.ok(audit);
  assert.equal(audit.actorUserId, submitterId);
  assert.equal(JSON.stringify(audit.metadata).includes(pending.inspectionEvidenceReference), false);

  const selfApproval = await asAdmin(submitterId, () => decideContentReview(request(
    "/api/admin/media-content-reviews", "PATCH",
    { id: createdData.reviewId, status: "APPROVED", ...approvals },
  )));
  assert.ok(selfApproval); assert.equal(selfApproval.status, 409);

  const incomplete = await asAdmin(reviewerId, () => decideContentReview(request(
    "/api/admin/media-content-reviews", "PATCH",
    { id: createdData.reviewId, status: "APPROVED", contentInspected: true },
  )));
  assert.ok(incomplete); assert.equal(incomplete.status, 400);

  const approved = await asAdmin(reviewerId, () => decideContentReview(request(
    "/api/admin/media-content-reviews", "PATCH",
    { id: createdData.reviewId, status: "APPROVED", ...approvals },
  )));
  assert.ok(approved); assert.equal(approved.status, 200, await approved.clone().text());
  const decided = await prismaTest.mediaContentReview.findUnique({ where: { id: createdData.reviewId } });
  assert.ok(decided);
  assert.equal(decided.status, MediaContentReviewStatus.APPROVED);
  assert.equal(decided.reviewedByUserId, reviewerId);
  assert.ok(decided.reviewedAt);
  const approvedAsset = await prismaTest.mediaAssetVersion.findUnique({ where: { id: assetOne } });
  assert.ok(approvedAsset);
  assert.equal(approvedAsset.status, "CONTENT_APPROVED");

  if (process.env.MEDIA_CONTENT_REVIEW_MIGRATION_TEST === "true") {
    const terminalRewrite = await prismaTest.mediaContentReview.update({
      where: { id: decided.id },
      data: { inspectionEvidenceReference: "ModerationVault/NexaFilm/ALTERED" },
    }).then(() => false).catch(() => true);
    assert.equal(terminalRewrite, true, "decided moderation evidence must be immutable");
  }

  const adultCreated = await asAdmin(submitterId, () => createContentReview(request(
    "/api/admin/media-content-reviews", "POST", contentEvidence(assetTwo, { proposedRating: "A", contentDescriptors: ["SEXUAL_CONTENT"] }),
  )));
  assert.ok(adultCreated); assert.equal(adultCreated.status, 201, await adultCreated.clone().text());
  const adultData = await adultCreated.json() as { reviewId: string };
  const adultApprove = await asAdmin(reviewerId, () => decideContentReview(request(
    "/api/admin/media-content-reviews", "PATCH",
    { id: adultData.reviewId, status: "APPROVED", ...approvals },
  )));
  assert.ok(adultApprove); assert.equal(adultApprove.status, 409);
  assert.equal(await prismaTest.mediaContentReview.count({ where: { id: adultData.reviewId, status: "PENDING" } }), 1);

  if (process.env.MEDIA_CONTENT_REVIEW_MIGRATION_TEST === "true") {
    const directAdultApprove = await prismaTest.mediaContentReview.update({
      where: { id: adultData.reviewId },
      data: {
        status: "APPROVED",
        reviewedAt: new Date(),
        reviewedByUserId: reviewerId,
        ...approvals,
      },
    }).then(() => false).catch(() => true);
    assert.equal(directAdultApprove, true, "database trigger must also block A-rated approval");
  }
});
