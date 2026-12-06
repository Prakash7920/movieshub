import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import { createPlaybackWriteServices } from "../lib/playback/playback-write-services";

const runDatabaseTests = process.env.NEXAFILM_PLAYBACK_WRITE_DB_TESTS === "true";
const AUTHORITY_POLICY = "reviewer-assignment-v1";

async function createFixture() {
  const suffix = randomUUID().replace(/-/g, "");
  const ownerId = "write-owner-" + suffix;
  const reviewerId = "write-reviewer-" + suffix;
  const adminId = "write-admin-" + suffix;
  const regularUserId = "write-user-" + suffix;
  const channelId = "write-channel-" + suffix;
  const videoId = "write-video-" + suffix;
  const now = new Date(Date.now() - 10_000);

  await prisma.user.createMany({
    data: [
      { id: ownerId, email: "write-owner-" + suffix + "@example.invalid", isEmailVerified: true },
      { id: reviewerId, email: "write-reviewer-" + suffix + "@example.invalid", isEmailVerified: true },
      { id: adminId, email: "write-admin-" + suffix + "@example.invalid", role: "ADMIN", isEmailVerified: true },
      { id: regularUserId, email: "write-user-" + suffix + "@example.invalid", isEmailVerified: true },
    ],
  });

  await prisma.channel.create({
    data: {
      id: channelId,
      ownerUserId: ownerId,
      handle: "write-" + suffix.slice(0, 24),
      name: "Playback write-service test channel",
    },
  });

  await prisma.video.create({
    data: {
      id: videoId,
      channelId,
      title: "Playback write-service fixture",
      description: "Disposable PostgreSQL fixture for privileged playback write services",
    },
  });

  const [moderationCase, copyrightClaim] = await Promise.all([
    prisma.moderationCase.create({
      data: {
        videoId,
        status: "ACTIONED",
        assignedToUserId: reviewerId,
        decidedByUserId: reviewerId,
        decisionReason: "Fixture moderation case is closed",
        resolvedAt: now,
      },
    }),
    prisma.copyrightClaim.create({
      data: {
        videoId,
        claimantName: "Independent test claimant",
        claimantEmail: "write-claimant-" + suffix + "@example.invalid",
        status: "RESOLVED",
        reviewedByUserId: reviewerId,
        responseReason: "Fixture rights review is resolved",
        resolvedAt: now,
      },
    }),
  ]);

  return { ownerId, reviewerId, adminId, regularUserId, channelId, videoId, moderationCaseId: moderationCase.id, copyrightClaimId: copyrightClaim.id };
}

function services() {
  return createPlaybackWriteServices({ database: prisma, now: () => new Date() });
}

function grantInput(f: Awaited<ReturnType<typeof createFixture>>, gateType: "MODERATION" | "COPYRIGHT") {
  return {
    actorUserId: f.adminId,
    reviewerUserId: f.reviewerId,
    authorityPolicyVersion: AUTHORITY_POLICY,
    ...(gateType === "MODERATION"
      ? { moderationCaseId: f.moderationCaseId }
      : { copyrightClaimId: f.copyrightClaimId }),
  };
}

function decisionInput(
  f: Awaited<ReturnType<typeof createFixture>>,
  gateType: "MODERATION" | "COPYRIGHT",
  decision: "ALLOW" | "HOLD" | "REMOVE" = "ALLOW",
) {
  return {
    actorUserId: f.reviewerId,
    videoId: f.videoId,
    gateType,
    decision,
    policyVersion: gateType === "MODERATION" ? "playback-moderation-v1" : "playback-copyright-v1",
    reasonCode: gateType === "MODERATION" ? "CONTENT_REVIEWED" : "RIGHTS_CLEARED",
    authorityPolicyVersion: AUTHORITY_POLICY,
    ...(gateType === "MODERATION"
      ? { moderationCaseId: f.moderationCaseId }
      : { copyrightClaimId: f.copyrightClaimId }),
  } as const;
}

test("Phase 4.6 PostgreSQL write services: scoped reviewer authority, audited revocation and append-only release decisions", {
  skip: !runDatabaseTests,
}, async (t) => {
  // Immutable assignment/decision/audit rows are retained only in the fresh disposable
  // PostgreSQL service created by GitHub Actions. Never run this flag against shared/Production DB.
  await t.test("only an active verified administrator can grant a case-scoped reviewer assignment; audit is atomic", async () => {
    const f = await createFixture();
    const api = services();
    const denied = await api.grantPlaybackReviewerCapability({
      ...grantInput(f, "MODERATION"),
      actorUserId: f.regularUserId,
    });
    assert.deepEqual(denied, { ok: false, code: "FORBIDDEN" });

    const result = await api.grantPlaybackReviewerCapability(grantInput(f, "MODERATION"));
    assert.equal(result.ok, true);
    if (!result.ok) return;

    const assignment = await prisma.playbackReviewerCapabilityAssignment.findUniqueOrThrow({
      where: { id: result.value.assignmentId },
    });
    assert.equal(assignment.userId, f.reviewerId);
    assert.equal(assignment.grantedByUserId, f.adminId);
    assert.equal(assignment.capability, "MODERATION_RELEASE");
    assert.equal(assignment.moderationCaseId, f.moderationCaseId);
    assert.equal(assignment.copyrightClaimId, null);

    const audit = await prisma.adminAuditLog.findFirst({
      where: { resourceId: assignment.id, action: "PLAYBACK_REVIEWER_CAPABILITY_GRANTED" },
    });
    assert.ok(audit);
    assert.equal(audit?.actorUserId, f.adminId);

    const duplicate = await api.grantPlaybackReviewerCapability(grantInput(f, "MODERATION"));
    assert.deepEqual(duplicate, { ok: false, code: "CONFLICT" });
  });

  await t.test("reviewer assignment can be revoked once by an active verified administrator and is audited", async () => {
    const f = await createFixture();
    const api = services();
    const granted = await api.grantPlaybackReviewerCapability(grantInput(f, "COPYRIGHT"));
    assert.equal(granted.ok, true);
    if (!granted.ok) return;

    const revoked = await api.revokePlaybackReviewerCapability({
      actorUserId: f.adminId,
      assignmentId: granted.value.assignmentId,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) return;

    const row = await prisma.playbackReviewerCapabilityAssignment.findUniqueOrThrow({
      where: { id: granted.value.assignmentId },
    });
    assert.equal(row.revokedAt?.getTime(), revoked.value.revokedAt.getTime());

    const audit = await prisma.adminAuditLog.findFirst({
      where: { resourceId: row.id, action: "PLAYBACK_REVIEWER_CAPABILITY_REVOKED" },
    });
    assert.ok(audit);

    assert.deepEqual(await api.revokePlaybackReviewerCapability({
      actorUserId: f.adminId,
      assignmentId: granted.value.assignmentId,
    }), { ok: false, code: "CONFLICT" });
    assert.deepEqual(await api.revokePlaybackReviewerCapability({
      actorUserId: f.regularUserId,
      assignmentId: granted.value.assignmentId,
    }), { ok: false, code: "FORBIDDEN" });
  });

  await t.test("moderation and copyright decisions require current scoped assignments and are appended as separate chains", async () => {
    const f = await createFixture();
    const api = services();
    const moderationGrant = await api.grantPlaybackReviewerCapability(grantInput(f, "MODERATION"));
    const copyrightGrant = await api.grantPlaybackReviewerCapability(grantInput(f, "COPYRIGHT"));
    assert.equal(moderationGrant.ok, true);
    assert.equal(copyrightGrant.ok, true);
    if (!moderationGrant.ok || !copyrightGrant.ok) return;

    const moderation = await api.appendPlaybackReleaseDecision(decisionInput(f, "MODERATION"));
    const copyright = await api.appendPlaybackReleaseDecision(decisionInput(f, "COPYRIGHT"));
    assert.equal(moderation.ok, true);
    assert.equal(copyright.ok, true);
    if (!moderation.ok || !copyright.ok) return;

    assert.equal(moderation.value.sequence, 1);
    assert.equal(moderation.value.supersedesDecisionId, null);
    assert.equal(copyright.value.sequence, 1);
    assert.equal(copyright.value.supersedesDecisionId, null);

    const nextModeration = await api.appendPlaybackReleaseDecision(decisionInput(f, "MODERATION", "HOLD"));
    assert.equal(nextModeration.ok, true);
    if (!nextModeration.ok) return;
    assert.equal(nextModeration.value.sequence, 2);
    assert.equal(nextModeration.value.supersedesDecisionId, moderation.value.decisionId);

    const history = await prisma.videoPlaybackReleaseDecision.findMany({
      where: { videoId: f.videoId, gateType: "MODERATION" },
      orderBy: { sequence: "asc" },
      select: { decision: true, sequence: true, supersedesDecisionId: true },
    });
    assert.deepEqual(history, [
      { decision: "ALLOW", sequence: 1, supersedesDecisionId: null },
      { decision: "HOLD", sequence: 2, supersedesDecisionId: moderation.value.decisionId },
    ]);

    const decisionAudit = await prisma.adminAuditLog.findFirst({
      where: {
        resourceId: moderation.value.decisionId,
        action: "PLAYBACK_RELEASE_DECISION_RECORDED",
      },
    });
    assert.ok(decisionAudit);
    assert.equal(decisionAudit?.actorUserId, f.reviewerId);

    await assert.rejects(() => prisma.videoPlaybackReleaseDecision.update({
      where: { id: moderation.value.decisionId },
      data: { reasonCode: "MUTATED_AFTER_WRITE" },
    }));
    await assert.rejects(() => prisma.videoPlaybackReleaseDecision.delete({
      where: { id: copyright.value.decisionId },
    }));
  });

  await t.test("revoked authority, non-reviewer identity, owner self-review and invalid source cannot create a release", async () => {
    const f = await createFixture();
    const api = services();
    const granted = await api.grantPlaybackReviewerCapability(grantInput(f, "MODERATION"));
    assert.equal(granted.ok, true);
    if (!granted.ok) return;

    assert.deepEqual(await api.appendPlaybackReleaseDecision({
      ...decisionInput(f, "MODERATION"),
      actorUserId: f.regularUserId,
    }), { ok: false, code: "INVALID_SOURCE" });

    assert.deepEqual(await api.appendPlaybackReleaseDecision({
      ...decisionInput(f, "MODERATION"),
      actorUserId: f.ownerId,
    }), { ok: false, code: "FORBIDDEN" });

    const revoked = await api.revokePlaybackReviewerCapability({
      actorUserId: f.adminId,
      assignmentId: granted.value.assignmentId,
    });
    assert.equal(revoked.ok, true);

    assert.deepEqual(await api.appendPlaybackReleaseDecision(decisionInput(f, "MODERATION")), {
      ok: false,
      code: "REVIEWER_AUTHORITY_REQUIRED",
    });
  });

  await t.test("per-video/per-gate transaction locks serialize concurrent writes into a single unbroken sequence", async () => {
    const f = await createFixture();
    const api = services();
    const granted = await api.grantPlaybackReviewerCapability(grantInput(f, "MODERATION"));
    assert.equal(granted.ok, true);
    if (!granted.ok) return;

    const [first, second] = await Promise.all([
      api.appendPlaybackReleaseDecision(decisionInput(f, "MODERATION", "ALLOW")),
      api.appendPlaybackReleaseDecision(decisionInput(f, "MODERATION", "HOLD")),
    ]);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;

    assert.deepEqual([first.value.sequence, second.value.sequence].sort(), [1, 2]);
    const rows = await prisma.videoPlaybackReleaseDecision.findMany({
      where: { videoId: f.videoId, gateType: "MODERATION" },
      orderBy: { sequence: "asc" },
      select: { sequence: true, supersedesDecisionId: true, id: true },
    });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].sequence, 1);
    assert.equal(rows[0].supersedesDecisionId, null);
    assert.equal(rows[1].sequence, 2);
    assert.equal(rows[1].supersedesDecisionId, rows[0].id);
  });

  await t.test("expired assignment grant requests and malformed release evidence are rejected before writes", async () => {
    const f = await createFixture();
    const api = services();
    const expired = await api.grantPlaybackReviewerCapability({
      ...grantInput(f, "MODERATION"),
      expiresAt: new Date(Date.now() - 1000),
    });
    assert.deepEqual(expired, { ok: false, code: "INVALID_INPUT" });

    assert.deepEqual(await api.appendPlaybackReleaseDecision({
      ...decisionInput(f, "MODERATION"),
      evidenceSha256: "not-a-hash",
    }), { ok: false, code: "INVALID_INPUT" });
  });
});
