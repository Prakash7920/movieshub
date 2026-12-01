import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import {
  createDraftVideoForUser,
  type CreateDraftVideoResult,
} from "../lib/videos/create-draft-video";
import { makeCreateDraftVideoHandler } from "../lib/videos/create-draft-video-handler";
import { createDraftVideoSchema } from "../lib/validations/draft-video";

const runDatabaseTests = process.env.NEXAFILM_UPLOAD_DB_TESTS === "true";

type Fixture = {
  ownerId: string;
  channelId: string | null;
  cleanup: () => Promise<void>;
};

async function createFixture(options: {
  verified?: boolean;
  banned?: boolean;
  channelStatus?: "ACTIVE" | "SUSPENDED" | "CLOSED";
  withoutChannel?: boolean;
} = {}): Promise<Fixture> {
  const token = randomUUID().replace(/-/g, "");
  const ownerId = `draft-video-user-${token}`;
  const channelId = options.withoutChannel ? null : `draft-video-channel-${token}`;
  await prisma.user.create({
    data: {
      id: ownerId,
      email: `draft-video-${token}@example.invalid`,
      isEmailVerified: options.verified ?? true,
      isBanned: options.banned ?? false,
    },
  });
  if (channelId) {
    await prisma.channel.create({
      data: {
        id: channelId,
        ownerUserId: ownerId,
        handle: `dv-${token.slice(0, 20)}`,
        name: "Draft video test channel",
        status: options.channelStatus ?? "ACTIVE",
      },
    });
  }

  return {
    ownerId,
    channelId,
    cleanup: async () => {
      if (channelId) {
        await prisma.video.deleteMany({ where: { channelId } });
      }
      await prisma.adminAuditLog.deleteMany({ where: { actorUserId: ownerId } });
      if (channelId) await prisma.channel.deleteMany({ where: { id: channelId } });
      await prisma.user.deleteMany({ where: { id: ownerId } });
    },
  };
}

function draftInput(overrides: Record<string, unknown> = {}) {
  return createDraftVideoSchema.parse({
    title: "A new creator story",
    description: "A private draft prepared for a future upload.",
    format: "STANDARD",
    originalLanguage: "ta",
    category: "Education",
    tags: ["Tamil", "Creator"],
    ...overrides,
  });
}

test("draft video schema normalizes bounded metadata and rejects client-controlled state", () => {
  const parsed = createDraftVideoSchema.parse({
    title: "  My first video  ",
    format: "SHORT",
    originalLanguage: "TA",
    tags: ["Tamil", " Tamil ", "Creator"],
  });
  assert.deepEqual(parsed, {
    title: "My first video",
    description: "",
    format: "SHORT",
    originalLanguage: "ta",
    category: null,
    tags: ["Tamil", "Creator"],
  });

  for (const payload of [
    { title: "x" },
    { title: "Valid title", visibility: "PUBLIC" },
    { title: "Valid title", status: "READY" },
    { title: "Valid title", channelId: "attacker-channel" },
    { title: "Valid title", ownerUserId: "attacker" },
    { title: "Valid title", publishedAt: "2026-12-01T00:00:00.000Z" },
    { title: "Valid title", tags: Array.from({ length: 11 }, (_, index) => `tag-${index}`) },
  ]) {
    assert.equal(createDraftVideoSchema.safeParse(payload).success, false);
  }
  assert.equal(createDraftVideoSchema.safeParse({ title: "Valid title", description: "x".repeat(5001) }).success, false);
});

test("draft video creation API returns a private safe projection and uses the authenticated owner", async () => {
  const now = new Date("2026-12-01T12:00:00.000Z");
  const fakeVideo = {
    id: "c123456789012345678901234",
    title: "A new creator story",
    description: "A private draft prepared for a future upload.",
    visibility: "PRIVATE",
    status: "DRAFT",
    format: "SHORT",
    originalLanguage: "ta",
    category: "Education",
    tags: ["Tamil", "Creator"],
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const calls: Array<{ ownerUserId: string; title: string }> = [];
  const handler = makeCreateDraftVideoHandler({
    getSession: async () => ({ user: { id: "session-owner" } }),
    rateLimit: async () => ({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 60 }),
    createDraftVideo: async (ownerUserId, input) => {
      calls.push({ ownerUserId, title: input.title });
      return { ok: true, video: fakeVideo } as unknown as CreateDraftVideoResult;
    },
  });

  const response = await handler(new Request("https://nexafilm.example/api/studio/videos", {
    method: "POST",
    headers: {
      origin: "https://nexafilm.example",
      "content-type": "application/json",
      "x-real-ip": "192.0.2.10",
    },
    body: JSON.stringify({
      title: "A new creator story",
      description: "A private draft prepared for a future upload.",
      format: "SHORT",
      originalLanguage: "ta",
      category: "Education",
      tags: ["Tamil", "Creator"],
    }),
  }));

  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.deepEqual(calls, [{ ownerUserId: "session-owner", title: "A new creator story" }]);
  const body = await response.json() as { video: Record<string, unknown> };
  assert.equal(body.video.visibility, "PRIVATE");
  assert.equal(body.video.status, "DRAFT");
  for (const forbidden of ["channelId", "ownerUserId", "publishedAt", "storageObjectKey", "providerAssetRef"]) {
    assert.equal(forbidden in body.video, false, forbidden);
  }
});

test("draft video API requires authentication, same origin and strict payloads", async () => {
  let serviceCalls = 0;
  const makeHandler = (getSession: () => Promise<{ user?: { id?: string } } | null>) =>
    makeCreateDraftVideoHandler({
      getSession,
      rateLimit: async () => ({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 60 }),
      createDraftVideo: async () => {
        serviceCalls += 1;
        throw new Error("Service must not run");
      },
    });

  const validRequest = (headers: Record<string, string>, body: unknown) => new Request(
    "https://nexafilm.example/api/studio/videos",
    { method: "POST", headers, body: JSON.stringify(body) },
  );
  const baseHeaders = { origin: "https://nexafilm.example", "content-type": "application/json" };
  const body = { title: "A valid draft title" };

  assert.equal((await makeHandler(async () => null)(validRequest(baseHeaders, body))).status, 401);
  assert.equal((await makeHandler(async () => ({ user: { id: "owner" } }))(
    validRequest({ ...baseHeaders, origin: "https://attacker.example" }, body),
  )).status, 403);
  assert.equal((await makeHandler(async () => ({ user: { id: "owner" } }))(
    validRequest(baseHeaders, { ...body, visibility: "PUBLIC" }),
  )).status, 400);
  assert.equal(serviceCalls, 0);
});

test("draft video API enforces user rate limit before creating a record", async () => {
  let serviceCalls = 0;
  const handler = makeCreateDraftVideoHandler({
    getSession: async () => ({ user: { id: "owner" } }),
    rateLimit: async () => ({ allowed: false, limit: 10, remaining: 0, retryAfterSeconds: 120 }),
    createDraftVideo: async () => {
      serviceCalls += 1;
      throw new Error("Service must not run");
    },
  });
  const response = await handler(new Request("https://nexafilm.example/api/studio/videos", {
    method: "POST",
    headers: { origin: "https://nexafilm.example", "content-type": "application/json" },
    body: JSON.stringify({ title: "A valid draft title" }),
  }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "120");
  assert.equal(serviceCalls, 0);
});

test("DraftVideo service: PostgreSQL owner authorization, private state and audit invariants", { skip: !runDatabaseTests }, async (t) => {
  await t.test("creates a PRIVATE DRAFT under the session owner's ACTIVE channel and audits it transactionally", async () => {
    const f = await createFixture();
    try {
      const result = await createDraftVideoForUser(f.ownerId, draftInput({ format: "SHORT", tags: ["Tamil", "Tamil", "Creator"] }), prisma);
      assert.equal(result.ok, true);
      if (!result.ok) return;

      assert.equal(result.video.status, "DRAFT");
      assert.equal(result.video.visibility, "PRIVATE");
      assert.equal(result.video.publishedAt, null);
      assert.equal(result.video.format, "SHORT");
      assert.deepEqual(result.video.tags, ["Tamil", "Creator"]);
      assert.equal(await prisma.video.count({ where: { id: result.video.id, channelId: f.channelId, status: "DRAFT", visibility: "PRIVATE", publishedAt: null } }), 1);
      assert.equal(await prisma.adminAuditLog.count({
        where: { actorUserId: f.ownerId, action: "VIDEO_DRAFT_CREATED", resourceId: result.video.id },
      }), 1);
    } finally {
      await f.cleanup();
    }
  });

  await t.test("missing, banned, unverified, channel-less and inactive owners fail closed without video or audit writes", async () => {
    const banned = await createFixture({ banned: true });
    const unverified = await createFixture({ verified: false });
    const noChannel = await createFixture({ withoutChannel: true });
    const inactive = await createFixture({ channelStatus: "SUSPENDED" });
    try {
      const missing = await createDraftVideoForUser("missing-user-id", draftInput(), prisma);
      const bannedResult = await createDraftVideoForUser(banned.ownerId, draftInput(), prisma);
      const unverifiedResult = await createDraftVideoForUser(unverified.ownerId, draftInput(), prisma);
      const noChannelResult = await createDraftVideoForUser(noChannel.ownerId, draftInput(), prisma);
      const inactiveResult = await createDraftVideoForUser(inactive.ownerId, draftInput(), prisma);

      assert.deepEqual(missing, { ok: false, reason: "account_not_found" });
      assert.deepEqual(bannedResult, { ok: false, reason: "account_banned" });
      assert.deepEqual(unverifiedResult, { ok: false, reason: "email_not_verified" });
      assert.deepEqual(noChannelResult, { ok: false, reason: "channel_not_found" });
      assert.deepEqual(inactiveResult, { ok: false, reason: "channel_inactive" });

      for (const ownerId of [banned.ownerId, unverified.ownerId, noChannel.ownerId, inactive.ownerId]) {
        assert.equal(await prisma.video.count({ where: { channel: { ownerUserId: ownerId } } }), 0);
        assert.equal(await prisma.adminAuditLog.count({ where: { actorUserId: ownerId, action: "VIDEO_DRAFT_CREATED" } }), 0);
      }
    } finally {
      await Promise.all([banned.cleanup(), unverified.cleanup(), noChannel.cleanup(), inactive.cleanup()]);
    }
  });
});
