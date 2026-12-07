import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import { createPlaybackContextResolver, toPlaybackVersionBinding } from "../lib/playback/playback-context-resolver";
import { evaluatePlaybackAuthorization } from "../lib/playback/playback-authorization";
import { hashShareSecret } from "../lib/security/share-secret";
import type { getApiSession } from "../lib/security/api-session";

const runDatabaseTests = process.env.NEXAFILM_PLAYBACK_CONTEXT_DB_TESTS === "true";
const SHA256 = "a".repeat(64);
const AUTHORITY_POLICY = "reviewer-assignment-v1";

type FixtureOptions = {
  visibility?: "PUBLIC" | "UNLISTED" | "PRIVATE";
  omitUploadIntent?: boolean;
  omitModerationAssignment?: boolean;
  omitCopyrightAssignment?: boolean;
  omitModerationDecision?: boolean;
  omitCopyrightDecision?: boolean;
  reviewerRole?: "USER" | "ADMIN" | "SUPERADMIN";
  moderationAssignmentExpiresAt?: Date | null;
  copyrightAssignmentExpiresAt?: Date | null;
  createShareCredential?: boolean;
  omitRenditionVersion?: boolean;
  shareExpiresAt?: Date | null;
};

async function createFixture(options: FixtureOptions = {}) {
  const suffix = randomUUID().replace(/-/g, "");
  const now = new Date(Date.now() + 5000);
  const assignedAt = new Date(now.getTime() - 120_000);
  const decidedAt = new Date(now.getTime() - 60_000);
  const sourceCreatedAt = new Date(now.getTime() - 30_000);
  const ownerId = "ctx-owner-" + suffix;
  const viewerId = "ctx-viewer-" + suffix;
  const reviewerId = "ctx-reviewer-" + suffix;
  const grantorId = "ctx-grantor-" + suffix;
  const channelId = "ctx-channel-" + suffix;
  const videoId = "ctx-video-" + suffix;
  const storageObjectKey = "quarantine/playback-context/" + suffix + ".mp4";

  await prisma.user.createMany({
    data: [
      { id: ownerId, email: "ctx-owner-" + suffix + "@example.invalid", isEmailVerified: true },
      { id: viewerId, email: "ctx-viewer-" + suffix + "@example.invalid", isEmailVerified: true },
      { id: reviewerId, email: "ctx-reviewer-" + suffix + "@example.invalid", isEmailVerified: true, role: options.reviewerRole ?? "USER" },
      { id: grantorId, email: "ctx-grantor-" + suffix + "@example.invalid", isEmailVerified: true, role: "ADMIN" },
    ],
  });

  await prisma.channel.create({
    data: {
      id: channelId,
      ownerUserId: ownerId,
      handle: "ctx-" + suffix.slice(0, 20),
      name: "Playback Context Test Channel",
      status: "ACTIVE",
    },
  });

  await prisma.video.create({
    data: {
      id: videoId,
      channelId,
      title: "Resolver test video",
      description: "Disposable PostgreSQL context resolver fixture",
      visibility: options.visibility ?? "UNLISTED",
      status: "READY",
      publishedAt: options.visibility === "PRIVATE" ? null : sourceCreatedAt,
    },
  });

  const asset = await prisma.videoAsset.create({
    data: {
      videoId,
      storageObjectKey,
      sourceSha256: SHA256,
      fileSizeBytes: 1024n,
      mimeType: "video/mp4",
      status: "READY",
    },
  });

  if (!options.omitUploadIntent) {
    const uploadIntent = await prisma.uploadIntent.create({
      data: {
        ownerUserId: ownerId,
        channelId,
        videoId,
        idempotencyKeyHash: createHash("sha256").update("key:" + suffix).digest("hex"),
        requestFingerprint: createHash("sha256").update("fingerprint:" + suffix).digest("hex"),
        storageObjectKey,
        declaredBytes: 1024n,
        declaredMimeType: "video/mp4",
        displayFilename: "resolver-test.mp4",
        policyVersion: "upload-policy-v1",
        state: "COMPLETED",
        expectedPartCount: 1,
        sourceSha256: SHA256,
        objectVersion: "source-version-" + suffix,
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        verifiedBytes: 1024n,
        verifiedAt: sourceCreatedAt,
        completedAt: sourceCreatedAt,
        createdAt: sourceCreatedAt,
      },
    });

    const sourceVersion = await prisma.videoAssetSourceVersion.create({
      data: {
        assetId: asset.id,
        videoId,
        uploadIntentId: uploadIntent.id,
        version: 1,
        sourceObjectKey: storageObjectKey,
        sourceObjectVersion: uploadIntent.objectVersion!,
        sourceSha256: SHA256,
        sourceFileSizeBytes: 1024n,
        sourceMimeType: "video/mp4",
      },
    });

    if (options.omitRenditionVersion !== true) {
      await prisma.videoRenditionVersion.create({
        data: {
          assetId: asset.id,
          videoId,
          sourceVersionId: sourceVersion.id,
          sourceSha256: SHA256,
          profileKey: "hls-720p",
          revision: 1,
          storageObjectKey: "private/renditions/" + suffix + "/hls-720p.m3u8",
          storageObjectVersion: "rendition-version-" + suffix,
          sha256: "b".repeat(64),
          fileSizeBytes: 512n,
          mimeType: "application/vnd.apple.mpegurl",
        },
      });

      await prisma.videoRenditionVersion.create({
        data: {
          assetId: asset.id,
          videoId,
          sourceVersionId: sourceVersion.id,
          sourceSha256: SHA256,
          profileKey: "hls-720p",
          revision: 2,
          storageObjectKey: "private/renditions/" + suffix + "/hls-720p-r2.m3u8",
          storageObjectVersion: "rendition-version-latest-" + suffix,
          sha256: "c".repeat(64),
          fileSizeBytes: 513n,
          mimeType: "application/vnd.apple.mpegurl",
        },
      });
    }
  }

  const moderationCase = await prisma.moderationCase.create({
    data: {
      videoId,
      status: "ACTIONED",
      assignedToUserId: reviewerId,
      decidedByUserId: reviewerId,
      decisionReason: "Test case resolved through a separate typed playback release.",
      resolvedAt: sourceCreatedAt,
    },
  });

  const copyrightClaim = await prisma.copyrightClaim.create({
    data: {
      videoId,
      claimantName: "Independent claimant",
      claimantEmail: "claimant-" + suffix + "@example.invalid",
      status: "RESOLVED",
      reviewedByUserId: reviewerId,
      responseReason: "Rights review completed.",
      resolvedAt: sourceCreatedAt,
    },
  });

  let moderationAssignmentId: string | null = null;
  if (!options.omitModerationAssignment) {
    const assignment = await prisma.playbackReviewerCapabilityAssignment.create({
      data: {
        userId: reviewerId,
        grantedByUserId: grantorId,
        capability: "MODERATION_RELEASE",
        moderationCaseId: moderationCase.id,
        authorityPolicyVersion: AUTHORITY_POLICY,
        assignedAt,
        expiresAt: options.moderationAssignmentExpiresAt ?? null,
      },
    });
    moderationAssignmentId = assignment.id;
  }

  let copyrightAssignmentId: string | null = null;
  if (!options.omitCopyrightAssignment) {
    const assignment = await prisma.playbackReviewerCapabilityAssignment.create({
      data: {
        userId: reviewerId,
        grantedByUserId: grantorId,
        capability: "COPYRIGHT_CLEARANCE",
        copyrightClaimId: copyrightClaim.id,
        authorityPolicyVersion: AUTHORITY_POLICY,
        assignedAt,
        expiresAt: options.copyrightAssignmentExpiresAt ?? null,
      },
    });
    copyrightAssignmentId = assignment.id;
  }

  let moderationDecisionId: string | null = null;
  if (!options.omitModerationDecision) {
    const decision = await prisma.videoPlaybackReleaseDecision.create({
      data: {
        videoId,
        gateType: "MODERATION",
        decision: "ALLOW",
        sequence: 1,
        policyVersion: "playback-moderation-v1",
        reasonCode: "CONTENT_REVIEWED",
        decidedByUserId: reviewerId,
        reviewerCapability: "video.moderation.release",
        authorityPolicyVersion: AUTHORITY_POLICY,
        moderationCaseId: moderationCase.id,
        decidedAt,
      },
    });
    moderationDecisionId = decision.id;
  }

  let copyrightDecisionId: string | null = null;
  if (!options.omitCopyrightDecision) {
    const decision = await prisma.videoPlaybackReleaseDecision.create({
      data: {
        videoId,
        gateType: "COPYRIGHT",
        decision: "ALLOW",
        sequence: 1,
        policyVersion: "playback-copyright-v1",
        reasonCode: "RIGHTS_CLEARED",
        decidedByUserId: reviewerId,
        reviewerCapability: "video.copyright.clearance",
        authorityPolicyVersion: AUTHORITY_POLICY,
        copyrightClaimId: copyrightClaim.id,
        decidedAt,
      },
    });
    copyrightDecisionId = decision.id;
  }

  const shareSecret = randomBytes(32).toString("hex");
  let shareCredentialId: string | null = null;
  if ((options.visibility ?? "UNLISTED") === "UNLISTED" && options.createShareCredential !== false) {
    const credential = await prisma.videoShareCredential.create({
      data: {
        videoId,
        createdByUserId: ownerId,
        tokenHash: hashShareSecret(shareSecret),
        createdAt: sourceCreatedAt,
        expiresAt: options.shareExpiresAt ?? null,
      },
    });
    shareCredentialId = credential.id;
  }

  return {
    now,
    ownerId,
    viewerId,
    reviewerId,
    grantorId,
    channelId,
    videoId,
    storageObjectKey,
    shareSecret,
    shareCredentialId,
    moderationCaseId: moderationCase.id,
    copyrightClaimId: copyrightClaim.id,
    moderationAssignmentId,
    copyrightAssignmentId,
    moderationDecisionId,
    copyrightDecisionId,
  };
}

function makeResolver(
  session: unknown,
  now: Date,
  options: {
    rateAllowed?: boolean;
    rateCalls?: Array<{ scope: string; identifier: string; limit: number; windowSeconds: number }>;
  } = {},
) {
  const calls = options.rateCalls ?? [];
  return createPlaybackContextResolver({
    database: prisma,
    getSession: async () => session as Awaited<ReturnType<typeof getApiSession>>,
    now: () => now,
    consumeRateLimit: async (scope, identifier, limit, windowSeconds) => {
      calls.push({ scope, identifier, limit, windowSeconds });
      return {
        allowed: options.rateAllowed ?? true,
        limit,
        remaining: options.rateAllowed === false ? 0 : limit - 1,
        retryAfterSeconds: 60,
      };
    },
  });
}

test("Phase 4.5 PostgreSQL resolver: trusted session, assignments, release chains, source version and share credentials", {
  skip: !runDatabaseTests,
}, async (t) => {
  // Rows are deliberately retained: immutable decision/assignment/credential history must not
  // be deleted. CI creates and destroys a fresh disposable PostgreSQL service for this run.
  await t.test("public anonymous context resolves only with both currently-authorized release gates and a verified source version", async () => {
    const f = await createFixture({ visibility: "PUBLIC" });
    const resolver = makeResolver(null, f.now);
    const result = await resolver({ videoId: f.videoId });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.context.viewer, null);
    assert.equal(result.context.moderationRelease?.reviewerAuthorized, true);
    assert.equal(result.context.copyrightRelease?.reviewerAuthorized, true);
    assert.equal(result.internalVersionRefs.uploadIntentId !== null, true);
    assert.equal(result.internalVersionRefs.sourceVersionId !== null, true);
    assert.equal(result.internalVersionRefs.sourceObjectKey, f.storageObjectKey);
    assert.equal(result.internalVersionRefs.sourceSha256, SHA256);
    assert.equal(result.internalVersionRefs.sourceObjectVersion?.startsWith("source-version-"), true);
    assert.equal(result.internalVersionRefs.renditions.length, 1);
    assert.equal(result.internalVersionRefs.renditions[0].profileKey, "hls-720p");
    assert.equal(result.internalVersionRefs.renditions[0].revision, 2);
    assert.equal(result.internalVersionRefs.renditions[0].sha256, "c".repeat(64));
    assert.equal(result.internalVersionRefs.renditions[0].storageObjectVersion.startsWith("rendition-version-latest-"), true);
    const grantBinding = toPlaybackVersionBinding(result);
    assert.equal(grantBinding?.sourceVersion.id, result.internalVersionRefs.sourceVersionId);
    assert.equal(grantBinding?.sourceVersion.sha256, SHA256);
    assert.equal(grantBinding?.renditions.length, 1);
    assert.equal(grantBinding?.renditions[0].sourceVersionId, result.internalVersionRefs.sourceVersionId);
    assert.equal(grantBinding?.renditions[0].revision, 2);
    assert.equal(evaluatePlaybackAuthorization(result.context).allowed, true);
  });

  await t.test("unlisted anonymous viewer requires the exact reusable video-bound share secret", async () => {
    const f = await createFixture();
    const rateCalls: Array<{ scope: string; identifier: string; limit: number; windowSeconds: number }> = [];
    const resolver = makeResolver(null, f.now, { rateCalls });
    const missing = await resolver({ videoId: f.videoId });
    assert.equal(missing.ok, true);
    if (missing.ok) {
      assert.deepEqual(evaluatePlaybackAuthorization(missing.context), {
        allowed: false,
        code: "UNLISTED_CREDENTIAL_REQUIRED",
      });
    }

    const valid = await resolver({
      videoId: f.videoId,
      unlistedShareSecret: f.shareSecret,
      rateLimitIdentifier: "198.51.100.20",
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.context.unlistedShareCredentialValid, true);
      assert.equal(evaluatePlaybackAuthorization(valid.context).allowed, true);
      assert.equal(valid.internalVersionRefs.shareCredentialId, f.shareCredentialId);
      assert.equal(JSON.stringify(valid).includes(f.shareSecret), false);
      assert.equal(JSON.stringify(valid).includes(hashShareSecret(f.shareSecret)), false);
    }
    assert.equal(rateCalls.length, 1);
    assert.equal(rateCalls[0].scope, "playback-unlisted-share");
    assert.equal(rateCalls[0].limit, 30);
    assert.equal(rateCalls[0].windowSeconds, 900);
  });

  await t.test("signed-in viewer identity is derived from the server session and re-read from PostgreSQL", async () => {
    const f = await createFixture({ visibility: "PUBLIC" });
    const resolver = makeResolver({ user: { id: f.viewerId } }, f.now);
    const result = await resolver({ videoId: f.videoId });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.context.viewer?.id, f.viewerId);
      assert.equal(result.context.viewer?.sessionValid, true);
      assert.equal(evaluatePlaybackAuthorization(result.context).allowed, true);
    }
  });

  await t.test("session-shaped identity without a valid subject is not downgraded to anonymous", async () => {
    const f = await createFixture({ visibility: "PUBLIC" });
    const resolver = makeResolver({ user: { name: "No subject" } }, f.now);
    assert.deepEqual(await resolver({ videoId: f.videoId }), { ok: false, code: "UNAUTHORIZED" });
  });

  await t.test("missing, banned or unverified signed-in accounts fail closed", async () => {
    const f = await createFixture({ visibility: "PUBLIC" });
    await prisma.user.update({ where: { id: f.viewerId }, data: { isBanned: true } });
    const resolver = makeResolver({ user: { id: f.viewerId } }, f.now);
    const result = await resolver({ videoId: f.videoId });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(evaluatePlaybackAuthorization(result.context), {
        allowed: false,
        code: "VIEWER_NOT_ELIGIBLE",
      });
    }
    const unknown = await makeResolver({ user: { id: "missing-session-user" } }, f.now)({ videoId: f.videoId });
    assert.deepEqual(unknown, { ok: false, code: "UNAUTHORIZED" });
  });

  await t.test("ADMIN role alone does not authorize a moderation or copyright release", async () => {
    const f = await createFixture({ visibility: "PUBLIC", reviewerRole: "ADMIN", omitModerationAssignment: true });
    const resolver = makeResolver(null, f.now);
    const result = await resolver({ videoId: f.videoId });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.context.moderationRelease, null);
      assert.equal(result.context.copyrightRelease?.reviewerAuthorized, true);
      assert.deepEqual(evaluatePlaybackAuthorization(result.context), {
        allowed: false,
        code: "MODERATION_NOT_RELEASED",
      });
    }
  });

  await t.test("missing release decision and a superseding HOLD both block the effective gate", async () => {
    const missing = await createFixture({ visibility: "PUBLIC", omitCopyrightDecision: true });
    const missingResult = await makeResolver(null, missing.now)({ videoId: missing.videoId });
    assert.equal(missingResult.ok, true);
    if (missingResult.ok) {
      assert.equal(missingResult.context.copyrightRelease, null);
      assert.deepEqual(evaluatePlaybackAuthorization(missingResult.context), {
        allowed: false,
        code: "COPYRIGHT_NOT_RELEASED",
      });
    }

    const held = await createFixture({ visibility: "PUBLIC" });
    const root = await prisma.videoPlaybackReleaseDecision.findUniqueOrThrow({
      where: { id: held.moderationDecisionId! },
    });
    await prisma.videoPlaybackReleaseDecision.create({
      data: {
        videoId: held.videoId,
        gateType: "MODERATION",
        decision: "HOLD",
        sequence: 2,
        policyVersion: "playback-moderation-v1",
        reasonCode: "NEW_HOLD",
        decidedByUserId: held.reviewerId,
        reviewerCapability: "video.moderation.release",
        authorityPolicyVersion: AUTHORITY_POLICY,
        moderationCaseId: held.moderationCaseId,
        supersedesDecisionId: root.id,
        decidedAt: new Date(held.now.getTime() - 10_000),
      },
    });
    const heldResult = await makeResolver(null, held.now)({ videoId: held.videoId });
    assert.equal(heldResult.ok, true);
    if (heldResult.ok) {
      assert.equal(heldResult.context.moderationRelease?.decision, "HOLD");
      assert.deepEqual(evaluatePlaybackAuthorization(heldResult.context), {
        allowed: false,
        code: "MODERATION_NOT_RELEASED",
      });
    }
  });

  await t.test("revoked or expired case-scoped reviewer assignment no longer authorizes an old ALLOW", async () => {
    const revoked = await createFixture({ visibility: "PUBLIC" });
    await prisma.playbackReviewerCapabilityAssignment.update({
      where: { id: revoked.moderationAssignmentId! },
      data: { revokedAt: new Date(Date.now() - 1000) },
    });
    const revokedResult = await makeResolver(null, revoked.now)({ videoId: revoked.videoId });
    assert.equal(revokedResult.ok, true);
    if (revokedResult.ok) {
      assert.equal(revokedResult.context.moderationRelease, null);
      assert.deepEqual(evaluatePlaybackAuthorization(revokedResult.context), {
        allowed: false,
        code: "MODERATION_NOT_RELEASED",
      });
    }

    const expiredAt = new Date(Date.now() - 10_000);
    const expired = await createFixture({
      visibility: "PUBLIC",
      moderationAssignmentExpiresAt: expiredAt,
    });
    const expiredResult = await makeResolver(null, expired.now)({ videoId: expired.videoId });
    assert.equal(expiredResult.ok, true);
    if (expiredResult.ok) assert.equal(expiredResult.context.moderationRelease, null);
  });

  await t.test("reviewer account ban invalidates both release decisions", async () => {
    const f = await createFixture({ visibility: "PUBLIC" });
    await prisma.user.update({ where: { id: f.reviewerId }, data: { isBanned: true } });
    const result = await makeResolver(null, f.now)({ videoId: f.videoId });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.context.moderationRelease, null);
      assert.equal(result.context.copyrightRelease, null);
      assert.deepEqual(evaluatePlaybackAuthorization(result.context), {
        allowed: false,
        code: "MODERATION_NOT_RELEASED",
      });
    }
  });

  await t.test("a later open copyright claim blocks an earlier rights ALLOW", async () => {
    const f = await createFixture({ visibility: "PUBLIC" });
    await prisma.copyrightClaim.create({
      data: {
        videoId: f.videoId,
        claimantName: "New claimant",
        claimantEmail: "new-claimant@example.invalid",
        status: "OPEN",
      },
    });
    const result = await makeResolver(null, f.now)({ videoId: f.videoId });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.context.copyrightRelease, null);
      assert.deepEqual(evaluatePlaybackAuthorization(result.context), {
        allowed: false,
        code: "COPYRIGHT_NOT_RELEASED",
      });
    }
  });

  await t.test("claimant and video owner cannot receive a scoped reviewer assignment for their own case", async () => {
    const claimant = await createFixture({ visibility: "PUBLIC" });
    const selfClaim = await prisma.copyrightClaim.create({
      data: {
        videoId: claimant.videoId,
        claimantName: "Reviewer",
        claimantEmail: "ctx-reviewer-" + claimant.reviewerId.split("ctx-reviewer-")[1] + "@example.invalid",
        status: "REVIEWING",
        reviewedByUserId: claimant.reviewerId,
      },
    });
    await assert.rejects(() => prisma.playbackReviewerCapabilityAssignment.create({
      data: {
        userId: claimant.reviewerId,
        grantedByUserId: claimant.grantorId,
        capability: "COPYRIGHT_CLEARANCE",
        copyrightClaimId: selfClaim.id,
        authorityPolicyVersion: AUTHORITY_POLICY,
      },
    }));

    const ownerCase = await prisma.moderationCase.create({
      data: {
        videoId: claimant.videoId,
        status: "REVIEWING",
        assignedToUserId: claimant.ownerId,
      },
    });
    await assert.rejects(() => prisma.playbackReviewerCapabilityAssignment.create({
      data: {
        userId: claimant.ownerId,
        grantedByUserId: claimant.grantorId,
        capability: "MODERATION_RELEASE",
        moderationCaseId: ownerCase.id,
        authorityPolicyVersion: AUTHORITY_POLICY,
      },
    }));
  });

  await t.test("wrong-video, malformed, expired and revoked share secrets all fail closed", async () => {
    const first = await createFixture();
    const other = await createFixture();
    const resolver = makeResolver(null, first.now);
    assert.deepEqual(await resolver({
      videoId: first.videoId,
      unlistedShareSecret: other.shareSecret,
      rateLimitIdentifier: "198.51.100.21",
    }), { ok: false, code: "INVALID_SHARE_CREDENTIAL" });
    assert.deepEqual(await resolver({
      videoId: first.videoId,
      unlistedShareSecret: "not-a-64-character-secret",
      rateLimitIdentifier: "198.51.100.21",
    }), { ok: false, code: "INVALID_SHARE_CREDENTIAL" });

    const expiry = new Date(Date.now() - 5000);
    const expired = await createFixture({
      shareExpiresAt: expiry,
    });
    const expiredResult = await makeResolver(null, expired.now)({
      videoId: expired.videoId,
      unlistedShareSecret: expired.shareSecret,
      rateLimitIdentifier: "198.51.100.22",
    });
    assert.deepEqual(expiredResult, { ok: false, code: "INVALID_SHARE_CREDENTIAL" });

    const revoked = await createFixture();
    await prisma.videoShareCredential.update({
      where: { id: revoked.shareCredentialId! },
      data: { revokedAt: new Date(Date.now() - 1000) },
    });
    const revokedResult = await makeResolver(null, revoked.now)({
      videoId: revoked.videoId,
      unlistedShareSecret: revoked.shareSecret,
      rateLimitIdentifier: "198.51.100.23",
    });
    assert.deepEqual(revokedResult, { ok: false, code: "INVALID_SHARE_CREDENTIAL" });
  });

  await t.test("a secret is never accepted for PUBLIC or PRIVATE videos", async () => {
    for (const visibility of ["PUBLIC", "PRIVATE"] as const) {
      const f = await createFixture({ visibility });
      const result = await makeResolver(null, f.now)({
        videoId: f.videoId,
        unlistedShareSecret: randomBytes(32).toString("hex"),
        rateLimitIdentifier: "198.51.100.24",
      });
      assert.deepEqual(result, { ok: false, code: "INVALID_SHARE_CREDENTIAL" });
    }
  });

  await t.test("private video remains owner-only and owner preview requires no share secret", async () => {
    const f = await createFixture({ visibility: "PRIVATE" });
    const ownerResult = await makeResolver({ user: { id: f.ownerId } }, f.now)({ videoId: f.videoId });
    assert.equal(ownerResult.ok, true);
    if (ownerResult.ok) assert.equal(evaluatePlaybackAuthorization(ownerResult.context).allowed, true);

    const otherResult = await makeResolver({ user: { id: f.viewerId } }, f.now)({ videoId: f.videoId });
    assert.equal(otherResult.ok, true);
    if (otherResult.ok) {
      assert.deepEqual(evaluatePlaybackAuthorization(otherResult.context), {
        allowed: false,
        code: "PRIVATE_OWNER_ONLY",
      });
    }
  });

  await t.test("ready asset without exact completed upload object-version binding is rejected", async () => {
    const f = await createFixture({ visibility: "PUBLIC", omitUploadIntent: true });
    assert.deepEqual(await makeResolver(null, f.now)({ videoId: f.videoId }), {
      ok: false,
      code: "ASSET_SOURCE_UNBOUND",
    });
  });

  await t.test("READY asset without an immutable source-bound rendition version is rejected", async () => {
    const f = await createFixture({ visibility: "PUBLIC", omitRenditionVersion: true });
    assert.deepEqual(await makeResolver(null, f.now)({ videoId: f.videoId }), {
      ok: false,
      code: "RENDITION_NOT_BOUND",
    });
  });

  await t.test("share verification is rate-limited and fails closed when the limiter blocks or is unavailable", async () => {
    const f = await createFixture();
    const blocked = makeResolver(null, f.now, { rateAllowed: false });
    assert.deepEqual(await blocked({
      videoId: f.videoId,
      unlistedShareSecret: f.shareSecret,
      rateLimitIdentifier: "198.51.100.25",
    }), { ok: false, code: "RATE_LIMITED", retryAfterSeconds: 60 });

    const missingIdentifier = await makeResolver(null, f.now)({
      videoId: f.videoId,
      unlistedShareSecret: f.shareSecret,
    });
    assert.deepEqual(missingIdentifier, { ok: false, code: "CONTEXT_UNAVAILABLE" });
  });

  await t.test("current visibility and revoked state are re-read on the next resolution", async () => {
    const f = await createFixture();
    const resolver = makeResolver(null, f.now);
    const first = await resolver({
      videoId: f.videoId,
      unlistedShareSecret: f.shareSecret,
      rateLimitIdentifier: "198.51.100.26",
    });
    assert.equal(first.ok, true);

    await prisma.video.update({ where: { id: f.videoId }, data: { visibility: "PUBLIC" } });
    const second = await resolver({
      videoId: f.videoId,
      unlistedShareSecret: f.shareSecret,
      rateLimitIdentifier: "198.51.100.26",
    });
    assert.deepEqual(second, { ok: false, code: "INVALID_SHARE_CREDENTIAL" });
  });
});
