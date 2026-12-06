import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";

const runDatabaseTests = process.env.NEXAFILM_PLAYBACK_DB_TESTS === "true";

async function createFixture() {
  const suffix = randomUUID().replace(/-/g, "");
  const ownerId = "playback-owner-" + suffix;
  const reviewerId = "playback-reviewer-" + suffix;
  const channelId = "playback-channel-" + suffix;
  const videoId = "playback-unlisted-" + suffix;
  const siblingVideoId = "playback-sibling-" + suffix;
  const privateVideoId = "playback-private-" + suffix;
  const publicVideoId = "playback-public-" + suffix;

  await prisma.user.createMany({
    data: [
      { id: ownerId, email: "playback-owner-" + suffix + "@example.invalid", isEmailVerified: true },
      { id: reviewerId, email: "playback-reviewer-" + suffix + "@example.invalid", isEmailVerified: true },
    ],
  });
  await prisma.channel.create({
    data: { id: channelId, ownerUserId: ownerId, handle: "pb-" + suffix.slice(0, 24), name: "Playback persistence test channel" },
  });
  const videoData = [
    { id: videoId, visibility: "UNLISTED" as const },
    { id: siblingVideoId, visibility: "UNLISTED" as const },
    { id: privateVideoId, visibility: "PRIVATE" as const },
    { id: publicVideoId, visibility: "PUBLIC" as const },
  ];
  await prisma.video.createMany({
    data: videoData.map((video) => ({
      id: video.id, channelId, title: "Persistence test video",
      description: "Disposable database fixture", visibility: video.visibility,
    })),
  });
  const [moderationCase, siblingModerationCase, copyrightClaim] = await Promise.all([
    prisma.moderationCase.create({ data: { videoId, status: "REVIEWING" } }),
    prisma.moderationCase.create({ data: { videoId: siblingVideoId, status: "REVIEWING" } }),
    prisma.copyrightClaim.create({
      data: { videoId, claimantName: "Playback Test Claimant", claimantEmail: "claimant@example.invalid", status: "REVIEWING" },
    }),
  ]);
  return { ownerId, reviewerId, videoId, siblingVideoId, privateVideoId, publicVideoId,
    moderationCaseId: moderationCase.id, siblingModerationCaseId: siblingModerationCase.id, copyrightClaimId: copyrightClaim.id };
}

function decisionInput(f: Awaited<ReturnType<typeof createFixture>>, gateType: "MODERATION" | "COPYRIGHT") {
  const moderation = gateType === "MODERATION";
  return {
    videoId: f.videoId, gateType, decision: "ALLOW" as const, sequence: 1,
    policyVersion: "playback-release-v1",
    reasonCode: moderation ? "CONTENT_REVIEWED" : "RIGHTS_CLEARED",
    decidedByUserId: f.reviewerId,
    reviewerCapability: moderation ? "video.moderation.release" : "video.copyright.clearance",
    authorityPolicyVersion: "reviewer-capabilities-v1",
    moderationCaseId: moderation ? f.moderationCaseId : null,
    copyrightClaimId: moderation ? null : f.copyrightClaimId,
  };
}

test("Phase 4.4 PostgreSQL persistence: independent release gates and hash-only share credentials", {
  skip: !runDatabaseTests,
}, async () => {
  // Immutable test history is retained only in the fresh, disposable PostgreSQL service used by CI.
  // Never set NEXAFILM_PLAYBACK_DB_TESTS against Production or a shared non-disposable database.
  const f = await createFixture();
  const moderationRoot = await prisma.videoPlaybackReleaseDecision.create({ data: decisionInput(f, "MODERATION") });
  const copyrightRoot = await prisma.videoPlaybackReleaseDecision.create({ data: decisionInput(f, "COPYRIGHT") });
  assert.equal(moderationRoot.sequence, 1);
  assert.equal(moderationRoot.gateType, "MODERATION");
  assert.equal(copyrightRoot.sequence, 1);
  assert.equal(copyrightRoot.gateType, "COPYRIGHT");

  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.create({
    data: { ...decisionInput(f, "MODERATION"), decision: "HOLD" },
  }));
  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.create({
    data: { ...decisionInput(f, "MODERATION"), moderationCaseId: f.siblingModerationCaseId },
  }));
  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.create({
    data: { ...decisionInput(f, "MODERATION"), reviewerCapability: "video.copyright.clearance" },
  }));
  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.create({
    data: { ...decisionInput(f, "MODERATION"), sequence: 3, supersedesDecisionId: moderationRoot.id },
  }));

  const moderationHold = await prisma.videoPlaybackReleaseDecision.create({
    data: {
      ...decisionInput(f, "MODERATION"), decision: "HOLD", reasonCode: "NEW_HOLD_EVIDENCE",
      sequence: 2, supersedesDecisionId: moderationRoot.id,
    },
  });
  const moderationHistory = await prisma.videoPlaybackReleaseDecision.findMany({
    where: { videoId: f.videoId, gateType: "MODERATION" }, orderBy: { sequence: "asc" },
    select: { decision: true, sequence: true, supersedesDecisionId: true },
  });
  assert.deepEqual(moderationHistory, [
    { decision: "ALLOW", sequence: 1, supersedesDecisionId: null },
    { decision: "HOLD", sequence: 2, supersedesDecisionId: moderationRoot.id },
  ]);
  assert.equal(moderationHold.supersedesDecisionId, moderationRoot.id);
  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.create({
    data: {
      ...decisionInput(f, "MODERATION"), decision: "REMOVE", reasonCode: "FORKED_DECISION",
      sequence: 2, supersedesDecisionId: moderationRoot.id,
    },
  }));
  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.update({
    where: { id: moderationRoot.id }, data: { reasonCode: "MUTATED_AFTER_DECISION" },
  }));
  await assert.rejects(() => prisma.videoPlaybackReleaseDecision.delete({ where: { id: copyrightRoot.id } }));

  const shareSecret = randomBytes(32).toString("hex");
  const shareHash = createHash("sha256").update(shareSecret, "utf8").digest("hex");
  const firstCredential = await prisma.videoShareCredential.create({
    data: { videoId: f.videoId, createdByUserId: f.ownerId, tokenHash: shareHash, expiresAt: new Date(Date.now() + 3600000) },
  });
  const storedCredential = await prisma.videoShareCredential.findUniqueOrThrow({
    where: { id: firstCredential.id }, select: { id: true, tokenHash: true },
  });
  assert.equal(storedCredential.tokenHash, shareHash);
  assert.equal(JSON.stringify(storedCredential).includes(shareSecret), false);

  const credentialColumns = await prisma.$queryRawUnsafe<Array<{ column_name: string }>>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'VideoShareCredential'",
  );
  assert.ok(credentialColumns.some((column) => column.column_name === "tokenHash"));
  assert.equal(credentialColumns.some((column) => /secret|plaintext/i.test(column.column_name)), false);

  await assert.rejects(() => prisma.videoShareCredential.create({
    data: { videoId: f.videoId, createdByUserId: f.ownerId, tokenHash: randomBytes(32).toString("hex") },
  }));
  await assert.rejects(() => prisma.videoShareCredential.create({
    data: { videoId: f.privateVideoId, createdByUserId: f.ownerId, tokenHash: createHash("sha256").update("private-video-secret").digest("hex") },
  }));
  await assert.rejects(() => prisma.videoShareCredential.create({
    data: { videoId: f.publicVideoId, createdByUserId: f.ownerId, tokenHash: createHash("sha256").update("public-video-secret").digest("hex") },
  }));
  await assert.rejects(() => prisma.videoShareCredential.create({
    data: { videoId: f.videoId, createdByUserId: f.reviewerId, tokenHash: createHash("sha256").update("non-owner-secret").digest("hex") },
  }));
  await assert.rejects(() => prisma.videoShareCredential.create({
    data: { videoId: f.videoId, createdByUserId: f.ownerId, tokenHash: "not-a-sha256-hash" },
  }));

  const revokedAt = new Date(Date.now() + 5000);
  await prisma.videoShareCredential.update({ where: { id: firstCredential.id }, data: { revokedAt } });
  const replacementSecret = randomBytes(32).toString("hex");
  const replacement = await prisma.videoShareCredential.create({
    data: {
      videoId: f.videoId, createdByUserId: f.ownerId,
      tokenHash: createHash("sha256").update(replacementSecret, "utf8").digest("hex"),
      supersedesCredentialId: firstCredential.id,
    },
  });
  assert.equal(replacement.supersedesCredentialId, firstCredential.id);
  assert.equal((await prisma.videoShareCredential.findUniqueOrThrow({
    where: { id: firstCredential.id }, select: { revokedAt: true },
  })).revokedAt?.getTime(), revokedAt.getTime());

  await assert.rejects(() => prisma.videoShareCredential.update({
    where: { id: replacement.id }, data: { tokenHash: shareHash },
  }));
  await assert.rejects(() => prisma.videoShareCredential.update({
    where: { id: firstCredential.id }, data: { revokedAt: null },
  }));
  await assert.rejects(() => prisma.videoShareCredential.delete({ where: { id: replacement.id } }));

  const secondVideoSecret = randomBytes(32).toString("hex");
  const secondVideoCredential = await prisma.videoShareCredential.create({
    data: { videoId: f.siblingVideoId, createdByUserId: f.ownerId, tokenHash: createHash("sha256").update(secondVideoSecret).digest("hex") },
  });
  await assert.rejects(() => prisma.videoShareCredential.create({
    data: {
      videoId: f.videoId, createdByUserId: f.ownerId,
      tokenHash: createHash("sha256").update("cross-video-rotation").digest("hex"),
      supersedesCredentialId: secondVideoCredential.id,
    },
  }));
});
