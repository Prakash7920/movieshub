import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  CreatorContentType,
  CreatorMediaRole,
  CreatorProfileStatus,
  CreatorSubmissionRevisionStatus,
  CreatorSubmissionStatus,
  CreatorRightsReviewStatus,
  MediaTechnicalReviewStatus,
  Role,
} from "@prisma/client";
import {
  GET as getTechnicalReviews,
  PATCH as decideTechnicalReview,
  POST as createTechnicalReview,
} from "../app/api/admin/media-technical-reviews/route";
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
let uploadIntentId: string | null = null;
let assetVersionId: string | null = null;

function request(path: string, method: "GET" | "POST" | "PATCH", body?: Record<string, unknown>): Request {
  const origin = "https://media-technical-review-test.example";
  return new Request(origin + path, {
    method,
    headers: { origin, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function asAdmin<T>(userId: string | null, callback: () => Promise<T>): Promise<T> {
  return runWithAdminSessionForIntegrationTest(userId ? { user: { id: userId } } : null, callback);
}

function technicalEvidence(overrides: Record<string, unknown> = {}) {
  return {
    assetVersionId: assetVersionId!,
    scannerName: "NexaFilm-Test-Scanner",
    scannerVersion: "1.0.0",
    scanPolicyVersion: "NEXAFILM-TECH-1",
    evidenceReference: "InspectionVault/NexaFilm/TECH-REPORT-001",
    evidenceSha256: "b".repeat(64),
    malwareScanClean: true,
    fileSignatureVerified: true,
    mediaProbePassed: true,
    parserSandboxPassed: true,
    scanCompletedAt: new Date(Date.now() - 60_000).toISOString(),
    ...overrides,
  };
}

before(async () => {
  if (process.env.MOVIESHUB_E2E !== "true") throw new Error("Media technical-review tests require MOVIESHUB_E2E=true.");
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is required.");
  const databaseUrl = new URL(raw);
  const databaseName = databaseUrl.pathname.split("/").filter(Boolean)[0] ?? "";
  if (!["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname) ||
    !["movieshub_test", "nexafilm_migration_test"].includes(databaseName)) {
    throw new Error("Media technical-review tests may only use an isolated localhost test database.");
  }
  await prismaTest.$connect();

  const users = await prismaTest.user.createManyAndReturn({
    data: [
      { email: "technical-submitter-" + suffix + "@example.invalid", role: Role.ADMIN, isEmailVerified: true },
      { email: "technical-reviewer-" + suffix + "@example.invalid", role: Role.SUPERADMIN, isEmailVerified: true },
      { email: "technical-member-" + suffix + "@example.invalid", role: Role.USER, isEmailVerified: true },
      { email: "technical-creator-" + suffix + "@example.invalid", role: Role.USER, isEmailVerified: true },
    ],
    select: { id: true, email: true },
  });
  submitterId = users.find(user => user.email.startsWith("technical-submitter-"))!.id;
  reviewerId = users.find(user => user.email.startsWith("technical-reviewer-"))!.id;
  memberId = users.find(user => user.email.startsWith("technical-member-"))!.id;
  creatorId = users.find(user => user.email.startsWith("technical-creator-"))!.id;

  const profile = await prismaTest.creatorProfile.create({
    data: {
      userId: creatorId,
      publicName: "Technical Review Fixture",
      adultEligibilityConfirmed: true,
      status: CreatorProfileStatus.APPROVED,
    },
    select: { id: true },
  });
  creatorProfileId = profile.id;
  const submission = await prismaTest.creatorSubmission.create({
    data: {
      creatorProfileId,
      title: "Technical Fixture",
      synopsis: "Synthetic integration fixture for exact asset technical review.",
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
      creatorSubmissionId: submissionId,
      revisionNumber: 1,
      title: "Technical Fixture",
      synopsis: "Synthetic integration fixture for exact asset technical review.",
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
      evidenceReference: "LegalVault/NexaFilm/TECHNICAL-FIXTURE",
      evidenceSha256: "c".repeat(64),
      ownerApprovalReference: "OwnerApprovals/NexaFilm/TECHNICAL-FIXTURE",
      legalApprovalReference: "LegalReviews/NexaFilm/TECHNICAL-FIXTURE",
      allowedTerritories: ["IN"],
      allowedLanguages: ["ta"],
      permittedMediaRoles: [CreatorMediaRole.PRIMARY_VIDEO],
      startDate: new Date(Date.now() - 60_000),
      expiryDate: new Date(Date.now() + 7 * 86_400_000),
      uploadAllowed: true,
      hostingAllowed: true,
      processingAllowed: true,
      ottVodStreamingAllowed: true,
      submittedByUserId: submitterId,
    },
    select: { id: true },
  });
  await prismaTest.creatorRightsReview.update({
    where: { id: rights.id },
    data: {
      status: CreatorRightsReviewStatus.APPROVED,
      reviewedAt: new Date(),
      reviewedByUserId: reviewerId,
      evidenceInspected: true,
      rightsScopeConfirmed: true,
      ownerApprovalConfirmed: true,
      legalApprovalConfirmed: true,
    },
  });

  const intent = await prismaTest.uploadIntent.create({
    data: {
      submissionRevisionId: revisionId,
      mediaRole: CreatorMediaRole.PRIMARY_VIDEO,
      territoryCode: "IN",
      idempotencyKey: "technical-review-" + suffix,
      maxFileSizeBytes: 4n * 1024n * 1024n * 1024n,
      allowedMimeTypes: ["video/mp4"],
      maxDurationSeconds: 10_800,
      expiresAt: new Date(Date.now() + 15 * 60_000),
    },
    select: { id: true },
  });
  uploadIntentId = intent.id;
  const authorizedAt = new Date();
  await prismaTest.uploadIntent.update({
    where: { id: uploadIntentId },
    data: { status: "AUTHORIZED", authorizedAt },
  });
  await prismaTest.uploadIntent.update({
    where: { id: uploadIntentId },
    data: { status: "COMPLETED", completedAt: new Date() },
  });

  const asset = await prismaTest.mediaAssetVersion.create({
    data: {
      submissionRevisionId: revisionId,
      uploadIntentId,
      versionNumber: 1,
      sourceSha256: "d".repeat(64),
      fileSizeBytes: 12_345_678n,
      detectedMimeType: "video/mp4",
      durationSeconds: 720,
      widthPixels: 1920,
      heightPixels: 1080,
      storageProvider: "test-private",
      storageAssetRef: "quarantine/technical-fixture/asset-v1",
    },
    select: { id: true },
  });
  assetVersionId = asset.id;
  await prismaTest.mediaAssetVersion.update({
    where: { id: assetVersionId },
    data: { status: "PROCESSING" },
  });
  await prismaTest.mediaAssetVersion.update({
    where: { id: assetVersionId },
    data: { status: "TECHNICAL_REVIEW", validatedAt: new Date() },
  });
});

after(async () => {
  try {
    if (assetVersionId) await prismaTest.mediaTechnicalReview.deleteMany({ where: { assetVersionId } });
    if (revisionId) await prismaTest.creatorRightsReview.deleteMany({ where: { submissionRevisionId: revisionId } });
    if (assetVersionId) await prismaTest.mediaAssetVersion.deleteMany({ where: { id: assetVersionId } });
    if (uploadIntentId) await prismaTest.uploadIntent.deleteMany({ where: { id: uploadIntentId } });
    if (revisionId) await prismaTest.creatorSubmissionRevision.deleteMany({ where: { id: revisionId } });
    if (submissionId) await prismaTest.creatorSubmission.deleteMany({ where: { id: submissionId } });
    if (creatorProfileId) await prismaTest.creatorProfile.deleteMany({ where: { id: creatorProfileId } });
    if (creatorId) await prismaTest.user.deleteMany({ where: { id: creatorId } });
    if (memberId) await prismaTest.user.deleteMany({ where: { id: memberId } });
    if (submitterId) await prismaTest.user.deleteMany({ where: { id: submitterId } });
    if (reviewerId) await prismaTest.user.deleteMany({ where: { id: reviewerId } });
  } finally {
    await prismaTest.$disconnect();
  }
});

test("C3-I5 requires admin-only evidence intake and independent exact-version approval", async () => {
  assert.ok(submitterId && reviewerId && memberId && assetVersionId);

  const unauthenticated = await asAdmin(null, () => getTechnicalReviews(request("/api/admin/media-technical-reviews", "GET")));
  assert.ok(unauthenticated); assert.equal(unauthenticated.status, 401);
  const nonAdmin = await asAdmin(memberId, () => getTechnicalReviews(request("/api/admin/media-technical-reviews", "GET")));
  assert.ok(nonAdmin); assert.equal(nonAdmin.status, 403);

  const invalidReference = await asAdmin(submitterId, () => createTechnicalReview(request(
    "/api/admin/media-technical-reviews", "POST", technicalEvidence({ evidenceReference: "https://outside.invalid/report.json" }),
  )));
  assert.ok(invalidReference); assert.equal(invalidReference.status, 400);

  if (process.env.MEDIA_TECHNICAL_REVIEW_MIGRATION_TEST === "true") {
    await assert.rejects(prismaTest.mediaAssetVersion.update({
      where: { id: assetVersionId },
      data: { status: "READY_FOR_REVIEW" },
    }));
  }

  const created = await asAdmin(submitterId, () => createTechnicalReview(request(
    "/api/admin/media-technical-reviews", "POST", technicalEvidence(),
  )));
  assert.ok(created); assert.equal(created.status, 201, await created.clone().text());
  const createdData = await created.json() as { reviewId: string; status: string };
  assert.equal(createdData.status, "PENDING");

  const sameReviewer = await asAdmin(submitterId, () => decideTechnicalReview(request(
    "/api/admin/media-technical-reviews", "PATCH",
    { id: createdData.reviewId, status: "APPROVED", evidenceInspected: true, fileFactsMatched: true, technicalCriteriaConfirmed: true },
  )));
  assert.ok(sameReviewer); assert.equal(sameReviewer.status, 409);

  const missingAttestation = await asAdmin(reviewerId, () => decideTechnicalReview(request(
    "/api/admin/media-technical-reviews", "PATCH",
    { id: createdData.reviewId, status: "APPROVED", evidenceInspected: true },
  )));
  assert.ok(missingAttestation); assert.equal(missingAttestation.status, 400);

  const approved = await asAdmin(reviewerId, () => decideTechnicalReview(request(
    "/api/admin/media-technical-reviews", "PATCH",
    {
      id: createdData.reviewId,
      status: "APPROVED",
      evidenceInspected: true,
      fileFactsMatched: true,
      technicalCriteriaConfirmed: true,
    },
  )));
  assert.ok(approved); assert.equal(approved.status, 200, await approved.clone().text());
  const asset = await prismaTest.mediaAssetVersion.findUnique({ where: { id: assetVersionId } });
  assert.ok(asset);
  assert.equal(asset.status, "READY_FOR_REVIEW");

  const review = await prismaTest.mediaTechnicalReview.findUnique({ where: { assetVersionId } });
  assert.ok(review);
  assert.equal(review.status, MediaTechnicalReviewStatus.APPROVED);
  assert.equal(review.reviewedByUserId, reviewerId);

  if (process.env.MEDIA_TECHNICAL_REVIEW_MIGRATION_TEST === "true") {
    await assert.rejects(prismaTest.mediaTechnicalReview.update({
      where: { id: review.id },
      data: { evidenceReference: "InspectionVault/NexaFilm/ALTERED" },
    }));
  }
});
