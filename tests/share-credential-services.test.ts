import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import { createShareCredentialServices } from "../lib/playback/share-credential-services";
import { hashShareSecret, isWellFormedShareSecret } from "../lib/security/share-secret";

const runDatabaseTests = process.env.NEXAFILM_SHARE_CREDENTIAL_DB_TESTS === "true";

async function createFixture(options: {
  visibility?: "PRIVATE" | "UNLISTED" | "PUBLIC";
  banned?: boolean;
  verified?: boolean;
  includeOtherVideo?: boolean;
} = {}) {
  const suffix = randomUUID().replace(/-/g, "");
  const ownerId = "share-owner-" + suffix;
  const otherUserId = "share-other-" + suffix;
  const channelId = "share-channel-" + suffix;
  const videoId = "share-video-" + suffix;
  const otherVideoId = "share-other-video-" + suffix;

  await prisma.user.createMany({
    data: [
      {
        id: ownerId,
        email: "share-owner-" + suffix + "@example.invalid",
        isEmailVerified: options.verified ?? true,
        isBanned: options.banned ?? false,
      },
      { id: otherUserId, email: "share-other-" + suffix + "@example.invalid", isEmailVerified: true },
    ],
  });
  await prisma.channel.create({
    data: {
      id: channelId,
      ownerUserId: ownerId,
      handle: "share-" + suffix.slice(0, 24),
      name: "Share credential test channel",
    },
  });
  await prisma.video.create({
    data: {
      id: videoId,
      channelId,
      title: "Unlisted share credential fixture",
      description: "Disposable PostgreSQL fixture",
      visibility: options.visibility ?? "UNLISTED",
    },
  });
  if (options.includeOtherVideo) {
    await prisma.video.create({
      data: {
        id: otherVideoId,
        channelId,
        title: "Second share credential fixture",
        description: "Disposable PostgreSQL fixture",
        visibility: "UNLISTED",
      },
    });
  }
  return { ownerId, otherUserId, channelId, videoId, otherVideoId };
}

function makeServices(now = new Date()) {
  return createShareCredentialServices({ database: prisma, now: () => now });
}

test("Phase 4.7 PostgreSQL share credentials: owner-only create, one-time reveal, rotation and revocation", {
  skip: !runDatabaseTests,
}, async (t) => {
  // Raw secrets are never persisted. Immutable credential/audit rows remain only in the fresh,
  // disposable PostgreSQL service created by GitHub Actions. Never use this test flag on shared DBs.
  await t.test("only the verified unbanned video owner can create a first UNLISTED credential; secret is revealed once", async () => {
    const f = await createFixture();
    const api = makeServices();
    const result = await api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId });
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(isWellFormedShareSecret(result.value.secret), true);
    const row = await prisma.videoShareCredential.findUniqueOrThrow({
      where: { id: result.value.credentialId },
      select: { id: true, videoId: true, createdByUserId: true, tokenHash: true, supersedesCredentialId: true, expiresAt: true, revokedAt: true },
    });
    assert.equal(row.videoId, f.videoId);
    assert.equal(row.createdByUserId, f.ownerId);
    assert.equal(row.tokenHash, hashShareSecret(result.value.secret));
    assert.equal(row.supersedesCredentialId, null);
    assert.equal(row.revokedAt, null);
    assert.equal(result.value.expiresAt, null);

    const audit = await prisma.adminAuditLog.findFirst({
      where: { resourceId: row.id, action: "VIDEO_SHARE_CREDENTIAL_CREATED" },
    });
    assert.ok(audit);
    assert.equal(audit?.actorUserId, f.ownerId);
    const persisted = JSON.stringify({ row, audit });
    assert.equal(persisted.includes(result.value.secret), false);
    assert.equal(JSON.stringify(audit).includes(row.tokenHash), false);

    assert.deepEqual(await api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId }), {
      ok: false,
      code: "CONFLICT",
    });
  });

  await t.test("non-owner, banned, unverified and non-UNLISTED actors/videos are denied without writes", async () => {
    const f = await createFixture();
    const privateVideo = await createFixture({ visibility: "PRIVATE" });
    const publicVideo = await createFixture({ visibility: "PUBLIC" });
    const banned = await createFixture({ banned: true });
    const unverified = await createFixture({ verified: false });
    const api = makeServices();

    assert.deepEqual(await api.createShareCredential({ actorUserId: f.otherUserId, videoId: f.videoId }), {
      ok: false, code: "FORBIDDEN",
    });
    assert.deepEqual(await api.createShareCredential({ actorUserId: privateVideo.ownerId, videoId: privateVideo.videoId }), {
      ok: false, code: "NOT_UNLISTED",
    });
    assert.deepEqual(await api.createShareCredential({ actorUserId: publicVideo.ownerId, videoId: publicVideo.videoId }), {
      ok: false, code: "NOT_UNLISTED",
    });
    assert.deepEqual(await api.createShareCredential({ actorUserId: banned.ownerId, videoId: banned.videoId }), {
      ok: false, code: "FORBIDDEN",
    });
    assert.deepEqual(await api.createShareCredential({ actorUserId: unverified.ownerId, videoId: unverified.videoId }), {
      ok: false, code: "FORBIDDEN",
    });
    assert.equal(await prisma.videoShareCredential.count({
      where: { videoId: { in: [f.videoId, privateVideo.videoId, publicVideo.videoId, banned.videoId, unverified.videoId] } },
    }), 0);
  });

  await t.test("expiry is validated and persisted; malformed IDs and past expiry never write", async () => {
    const f = await createFixture();
    const now = new Date();
    const api = makeServices(now);
    assert.deepEqual(await api.createShareCredential({
      actorUserId: f.ownerId,
      videoId: f.videoId,
      expiresAt: new Date(now.getTime() - 1000),
    }), { ok: false, code: "INVALID_INPUT" });
    assert.deepEqual(await api.createShareCredential({ actorUserId: "", videoId: f.videoId }), {
      ok: false, code: "INVALID_INPUT",
    });
    const expiry = new Date(now.getTime() + 60 * 60 * 1000);
    const result = await api.createShareCredential({
      actorUserId: f.ownerId,
      videoId: f.videoId,
      expiresAt: expiry,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const row = await prisma.videoShareCredential.findUniqueOrThrow({ where: { id: result.value.credentialId } });
    assert.equal(row.expiresAt?.getTime(), expiry.getTime());
  });

  await t.test("rotation revokes the previous hash and appends a new hash-only child; stale retries conflict", async () => {
    const f = await createFixture();
    const api = makeServices();
    const first = await api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId });
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const rotated = await api.rotateShareCredential({
      actorUserId: f.ownerId,
      videoId: f.videoId,
      expectedCredentialId: first.value.credentialId,
    });
    assert.equal(rotated.ok, true);
    if (!rotated.ok) return;

    assert.equal(isWellFormedShareSecret(rotated.value.secret), true);
    assert.notEqual(rotated.value.secret, first.value.secret);
    assert.equal(rotated.value.supersedesCredentialId, first.value.credentialId);

    const [oldRow, newRow] = await Promise.all([
      prisma.videoShareCredential.findUniqueOrThrow({ where: { id: first.value.credentialId } }),
      prisma.videoShareCredential.findUniqueOrThrow({ where: { id: rotated.value.credentialId } }),
    ]);
    assert.ok(oldRow.revokedAt);
    assert.equal(newRow.revokedAt, null);
    assert.equal(newRow.supersedesCredentialId, oldRow.id);
    assert.equal(oldRow.tokenHash, hashShareSecret(first.value.secret));
    assert.equal(newRow.tokenHash, hashShareSecret(rotated.value.secret));

    const audit = await prisma.adminAuditLog.findFirst({
      where: { resourceId: newRow.id, action: "VIDEO_SHARE_CREDENTIAL_ROTATED" },
    });
    assert.ok(audit);
    assert.equal(audit?.actorUserId, f.ownerId);
    const persisted = JSON.stringify({ oldRow, newRow, audit });
    const auditText = JSON.stringify(audit);
    assert.equal(persisted.includes(first.value.secret), false);
    assert.equal(persisted.includes(rotated.value.secret), false);
    assert.equal(auditText.includes(oldRow.tokenHash), false);
    assert.equal(auditText.includes(newRow.tokenHash), false);

    assert.deepEqual(await api.rotateShareCredential({
      actorUserId: f.ownerId,
      videoId: f.videoId,
      expectedCredentialId: first.value.credentialId,
    }), { ok: false, code: "CONFLICT" });
  });

  await t.test("rotate after a previously revoked tail creates a new child without reviving any old secret", async () => {
    const f = await createFixture();
    const api = makeServices();
    const first = await api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const revoked = await api.revokeShareCredential({
      actorUserId: f.ownerId,
      credentialId: first.value.credentialId,
    });
    assert.equal(revoked.ok, true);

    const next = await api.rotateShareCredential({
      actorUserId: f.ownerId,
      videoId: f.videoId,
      expectedCredentialId: first.value.credentialId,
    });
    assert.equal(next.ok, true);
    if (!next.ok) return;
    const row = await prisma.videoShareCredential.findUniqueOrThrow({ where: { id: next.value.credentialId } });
    assert.equal(row.supersedesCredentialId, first.value.credentialId);
    assert.equal(row.revokedAt, null);
    assert.equal(row.tokenHash, hashShareSecret(next.value.secret));
  });

  await t.test("only the owner can revoke the current credential once; revocation is audited and repeat calls conflict", async () => {
    const f = await createFixture();
    const api = makeServices();
    const created = await api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.deepEqual(await api.revokeShareCredential({
      actorUserId: f.otherUserId,
      credentialId: created.value.credentialId,
    }), { ok: false, code: "FORBIDDEN" });

    const revoked = await api.revokeShareCredential({
      actorUserId: f.ownerId,
      credentialId: created.value.credentialId,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) return;

    const row = await prisma.videoShareCredential.findUniqueOrThrow({
      where: { id: created.value.credentialId },
    });
    assert.equal(row.revokedAt?.getTime(), revoked.value.revokedAt.getTime());
    const audit = await prisma.adminAuditLog.findFirst({
      where: { resourceId: row.id, action: "VIDEO_SHARE_CREDENTIAL_REVOKED" },
    });
    assert.ok(audit);
    assert.equal(audit?.actorUserId, f.ownerId);

    assert.deepEqual(await api.revokeShareCredential({
      actorUserId: f.ownerId,
      credentialId: created.value.credentialId,
    }), { ok: false, code: "CONFLICT" });
  });

  await t.test("concurrent first-time creates converge to exactly one credential and one reveal", async () => {
    const f = await createFixture();
    const api = makeServices();
    const [first, second] = await Promise.all([
      api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId }),
      api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId }),
    ]);
    assert.equal([first, second].filter((result) => result.ok).length, 1);
    assert.equal([first, second].filter((result) => !result.ok && result.code === "CONFLICT").length, 1);
    assert.equal(await prisma.videoShareCredential.count({ where: { videoId: f.videoId } }), 1);
  });

  await t.test("concurrent rotations with the same expected head allow only one replacement", async () => {
    const f = await createFixture();
    const api = makeServices();
    const first = await api.createShareCredential({ actorUserId: f.ownerId, videoId: f.videoId });
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const input = {
      actorUserId: f.ownerId,
      videoId: f.videoId,
      expectedCredentialId: first.value.credentialId,
    };
    const [left, right] = await Promise.all([
      api.rotateShareCredential(input),
      api.rotateShareCredential(input),
    ]);
    assert.equal([left, right].filter((result) => result.ok).length, 1);
    assert.equal([left, right].filter((result) => !result.ok && result.code === "CONFLICT").length, 1);
    assert.equal(await prisma.videoShareCredential.count({ where: { videoId: f.videoId } }), 2);
    assert.equal(await prisma.videoShareCredential.count({ where: { videoId: f.videoId, revokedAt: null } }), 1);
  });
});
