import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import {
  createUploadIntentForUser,
  type CreateUploadIntentResult,
} from "../lib/uploads/create-upload-intent";
import { makeCreateUploadIntentHandler } from "../lib/uploads/create-upload-intent-handler";
import { UPLOAD_POLICY_V1 } from "../lib/uploads/upload-policy";
import { cancelUploadIntentForUser, getUploadIntentStatusForUser } from "../lib/uploads/upload-intent-lifecycle";
import { makeUploadIntentLifecycleHandlers } from "../lib/uploads/upload-intent-lifecycle-handler";
import type { UploadIntentLifecycleResult } from "../lib/uploads/upload-intent-lifecycle";
import type { CreateUploadIntentInput } from "../lib/validations/upload-intent";

const runDatabaseTests = process.env.NEXAFILM_UPLOAD_DB_TESTS === "true";
const dbBigInt = (value: number) => BigInt(value);

type Fixture = {
  ownerId: string;
  videoId: string;
  channelId: string;
  cleanup: () => Promise<void>;
};

async function createFixture(options: { verified?: boolean; banned?: boolean; channelStatus?: "ACTIVE" | "SUSPENDED" | "CLOSED" } = {}): Promise<Fixture> {
  const token = randomUUID().replace(/-/g, "");
  const ownerId = `upload-test-user-${token}`;
  const channelId = `upload-test-channel-${token}`;
  const videoId = `upload-test-video-${token}`;
  await prisma.user.create({
    data: {
      id: ownerId,
      email: `upload-test-${token}@example.invalid`,
      isEmailVerified: options.verified ?? true,
      isBanned: options.banned ?? false,
    },
  });
  await prisma.channel.create({
    data: {
      id: channelId,
      ownerUserId: ownerId,
      handle: `up-${token.slice(0, 18)}`,
      name: "Upload test channel",
      status: options.channelStatus ?? "ACTIVE",
    },
  });
  await prisma.video.create({
    data: {
      id: videoId,
      channelId,
      title: "Upload test draft",
      description: "Private draft used by the isolated upload-intent test suite.",
      status: "DRAFT",
      visibility: "PRIVATE",
    },
  });

  return {
    ownerId,
    channelId,
    videoId,
    cleanup: async () => {
      const createdIntents = await prisma.uploadIntent.findMany({ where: { ownerUserId: ownerId }, select: { id: true } });
      await prisma.outboxEvent.deleteMany({
        where: { aggregateType: "UploadIntent", aggregateId: { in: createdIntents.map((intent) => intent.id) } },
      });
      await prisma.uploadQuotaReservation.deleteMany({ where: { ownerUserId: ownerId } });
      await prisma.uploadIntent.deleteMany({ where: { ownerUserId: ownerId } });
      await prisma.uploadQuotaWindow.deleteMany({ where: { ownerUserId: ownerId } });
      await prisma.uploadAccountUsage.deleteMany({ where: { ownerUserId: ownerId } });
      await prisma.adminAuditLog.deleteMany({ where: { actorUserId: ownerId } });
      await prisma.video.deleteMany({ where: { channelId } });
      await prisma.channel.deleteMany({ where: { id: channelId } });
      await prisma.user.deleteMany({ where: { id: ownerId } });
    },
  };
}

function input(videoId: string, declaredBytes = 1024, displayFilename = "creator-video.mp4"): CreateUploadIntentInput {
  return {
    videoId,
    declaredBytes,
    declaredMimeType: "video/mp4",
    displayFilename,
  };
}

function idempotencyKey(suffix: string): string {
  return `upload-intent-test-key-${suffix}`;
}

function utcWindow(now = new Date()): { windowStart: Date; windowEnd: Date } {
  const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return { windowStart, windowEnd: new Date(windowStart.getTime() + 24 * 60 * 60 * 1000) };
}

test("UploadIntent service: PostgreSQL authorization, idempotency, quota and concurrency invariants", { skip: !runDatabaseTests }, async (t) => {
  await t.test("creates one intent, exact immutable parts, reservation, usage counter and audit row", async () => {
    const f = await createFixture();
    try {
      const declaredBytes = UPLOAD_POLICY_V1.partSizeBytes + 17;
      const result = await createUploadIntentForUser(f.ownerId, input(f.videoId, declaredBytes), idempotencyKey(randomUUID()), prisma);
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.equal(result.created, true);
      assert.equal(result.intent.expectedPartCount, 2);
      const parts = await prisma.uploadPartPlan.findMany({
        where: { uploadIntentId: result.intent.id },
        orderBy: { partNumber: "asc" },
        select: { partNumber: true, expectedBytes: true },
      });
      assert.deepEqual(parts, [
        { partNumber: 1, expectedBytes: dbBigInt(UPLOAD_POLICY_V1.partSizeBytes) },
        { partNumber: 2, expectedBytes: 17n },
      ]);
      assert.equal(parts.reduce((sum, part) => sum + Number(part.expectedBytes), 0), declaredBytes);

      const reservation = await prisma.uploadQuotaReservation.findUnique({ where: { uploadIntentId_ownerUserId: { uploadIntentId: result.intent.id, ownerUserId: f.ownerId } } });
      assert.equal(reservation?.state, "RESERVED");
      assert.equal(reservation?.reservedBytes, BigInt(declaredBytes));
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 1);
      assert.equal(usage?.activeTransferCount, 0);
      assert.equal(await prisma.adminAuditLog.count({ where: { actorUserId: f.ownerId, action: "UPLOAD_INTENT_CREATED", resourceId: result.intent.id } }), 1);
      const stored = await prisma.uploadIntent.findUnique({ where: { id: result.intent.id }, select: { storageObjectKey: true } });
      assert.ok((stored?.storageObjectKey ?? "").startsWith("quarantine/"));
      assert.ok(Math.abs((result.intent.expiresAt.getTime() - result.intent.createdAt.getTime()) - UPLOAD_POLICY_V1.intentLifetimeMs) < 1000);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("same key and fingerprint replay; changed fingerprint conflicts without another reservation", async () => {
    const f = await createFixture();
    try {
      const key = idempotencyKey(randomUUID());
      const original = input(f.videoId, 2048);
      const first = await createUploadIntentForUser(f.ownerId, original, key, prisma);
      const replay = await createUploadIntentForUser(f.ownerId, original, key, prisma);
      const changed = await createUploadIntentForUser(f.ownerId, input(f.videoId, 2049), key, prisma);
      assert.equal(first.ok && first.created, true);
      assert.equal(replay.ok && replay.created, false);
      if (first.ok && replay.ok) assert.equal(replay.intent.id, first.intent.id);
      assert.deepEqual(changed, { ok: false, reason: "idempotency_conflict" });
      assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: f.ownerId } }), 1);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: f.ownerId } }), 1);
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("same-key concurrent creates converge on one intent and reservation", async () => {
    const f = await createFixture();
    try {
      const key = idempotencyKey(randomUUID());
      const results = await Promise.all(Array.from({ length: 4 }, () =>
        createUploadIntentForUser(f.ownerId, input(f.videoId, 4096), key, prisma),
      ));
      assert.equal(results.every((result) => result.ok), true, JSON.stringify(results.map((result) => result.ok ? result.intent.id : result.reason)));
      const ids = new Set(results.flatMap((result) => result.ok ? [result.intent.id] : []));
      assert.equal(ids.size, 1);
      assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: f.ownerId } }), 1);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: f.ownerId } }), 1);
      assert.equal(await prisma.adminAuditLog.count({ where: { actorUserId: f.ownerId, action: "UPLOAD_INTENT_CREATED" } }), 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("different idempotency keys cannot reserve the same draft twice", async () => {
    const f = await createFixture();
    try {
      const first = await createUploadIntentForUser(
        f.ownerId,
        input(f.videoId, 4096),
        idempotencyKey(randomUUID()),
        prisma,
      );
      assert.equal(first.ok, true);
      const second = await createUploadIntentForUser(
        f.ownerId,
        input(f.videoId, 4096),
        idempotencyKey(randomUUID()),
        prisma,
      );
      assert.deepEqual(second, { ok: false, reason: "video_intent_exists" });
      assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: f.ownerId, videoId: f.videoId } }), 1);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: f.ownerId } }), 1);
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("concurrent different-key requests for one draft create exactly one active intent", async () => {
    const f = await createFixture();
    try {
      const results = await Promise.all(Array.from({ length: 5 }, () =>
        createUploadIntentForUser(
          f.ownerId,
          input(f.videoId, 8192),
          idempotencyKey(randomUUID()),
          prisma,
        ),
      ));
      assert.equal(results.filter((result) => result.ok).length, 1);
      assert.equal(
        results.filter((result) => !result.ok && result.reason === "video_intent_exists").length,
        4,
        JSON.stringify(results.map((result) => result.ok ? "created" : result.reason)),
      );
      assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: f.ownerId, videoId: f.videoId } }), 1);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: f.ownerId } }), 1);
      assert.equal(await prisma.adminAuditLog.count({ where: { actorUserId: f.ownerId, action: "UPLOAD_INTENT_CREATED" } }), 1);
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("cross-owner video/channel binding, unverified, banned and inactive channel are denied without writes", async () => {
    const owner = await createFixture();
    const other = await createFixture();
    const unverified = await createFixture({ verified: false });
    const banned = await createFixture({ banned: true });
    const suspended = await createFixture({ channelStatus: "SUSPENDED" });
    try {
      assert.deepEqual(await createUploadIntentForUser(other.ownerId, input(owner.videoId), idempotencyKey(randomUUID()), prisma), { ok: false, reason: "video_not_found" });
      assert.deepEqual(await createUploadIntentForUser(unverified.ownerId, input(unverified.videoId), idempotencyKey(randomUUID()), prisma), { ok: false, reason: "email_not_verified" });
      assert.deepEqual(await createUploadIntentForUser(banned.ownerId, input(banned.videoId), idempotencyKey(randomUUID()), prisma), { ok: false, reason: "account_banned" });
      assert.deepEqual(await createUploadIntentForUser(suspended.ownerId, input(suspended.videoId), idempotencyKey(randomUUID()), prisma), { ok: false, reason: "channel_inactive" });
      for (const f of [owner, other, unverified, banned, suspended]) {
        assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: f.ownerId } }), 0);
        assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: f.ownerId } }), 0);
      }
    } finally {
      await Promise.all([owner.cleanup(), other.cleanup(), unverified.cleanup(), banned.cleanup(), suspended.cleanup()]);
    }
  });

  await t.test("quota admission accepts an exact-boundary request and rejects one byte over without partial writes", async () => {
    const exact = await createFixture();
    const over = await createFixture();
    try {
      const { windowStart, windowEnd } = utcWindow();
      const dailyMax = BigInt(UPLOAD_POLICY_V1.dailyByteQuota);
      await prisma.uploadQuotaWindow.create({
        data: {
          ownerUserId: exact.ownerId,
          windowStart,
          windowEnd,
          maxBytes: dailyMax,
          reservedBytes: dailyMax - 2n,
          committedBytes: 0n,
        },
      });
      const accepted = await createUploadIntentForUser(exact.ownerId, input(exact.videoId, 2), idempotencyKey(randomUUID()), prisma);
      assert.equal(accepted.ok, true);
      const exactWindow = await prisma.uploadQuotaWindow.findUnique({ where: { ownerUserId_windowStart: { ownerUserId: exact.ownerId, windowStart } } });
      assert.equal(exactWindow?.reservedBytes, dailyMax);

      await prisma.uploadQuotaWindow.create({
        data: {
          ownerUserId: over.ownerId,
          windowStart,
          windowEnd,
          maxBytes: dailyMax,
          reservedBytes: dailyMax - 1n,
          committedBytes: 0n,
        },
      });
      const rejected = await createUploadIntentForUser(over.ownerId, input(over.videoId, 2), idempotencyKey(randomUUID()), prisma);
      assert.deepEqual(rejected, { ok: false, reason: "quota_exceeded" });
      assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: over.ownerId } }), 0);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: over.ownerId } }), 0);
      const unchanged = await prisma.uploadQuotaWindow.findUnique({ where: { ownerUserId_windowStart: { ownerUserId: over.ownerId, windowStart } } });
      assert.equal(unchanged?.reservedBytes, dailyMax - 1n);
      assert.equal(await prisma.uploadAccountUsage.count({ where: { ownerUserId: over.ownerId } }), 0);
    } finally {
      await Promise.all([exact.cleanup(), over.cleanup()]);
    }
  });

  await t.test("concurrent requests cannot exceed the three-intent account limit", async () => {
    const f = await createFixture();
    try {
      const videoIds = [f.videoId];
      for (let index = 1; index < 5; index += 1) {
        const suffix = randomUUID().replace(/-/g, "");
        const videoId = `upload-test-video-${suffix}`;
        await prisma.video.create({
          data: {
            id: videoId,
            channelId: f.channelId,
            title: `Upload concurrency draft ${index}`,
            description: "Distinct private draft for account-level quota concurrency testing.",
            status: "DRAFT",
            visibility: "PRIVATE",
          },
        });
        videoIds.push(videoId);
      }
      const results = await Promise.all(Array.from({ length: 5 }, (_, index) =>
        createUploadIntentForUser(f.ownerId, input(videoIds[index], 1024 + index), idempotencyKey(randomUUID()), prisma),
      ));
      assert.equal(results.filter((result) => result.ok).length, UPLOAD_POLICY_V1.maxActiveIntents);
      assert.equal(results.every((result) => result.ok || result.reason === "active_intents_limit" || result.reason === "capacity_race"), true);
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, UPLOAD_POLICY_V1.maxActiveIntents);
      assert.equal(await prisma.uploadIntent.count({ where: { ownerUserId: f.ownerId } }), UPLOAD_POLICY_V1.maxActiveIntents);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { ownerUserId: f.ownerId } }), UPLOAD_POLICY_V1.maxActiveIntents);
    } finally {
      await f.cleanup();
    }
  });
});

test("UploadIntent service uses bounded timings for regional database round trips", async () => {
  const previousSecret = process.env.RATE_LIMIT_SECRET;
  process.env.RATE_LIMIT_SECRET = "upload-intent-timeout-regression-test-secret";
  let transactionOptions: { isolationLevel?: string; maxWait?: number; timeout?: number } | undefined;
  const fakeDatabase = {
    $transaction: async (
      callback: (tx: { user: { findUnique: () => Promise<null> } }) => Promise<unknown>,
      options: unknown,
    ) => {
      transactionOptions = options as typeof transactionOptions;
      return callback({ user: { findUnique: async () => null } });
    },
  } as unknown as Parameters<typeof createUploadIntentForUser>[3];

  try {
    const result = await createUploadIntentForUser(
      "timeout-regression-owner",
      input("c123456789012345678901234"),
      idempotencyKey("timeout-regression"),
      fakeDatabase,
    );
    assert.deepEqual(result, { ok: false, reason: "account_not_found" });
    assert.equal(transactionOptions?.isolationLevel, "Serializable");
    assert.equal(transactionOptions?.maxWait, 5_000);
    assert.equal(transactionOptions?.timeout, 15_000);
  } finally {
    if (previousSecret === undefined) delete process.env.RATE_LIMIT_SECRET;
    else process.env.RATE_LIMIT_SECRET = previousSecret;
  }
});

test("Creator Studio upload handoff reads metadata only and never sends file bytes", () => {
  const panelSource = readFileSync("components/studio/studio-upload-intent-panel.tsx", "utf8");
  const studioPageSource = readFileSync("app/studio/page.tsx", "utf8");

  assert.match(panelSource, /displayFilename:\s*file\.name/);
  assert.match(panelSource, /declaredBytes:\s*file\.size/);
  assert.match(panelSource, /declaredMimeType:\s*file\.type/);
  assert.match(panelSource, /event\.currentTarget\.value\s*=\s*""/);
  assert.match(panelSource, /body:\s*JSON\.stringify\(/);
  assert.doesNotMatch(panelSource, /arrayBuffer\s*\(|FileReader|new FormData|file\.stream\s*\(/i);
  assert.doesNotMatch(panelSource, /body:\s*file\b|setSelectedFile\(file\)/);
  assert.match(studioPageSource, /uploadIntents:\s*\{/);
  for (const forbidden of ["storageObjectKey", "providerUploadId", "sourceSha256", "objectVersion"]) {
    assert.equal(studioPageSource.includes(forbidden), false, forbidden);
  }
});

test("UploadIntent API returns a safe projection and rejects spoofed fields", async () => {
  const key = idempotencyKey("api-safe-response");
  let called = 0;
  const fakeIntent = {
    id: "intent-test-1",
    videoId: "c123456789012345678901234",
    declaredBytes: 4096n,
    declaredMimeType: "video/mp4",
    displayFilename: "safe.mp4",
    policyVersion: UPLOAD_POLICY_V1.version,
    state: "RESERVED",
    expectedPartCount: 1,
    expiresAt: new Date("2026-12-01T00:00:00.000Z"),
    createdAt: new Date("2026-11-30T00:00:00.000Z"),
    requestFingerprint: "f".repeat(64),
  };
  const handler = makeCreateUploadIntentHandler({
    getSession: async () => ({ user: { id: "owner-1" } }),
    rateLimit: async () => ({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 60 }),
    createUploadIntent: async () => {
      called += 1;
      return { ok: true, created: true, intent: fakeIntent } as unknown as CreateUploadIntentResult;
    },
  });
  const request = (body: unknown) => new Request("https://nexafilm.example/api/studio/uploads", {
    method: "POST",
    headers: {
      origin: "https://nexafilm.example",
      "content-type": "application/json",
      "idempotency-key": key,
      "x-real-ip": "192.0.2.4",
    },
    body: JSON.stringify(body),
  });

  const response = await handler(request({
    videoId: fakeIntent.videoId,
    declaredBytes: 4096,
    declaredMimeType: "video/mp4",
    displayFilename: "safe.mp4",
  }));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  const body = await response.json() as { uploadIntent: Record<string, unknown> };
  assert.equal(body.uploadIntent.id, fakeIntent.id);
  assert.equal(body.uploadIntent.declaredBytes, "4096");
  for (const forbidden of ["storageObjectKey", "providerUploadId", "requestFingerprint", "idempotencyKeyHash", "uploadUrl", "capability"]) {
    assert.equal(forbidden in body.uploadIntent, false, forbidden);
  }

  const spoofed = await handler(request({
    videoId: fakeIntent.videoId,
    declaredBytes: 4096,
    declaredMimeType: "video/mp4",
    displayFilename: "safe.mp4",
    channelId: "other-channel",
  }));
  assert.equal(spoofed.status, 400);
  assert.equal(called, 1);
});

test("UploadIntent API rejects anonymous and cross-origin requests before service execution", async () => {
  let called = false;
  const handler = makeCreateUploadIntentHandler({
    getSession: async () => null,
    rateLimit: async () => ({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 60 }),
    createUploadIntent: async () => {
      called = true;
      throw new Error("service must not run");
    },
  });
  const makeRequest = (origin: string) => new Request("https://nexafilm.example/api/studio/uploads", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "idempotency-key": idempotencyKey("anonymous-test") },
    body: JSON.stringify({}),
  });
  assert.equal((await handler(makeRequest("https://nexafilm.example"))).status, 401);
  assert.equal((await handler(makeRequest("https://attacker.example"))).status, 403);
  assert.equal(called, false);
});

test("UploadIntent API maps an existing active draft reservation to a safe 409", async () => {
  const handler = makeCreateUploadIntentHandler({
    getSession: async () => ({ user: { id: "owner-1" } }),
    rateLimit: async () => ({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 60 }),
    createUploadIntent: async () => ({ ok: false, reason: "video_intent_exists" }),
  });
  const response = await handler(new Request("https://nexafilm.example/api/studio/uploads", {
    method: "POST",
    headers: {
      origin: "https://nexafilm.example",
      "content-type": "application/json",
      "idempotency-key": idempotencyKey("active-video-conflict"),
    },
    body: JSON.stringify({
      videoId: "c123456789012345678901234",
      declaredBytes: 4096,
      declaredMimeType: "video/mp4",
      displayFilename: "safe.mp4",
    }),
  }));
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  const body = await response.json() as { error: string };
  assert.match(body.error, /already has an active upload reservation/i);
});

test("UploadIntent lifecycle: PostgreSQL owner status, cancellation, expiry and exactly-once settlement", { skip: !runDatabaseTests }, async (t) => {
  await t.test("owner cancellation releases reservation, original quota window and active intent exactly once", async () => {
    const f = await createFixture();
    try {
      const created = await createUploadIntentForUser(f.ownerId, input(f.videoId, 7000), idempotencyKey(randomUUID()), prisma);
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const cancelled = await cancelUploadIntentForUser(f.ownerId, created.intent.id, prisma);
      assert.equal(cancelled.ok && cancelled.changed, true);
      if (!cancelled.ok) return;
      assert.equal(cancelled.intent.state, "CANCELLED");
      assert.ok(cancelled.intent.cancelledAt);
      const reservation = await prisma.uploadQuotaReservation.findUnique({
        where: { uploadIntentId_ownerUserId: { uploadIntentId: created.intent.id, ownerUserId: f.ownerId } },
      });
      assert.equal(reservation?.state, "RELEASED");
      assert.ok(reservation?.releasedAt);
      const window = await prisma.uploadQuotaWindow.findUnique({
        where: { ownerUserId_windowStart: { ownerUserId: f.ownerId, windowStart: utcWindow().windowStart } },
      });
      assert.equal(window?.reservedBytes, 0n);
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 0);
      assert.equal(usage?.activeTransferCount, 0);
      assert.equal(await prisma.adminAuditLog.count({
        where: { actorUserId: f.ownerId, action: "UPLOAD_INTENT_CANCELLED", resourceId: created.intent.id },
      }), 1);
      assert.equal(await prisma.outboxEvent.count({
        where: { aggregateType: "UploadIntent", aggregateId: created.intent.id, eventType: "UPLOAD_INTENT_CLEANUP_REQUESTED" },
      }), 1);

      const repeated = await cancelUploadIntentForUser(f.ownerId, created.intent.id, prisma);
      assert.equal(repeated.ok && repeated.changed, false);
      assert.equal(await prisma.uploadQuotaReservation.count({ where: { uploadIntentId: created.intent.id, state: "RELEASED" } }), 1);
      assert.equal(await prisma.adminAuditLog.count({ where: { resourceId: created.intent.id, action: "UPLOAD_INTENT_CANCELLED" } }), 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("status expires RESERVED, ISSUED and RECEIVED intents and releases the original reservation", async () => {
    for (const state of ["RESERVED", "ISSUED", "RECEIVED"] as const) {
      const f = await createFixture();
      try {
        const created = await createUploadIntentForUser(f.ownerId, input(f.videoId, 11000), idempotencyKey(randomUUID()), prisma);
        assert.equal(created.ok, true);
        if (!created.ok) continue;
        await prisma.uploadIntent.update({
          where: { id: created.intent.id },
          data: { state, expiresAt: new Date(Date.now() - 60_000) },
        });
        const quotaWindow = await prisma.uploadQuotaWindow.findUnique({
          where: { ownerUserId_windowStart: { ownerUserId: f.ownerId, windowStart: utcWindow().windowStart } },
        });
        assert.ok(quotaWindow);
        const previousWindowStart = new Date(utcWindow().windowStart.getTime() - 24 * 60 * 60 * 1000);
        await prisma.uploadQuotaWindow.update({
          where: { id: quotaWindow.id },
          data: { windowStart: previousWindowStart, windowEnd: utcWindow().windowStart },
        });
        const result = await getUploadIntentStatusForUser(f.ownerId, created.intent.id, prisma);
        assert.equal(result.ok && result.changed, true);
        if (!result.ok) continue;
        assert.equal(result.intent.state, "EXPIRED");
        const reservation = await prisma.uploadQuotaReservation.findUnique({
          where: { uploadIntentId_ownerUserId: { uploadIntentId: created.intent.id, ownerUserId: f.ownerId } },
        });
        assert.equal(reservation?.state, "RELEASED");
        const window = await prisma.uploadQuotaWindow.findUnique({ where: { id: reservation!.quotaWindowId } });
        assert.equal(window?.reservedBytes, 0n);
        assert.equal(window?.windowStart.getTime(), previousWindowStart.getTime());
        const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
        assert.equal(usage?.activeIntentCount, 0);
        assert.equal(await prisma.adminAuditLog.count({
          where: { actorUserId: f.ownerId, action: "UPLOAD_INTENT_EXPIRED", resourceId: created.intent.id },
        }), 1);
        assert.equal(await prisma.outboxEvent.count({
          where: { aggregateId: created.intent.id, eventType: "UPLOAD_INTENT_CLEANUP_REQUESTED" },
        }), 1);
      } finally {
        await f.cleanup();
      }
    }
  });

  await t.test("cross-owner status and cancellation return not-found without touching owner ledger", async () => {
    const owner = await createFixture();
    const other = await createFixture();
    try {
      const created = await createUploadIntentForUser(owner.ownerId, input(owner.videoId, 12000), idempotencyKey(randomUUID()), prisma);
      assert.equal(created.ok, true);
      if (!created.ok) return;
      assert.deepEqual(await getUploadIntentStatusForUser(other.ownerId, created.intent.id, prisma), { ok: false, reason: "intent_not_found" });
      assert.deepEqual(await cancelUploadIntentForUser(other.ownerId, created.intent.id, prisma), { ok: false, reason: "intent_not_found" });
      const reservation = await prisma.uploadQuotaReservation.findUnique({
        where: { uploadIntentId_ownerUserId: { uploadIntentId: created.intent.id, ownerUserId: owner.ownerId } },
      });
      assert.equal(reservation?.state, "RESERVED");
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: owner.ownerId } });
      assert.equal(usage?.activeIntentCount, 1);
      assert.equal(await prisma.outboxEvent.count({ where: { aggregateId: created.intent.id } }), 0);
    } finally {
      await Promise.all([owner.cleanup(), other.cleanup()]);
    }
  });

  await t.test("unexpired RECEIVED intent cannot be cancelled by the normal owner endpoint", async () => {
    const f = await createFixture();
    try {
      const created = await createUploadIntentForUser(f.ownerId, input(f.videoId, 13000), idempotencyKey(randomUUID()), prisma);
      assert.equal(created.ok, true);
      if (!created.ok) return;
      await prisma.uploadIntent.update({ where: { id: created.intent.id }, data: { state: "RECEIVED" } });
      assert.deepEqual(await cancelUploadIntentForUser(f.ownerId, created.intent.id, prisma), { ok: false, reason: "not_cancellable" });
      const reservation = await prisma.uploadQuotaReservation.findUnique({
        where: { uploadIntentId_ownerUserId: { uploadIntentId: created.intent.id, ownerUserId: f.ownerId } },
      });
      assert.equal(reservation?.state, "RESERVED");
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 1);
      assert.equal(await prisma.outboxEvent.count({ where: { aggregateId: created.intent.id } }), 0);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("concurrent status-expiry and DELETE settlement produce one terminal release", async () => {
    const f = await createFixture();
    try {
      const created = await createUploadIntentForUser(f.ownerId, input(f.videoId, 14000), idempotencyKey(randomUUID()), prisma);
      assert.equal(created.ok, true);
      if (!created.ok) return;
      await prisma.uploadIntent.update({
        where: { id: created.intent.id },
        data: { state: "ISSUED", expiresAt: new Date(Date.now() - 60_000) },
      });
      const [status, cancel] = await Promise.all([
        getUploadIntentStatusForUser(f.ownerId, created.intent.id, prisma),
        cancelUploadIntentForUser(f.ownerId, created.intent.id, prisma),
      ]);
      assert.equal(status.ok, true);
      assert.equal(cancel.ok, true);
      const current = await prisma.uploadIntent.findUnique({ where: { id: created.intent.id }, select: { state: true } });
      assert.equal(current?.state, "EXPIRED");
      const reservation = await prisma.uploadQuotaReservation.findUnique({
        where: { uploadIntentId_ownerUserId: { uploadIntentId: created.intent.id, ownerUserId: f.ownerId } },
      });
      assert.equal(reservation?.state, "RELEASED");
      const window = await prisma.uploadQuotaWindow.findUnique({
        where: { ownerUserId_windowStart: { ownerUserId: f.ownerId, windowStart: utcWindow().windowStart } },
      });
      assert.equal(window?.reservedBytes, 0n);
      const usage = await prisma.uploadAccountUsage.findUnique({ where: { ownerUserId: f.ownerId } });
      assert.equal(usage?.activeIntentCount, 0);
      assert.equal(await prisma.adminAuditLog.count({ where: { resourceId: created.intent.id, action: "UPLOAD_INTENT_EXPIRED" } }), 1);
      assert.equal(await prisma.adminAuditLog.count({ where: { resourceId: created.intent.id, action: "UPLOAD_INTENT_CANCELLED" } }), 0);
      assert.equal(await prisma.outboxEvent.count({ where: { aggregateId: created.intent.id, eventType: "UPLOAD_INTENT_CLEANUP_REQUESTED" } }), 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("banned and unverified actors cannot inspect or cancel another owner's intent", async () => {
    const owner = await createFixture();
    const banned = await createFixture({ banned: true });
    const unverified = await createFixture({ verified: false });
    try {
      const created = await createUploadIntentForUser(owner.ownerId, input(owner.videoId, 15000), idempotencyKey(randomUUID()), prisma);
      assert.equal(created.ok, true);
      if (!created.ok) return;
      assert.deepEqual(await getUploadIntentStatusForUser(banned.ownerId, created.intent.id, prisma), { ok: false, reason: "account_banned" });
      assert.deepEqual(await cancelUploadIntentForUser(unverified.ownerId, created.intent.id, prisma), { ok: false, reason: "email_not_verified" });
    } finally {
      await Promise.all([owner.cleanup(), banned.cleanup(), unverified.cleanup()]);
    }
  });
});

test("UploadIntent lifecycle API returns a safe status projection and supports idempotent DELETE responses", async () => {
  const id = "c123456789012345678901234";
  const fakeIntent = {
    id,
    channelId: "channel-internal",
    videoId: "c223456789012345678901234",
    declaredBytes: 4096n,
    declaredMimeType: "video/mp4",
    displayFilename: "safe.mp4",
    policyVersion: UPLOAD_POLICY_V1.version,
    state: "CANCELLED",
    expectedPartCount: 1,
    expiresAt: new Date("2026-12-01T00:00:00.000Z"),
    createdAt: new Date("2026-11-30T00:00:00.000Z"),
    updatedAt: new Date("2026-11-30T01:00:00.000Z"),
    cancelledAt: new Date("2026-11-30T01:00:00.000Z"),
  };
  let cancelCalls = 0;
  const handler = makeUploadIntentLifecycleHandlers({
    getSession: async () => ({ user: { id: "owner-1" } }),
    rateLimit: async () => ({ allowed: true, limit: 100, remaining: 99, retryAfterSeconds: 60 }),
    getStatus: async () => ({ ok: true, changed: false, intent: fakeIntent } as UploadIntentLifecycleResult),
    cancel: async () => {
      cancelCalls += 1;
      return { ok: true, changed: cancelCalls === 1, intent: fakeIntent } as UploadIntentLifecycleResult;
    },
  });
  const context = { params: Promise.resolve({ id }) };
  const getResponse = await handler.GET(new Request(`https://nexafilm.example/api/studio/uploads/${id}`), context);
  assert.equal(getResponse.status, 200);
  assert.equal(getResponse.headers.get("cache-control"), "private, no-store, max-age=0");
  const getBody = await getResponse.json() as { uploadIntent: Record<string, unknown> };
  assert.equal(getBody.uploadIntent.state, "CANCELLED");
  for (const forbidden of ["channelId", "storageObjectKey", "providerUploadId", "sourceSha256", "objectVersion", "capabilityExpiresAt"]) {
    assert.equal(forbidden in getBody.uploadIntent, false, forbidden);
  }
  const deleteRequest = () => new Request(`https://nexafilm.example/api/studio/uploads/${id}`, {
    method: "DELETE",
    headers: { origin: "https://nexafilm.example", "x-real-ip": "192.0.2.9" },
  });
  const first = await handler.DELETE(deleteRequest(), context);
  const repeated = await handler.DELETE(deleteRequest(), context);
  assert.equal(first.status, 200);
  assert.equal(repeated.status, 200);
  assert.equal(cancelCalls, 2);
});

test("UploadIntent lifecycle API requires authentication and same-origin DELETE", async () => {
  const id = "c123456789012345678901234";
  let serviceCalls = 0;
  const handler = makeUploadIntentLifecycleHandlers({
    getSession: async () => null,
    rateLimit: async () => ({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 60 }),
    getStatus: async () => { serviceCalls += 1; throw new Error("must not run"); },
    cancel: async () => { serviceCalls += 1; throw new Error("must not run"); },
  });
  const context = { params: Promise.resolve({ id }) };
  const getResponse = await handler.GET(new Request(`https://nexafilm.example/api/studio/uploads/${id}`), context);
  assert.equal(getResponse.status, 401);
  const foreignDelete = new Request(`https://nexafilm.example/api/studio/uploads/${id}`, {
    method: "DELETE",
    headers: { origin: "https://attacker.example" },
  });
  assert.equal((await handler.DELETE(foreignDelete, context)).status, 403);
  assert.equal(serviceCalls, 0);
});

