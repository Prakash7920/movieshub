import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { getPublicChannelProfile, updateOwnedChannelProfile, type PublicChannelProfile } from "../lib/channels/channel-profile";
import { makeGetPublicChannelHandler, makeUpdateChannelProfileHandler } from "../lib/channels/channel-profile-handler";
import { updateChannelProfileSchema } from "../lib/validations/channel-profile";

type Account = { id: string; email: string; role: "USER" | "ADMIN" | "SUPERADMIN"; isBanned: boolean; isEmailVerified: boolean };
type ChannelRow = { id: string; ownerUserId: string; handle: string; name: string; description: string | null; status: "ACTIVE" | "SUSPENDED" | "CLOSED"; updatedAt: Date };

const owner: Account = { id: "owner-1", email: "owner@example.com", role: "USER", isBanned: false, isEmailVerified: true };
const channel: ChannelRow = { id: "channel-1", ownerUserId: owner.id, handle: "my-channel", name: "My Channel", description: "Original description", status: "ACTIVE", updatedAt: new Date("2026-11-29T12:00:00.000Z") };

function profileRow(overrides: Partial<PublicChannelProfile> = {}): PublicChannelProfile {
  return {
    id: channel.id,
    handle: channel.handle,
    name: channel.name,
    description: channel.description,
    status: "ACTIVE",
    createdAt: new Date("2026-11-01T10:00:00.000Z"),
    _count: { subscribers: 9 },
    videos: [{ id: "video-1", title: "Public video", description: "Published content", category: "Learning", durationSeconds: 125, publishedAt: new Date("2026-11-20T10:00:00.000Z") }],
    ...overrides,
  } as PublicChannelProfile;
}

function fakeProfileDatabase(profile: PublicChannelProfile | null) {
  let query: Record<string, unknown> | undefined;
  const database = { channel: { findUnique: async (args: Record<string, unknown>) => { query = args; return profile; } } } as unknown as Pick<PrismaClient, "channel">;
  return { database, getQuery: () => query };
}

function fakeUpdateDatabase(accounts: Account[], initialChannel: ChannelRow | null) {
  let saved = initialChannel ? { ...initialChannel } : null;
  const audits: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];
  const tx = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => accounts.find((item) => item.id === where.id) ?? null },
    channel: {
      findUnique: async ({ where }: { where: { handle: string } }) => saved && saved.handle === where.handle ? { id: saved.id, handle: saved.handle, ownerUserId: saved.ownerUserId } : null,
      update: async ({ where, data }: { where: { id: string; ownerUserId: string }; data: Record<string, unknown> }) => {
        updates.push({ where, data });
        if (!saved || saved.id !== where.id || saved.ownerUserId !== where.ownerUserId) throw new Error("Record not found");
        saved = { ...saved, ...data, updatedAt: new Date("2026-11-29T12:30:00.000Z") } as ChannelRow;
        return { id: saved.id, handle: saved.handle, name: saved.name, description: saved.description, updatedAt: saved.updatedAt };
      },
    },
    adminAuditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { audits.push(data); return { id: `audit-${audits.length}` }; } },
  };
  const database = {
    $transaction: async <T>(callback: (transaction: typeof tx) => Promise<T>) => callback(tx),
    channel: tx.channel,
  } as unknown as PrismaClient;
  return { database, audits, updates, getSaved: () => saved };
}

test("public channel lookup normalizes handles and selects only active-channel public ready videos", async () => {
  const fake = fakeProfileDatabase(profileRow());
  const result = await getPublicChannelProfile("  MY-CHANNEL  ", fake.database);
  assert.equal(result?.handle, "my-channel");
  assert.equal(result?._count.subscribers, 9);
  assert.equal(result?.videos.length, 1);
  const query = fake.getQuery() as { where: Record<string, unknown>; select: Record<string, any> };
  assert.deepEqual(query.where, { handle: "my-channel" });
  assert.deepEqual(query.select.videos.where, { visibility: "PUBLIC", status: "READY", publishedAt: { not: null } });
  assert.equal(query.select.videos.take, 24);
  assert.equal("ownerUserId" in query.select, false);
  assert.equal("avatarStorageKey" in query.select, false);
  assert.equal("bannerStorageKey" in query.select, false);
});

test("public channel lookup hides inactive channels and unknown handles", async () => {
  const inactive = fakeProfileDatabase(profileRow({ status: "SUSPENDED" as PublicChannelProfile["status"] }));
  assert.equal(await getPublicChannelProfile("my-channel", inactive.database), null);
  const missing = fakeProfileDatabase(null);
  assert.equal(await getPublicChannelProfile("missing-channel", missing.database), null);
  assert.equal(await getPublicChannelProfile("   ", missing.database), null);
});

test("channel profile update validation is strict, partial and permits clearing a description", () => {
  assert.deepEqual(updateChannelProfileSchema.parse({ name: "  New Channel Name  " }), { name: "New Channel Name" });
  assert.deepEqual(updateChannelProfileSchema.parse({ description: "   " }), { description: null });
  assert.equal(updateChannelProfileSchema.safeParse({}).success, false);
  assert.equal(updateChannelProfileSchema.safeParse({ ownerUserId: "attacker", name: "Changed" }).success, false);
  assert.equal(updateChannelProfileSchema.safeParse({ handle: "different-handle" }).success, false);
  assert.equal(updateChannelProfileSchema.safeParse({ name: "x" }).success, false);
  assert.equal(updateChannelProfileSchema.safeParse({ description: "x".repeat(2001) }).success, false);
});

test("channel owner can update their own public profile and audit is written transactionally", async () => {
  const fake = fakeUpdateDatabase([owner], channel);
  const input = updateChannelProfileSchema.parse({ name: "Updated Channel", description: "Updated description" });
  const result = await updateOwnedChannelProfile(owner.id, channel.handle, input, fake.database);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.channel.name, "Updated Channel");
  assert.equal(fake.getSaved()?.description, "Updated description");
  assert.deepEqual(fake.updates[0]?.where, { id: channel.id, ownerUserId: owner.id });
  assert.equal(fake.audits.length, 1);
  assert.deepEqual(fake.audits[0], {
    actorUserId: owner.id,
    actorEmail: owner.email,
    action: "CHANNEL_PROFILE_UPDATED",
    resourceType: "CHANNEL",
    resourceId: channel.id,
    metadata: { changedFields: ["name", "description"] },
  });
});

test("another user cannot update a channel they do not own", async () => {
  const other = { ...owner, id: "other-user", email: "other@example.com" };
  const fake = fakeUpdateDatabase([other], channel);
  const result = await updateOwnedChannelProfile(other.id, channel.handle, { name: "Hijacked" }, fake.database);
  assert.deepEqual(result, { ok: false, reason: "not_owner" });
  assert.equal(fake.updates.length, 0);
  assert.equal(fake.audits.length, 0);
  assert.equal(fake.getSaved()?.name, channel.name);
});

test("ADMIN and SUPERADMIN cannot override another creator's channel ownership", async () => {
  for (const role of ["ADMIN", "SUPERADMIN"] as const) {
    const admin = { ...owner, id: role.toLowerCase(), role };
    const fake = fakeUpdateDatabase([admin], channel);
    const result = await updateOwnedChannelProfile(admin.id, channel.handle, { description: "Admin override" }, fake.database);
    assert.deepEqual(result, { ok: false, reason: "not_owner" }, role);
    assert.equal(fake.updates.length, 0);
    assert.equal(fake.audits.length, 0);
  }
});

test("ADMIN may update only a channel they personally own", async () => {
  const admin = { ...owner, role: "ADMIN" as const };
  const adminChannel = { ...channel, ownerUserId: admin.id };
  const fake = fakeUpdateDatabase([admin], adminChannel);
  const result = await updateOwnedChannelProfile(admin.id, adminChannel.handle, { name: "Admin creator channel" }, fake.database);
  assert.equal(result.ok, true);
  assert.equal(fake.audits.length, 1);
});

test("banned, unverified and missing accounts cannot update a channel", async () => {
  const banned = { ...owner, isBanned: true };
  const unverified = { ...owner, isEmailVerified: false };
  const cases = [
    { accounts: [banned], id: banned.id, reason: "account_banned" },
    { accounts: [unverified], id: unverified.id, reason: "email_not_verified" },
    { accounts: [owner], id: "missing", reason: "account_not_found" },
  ] as const;
  for (const item of cases) {
    const fake = fakeUpdateDatabase([...item.accounts], channel);
    assert.deepEqual(await updateOwnedChannelProfile(item.id, channel.handle, { name: "Not allowed" }, fake.database), { ok: false, reason: item.reason });
    assert.equal(fake.updates.length, 0);
    assert.equal(fake.audits.length, 0);
    assert.equal(fake.getSaved()?.name, channel.name);
  }
});

test("missing channels fail closed without update or audit", async () => {
  const fake = fakeUpdateDatabase([owner], null);
  assert.deepEqual(await updateOwnedChannelProfile(owner.id, "missing-channel", { name: "No target" }, fake.database), { ok: false, reason: "channel_not_found" });
  assert.equal(fake.updates.length, 0);
  assert.equal(fake.audits.length, 0);
});

function makeRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://nexafilm.example/api/channels/my-channel", {
    method: "PATCH",
    headers: { origin: "https://nexafilm.example", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("public channel API returns the safe profile projection and 404 for missing handles", async () => {
  const publicProfile = profileRow();
  const handler = makeGetPublicChannelHandler(async (handle) => handle === "my-channel" ? publicProfile : null);
  const context = { params: Promise.resolve({ handle: "my-channel" }) };
  const response = await handler(new Request("https://nexafilm.example/api/channels/my-channel"), context);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /public/);
  const body = await response.json();
  assert.equal(body.channel.handle, "my-channel");
  assert.equal(body.channel.videos[0].id, "video-1");
  assert.equal("ownerUserId" in body.channel, false);
  assert.equal("avatarStorageKey" in body.channel, false);

  const missing = await handler(new Request("https://nexafilm.example/api/channels/missing"), { params: Promise.resolve({ handle: "missing" }) });
  assert.equal(missing.status, 404);
});

test("channel profile PATCH requires a session and derives user ID from it", async () => {
  let called = false;
  const anonymous = makeUpdateChannelProfileHandler({
    getSession: async () => null,
    updateProfile: async () => { called = true; return { ok: false, reason: "internal_error" }; },
  });
  assert.equal((await anonymous(makeRequest({ name: "New Name" }), { params: Promise.resolve({ handle: "my-channel" }) })).status, 401);
  assert.equal(called, false);

  let actor = "";
  let targetHandle = "";
  const ownerHandler = makeUpdateChannelProfileHandler({
    getSession: async () => ({ user: { id: owner.id } }),
    updateProfile: async (userId, handle) => {
      actor = userId;
      targetHandle = handle;
      return { ok: true, channel: { id: channel.id, handle, name: "Updated", description: null, updatedAt: new Date("2026-11-29T13:00:00.000Z") } };
    },
  });
  const response = await ownerHandler(makeRequest({ name: "Updated" }), { params: Promise.resolve({ handle: "my-channel" }) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.equal(actor, owner.id);
  assert.equal(targetHandle, "my-channel");
});

test("channel profile PATCH maps non-owner, banned and unverified denials to 403", async () => {
  for (const reason of ["not_owner", "account_banned", "email_not_verified"] as const) {
    const handler = makeUpdateChannelProfileHandler({
      getSession: async () => ({ user: { id: "other-user" } }),
      updateProfile: async () => ({ ok: false, reason }),
    });
    const response = await handler(makeRequest({ description: "Attempt" }), { params: Promise.resolve({ handle: "my-channel" }) });
    assert.equal(response.status, 403, reason);
  }
});

test("channel profile PATCH rejects ownership spoofing, empty updates and cross-origin writes", async () => {
  let called = false;
  const handler = makeUpdateChannelProfileHandler({
    getSession: async () => ({ user: { id: owner.id } }),
    updateProfile: async () => { called = true; return { ok: false, reason: "internal_error" }; },
  });
  const context = { params: Promise.resolve({ handle: "my-channel" }) };
  assert.equal((await handler(makeRequest({ ownerUserId: "owner-1", name: "Spoof" }), context)).status, 400);
  assert.equal((await handler(makeRequest({}), context)).status, 400);
  assert.equal((await handler(makeRequest({ name: "Bad" }, { origin: "https://attacker.example" }), context)).status, 403);
  assert.equal(called, false);
});
