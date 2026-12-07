import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, type PrismaClient } from "@prisma/client";
import { createChannelForUser } from "../lib/channels/create-channel";
import { makeCreateChannelHandler } from "../lib/channels/create-channel-handler";
import { createChannelSchema, channelHandleSchema } from "../lib/validations/channel";

type Account = { id: string; email: string; role: "USER" | "ADMIN" | "SUPERADMIN"; isBanned: boolean; isEmailVerified: boolean };
type ChannelRow = { id: string; ownerUserId: string; handle: string; name: string; description: string | null; status: "ACTIVE"; createdAt: Date };

function uniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002", clientVersion: "5.22.0", meta: { target: ["handle"] },
  });
}

function fakeDatabase(accounts: Account[], channels: ChannelRow[] = []) {
  const auditRows: Array<Record<string, unknown>> = [];
  let nextId = 1;
  let uniqueRace: "owner" | "handle" | null = null;
  const channelModel = {
    findUnique: async ({ where }: { where: Record<string, string> }) => {
      const row = where.ownerUserId
        ? channels.find((item) => item.ownerUserId === where.ownerUserId)
        : where.handle
          ? channels.find((item) => item.handle === where.handle)
          : undefined;
      return row ? { id: row.id, handle: row.handle } : null;
    },
    create: async ({ data }: { data: Omit<ChannelRow, "id" | "status" | "createdAt"> }) => {
      if (uniqueRace) {
        const race = uniqueRace;
        uniqueRace = null;
        channels.push({ id: `race-${nextId++}`, ownerUserId: race === "owner" ? data.ownerUserId : "competing-owner", handle: race === "handle" ? data.handle : `race-${nextId}`, name: "Race", description: null, status: "ACTIVE", createdAt: new Date() });
        throw uniqueError();
      }
      if (channels.some((item) => item.ownerUserId === data.ownerUserId || item.handle === data.handle)) throw uniqueError();
      const row: ChannelRow = { ...data, id: `channel-${nextId++}`, status: "ACTIVE", createdAt: new Date() };
      channels.push(row);
      return { id: row.id, handle: row.handle, name: row.name, description: row.description, status: row.status, createdAt: row.createdAt };
    },
  };
  const tx = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => accounts.find((item) => item.id === where.id) ?? null },
    channel: channelModel,
    adminAuditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { auditRows.push(data); return { id: `audit-${auditRows.length}` }; } },
  };
  const database = {
    $transaction: async <T>(callback: (transaction: typeof tx) => Promise<T>) => callback(tx),
    channel: channelModel,
  } as unknown as PrismaClient;
  return { database, channels, auditRows, setUniqueRace: (value: "owner" | "handle") => { uniqueRace = value; } };
}

const verifiedUser: Account = { id: "user-1", email: "user@example.com", role: "USER", isBanned: false, isEmailVerified: true };
const input = { name: "My Creator Space", handle: "my-creator-space", description: "A channel for my videos." };

test("channel handles normalize case and whitespace and reject malformed or reserved names", () => {
  assert.equal(channelHandleSchema.parse("  My-Creator-01  "), "my-creator-01");
  for (const handle of ["ab", "-creator", "creator-", "two--words", "two words", "a_b", "creator.name", "admin", "API", "settings", "watch-later"]) {
    assert.equal(channelHandleSchema.safeParse(handle).success, false, `Expected ${handle} to be rejected`);
  }
  assert.equal(channelHandleSchema.safeParse("a".repeat(49)).success, false);
});

test("channel payload is strict and normalizes optional description", () => {
  const parsed = createChannelSchema.parse({ name: "  My Channel  ", handle: "  MY-CHANNEL ", description: "  " });
  assert.deepEqual(parsed, { name: "My Channel", handle: "my-channel", description: null });
  assert.equal(createChannelSchema.safeParse({ ...input, ownerUserId: "attacker" }).success, false);
  assert.equal(createChannelSchema.safeParse({ ...input, name: "x" }).success, false);
  assert.equal(createChannelSchema.safeParse({ ...input, description: "x".repeat(2001) }).success, false);
});

test("verified user creates one channel and writes its audit event in the transaction", async () => {
  const fake = fakeDatabase([verifiedUser]);
  const result = await createChannelForUser(verifiedUser.id, input, fake.database);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal("ownerUserId" in result.channel, false);
  assert.equal(result.channel.handle, input.handle);
  assert.equal(fake.channels[0]?.ownerUserId, verifiedUser.id);
  assert.equal(fake.auditRows.length, 1);
  assert.deepEqual(fake.auditRows[0], { actorUserId: verifiedUser.id, actorEmail: verifiedUser.email, action: "CHANNEL_CREATED", resourceType: "CHANNEL", resourceId: result.channel.id, metadata: { handle: input.handle } });
});

test("verified ADMIN and SUPERADMIN accounts may create channels subject to the same account checks", async () => {
  for (const role of ["ADMIN", "SUPERADMIN"] as const) {
    const account = { ...verifiedUser, id: role.toLowerCase(), role };
    const fake = fakeDatabase([account]);
    const result = await createChannelForUser(account.id, input, fake.database);
    assert.equal(result.ok, true, `${role} should retain ordinary channel-creation capability`);
    assert.equal(fake.channels[0]?.ownerUserId, account.id);
  }
});

test("missing, banned and unverified accounts fail closed before channel creation", async () => {
  const banned = { ...verifiedUser, id: "banned", isBanned: true };
  const unverified = { ...verifiedUser, id: "unverified", isEmailVerified: false };
  const cases: Array<{ accounts: Account[]; id: string; reason: string }> = [
    { accounts: [verifiedUser], id: "missing", reason: "account_not_found" },
    { accounts: [banned], id: "banned", reason: "account_banned" },
    { accounts: [unverified], id: "unverified", reason: "email_not_verified" },
  ];
  for (const item of cases) {
    const fake = fakeDatabase(item.accounts);
    assert.deepEqual(await createChannelForUser(item.id, input, fake.database), { ok: false, reason: item.reason });
    assert.equal(fake.channels.length, 0);
    assert.equal(fake.auditRows.length, 0);
  }
});

test("existing owner and existing handle are rejected", async () => {
  const existing: ChannelRow = { id: "existing", ownerUserId: verifiedUser.id, handle: "old-handle", name: "Existing", description: null, status: "ACTIVE", createdAt: new Date() };
  const byOwner = fakeDatabase([verifiedUser], [existing]);
  assert.deepEqual(await createChannelForUser(verifiedUser.id, input, byOwner.database), { ok: false, reason: "channel_exists" });
  const otherOwner = { ...verifiedUser, id: "other-user" };
  const byHandle = fakeDatabase([otherOwner], [existing]);
  assert.deepEqual(await createChannelForUser(otherOwner.id, { ...input, handle: existing.handle }, byHandle.database), { ok: false, reason: "handle_taken" });
});

test("database uniqueness races map to safe owner/handle conflicts", async () => {
  const ownerRace = fakeDatabase([verifiedUser]);
  ownerRace.setUniqueRace("owner");
  assert.deepEqual(await createChannelForUser(verifiedUser.id, input, ownerRace.database), { ok: false, reason: "channel_exists" });
  const otherOwner = { ...verifiedUser, id: "other-user" };
  const handleRace = fakeDatabase([otherOwner]);
  handleRace.setUniqueRace("handle");
  assert.deepEqual(await createChannelForUser(otherOwner.id, input, handleRace.database), { ok: false, reason: "handle_taken" });
});

function makeRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://nexafilm.example/api/channels", {
    method: "POST",
    headers: { origin: "https://nexafilm.example", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("channel API requires a session and does not call the service for anonymous users", async () => {
  let called = false;
  const handler = makeCreateChannelHandler({
    getSession: async () => null,
    createChannel: async () => { called = true; throw new Error("must not be called"); },
  });
  const response = await handler(makeRequest(input));
  assert.equal(response.status, 401);
  assert.equal(called, false);
});

test("channel API takes ownership only from the server session and accepts admin sessions", async () => {
  let receivedOwner = "";
  let receivedHandle = "";
  const handler = makeCreateChannelHandler({
    getSession: async () => ({ user: { id: "verified-admin" } }),
    createChannel: async (ownerUserId, details) => {
      receivedOwner = ownerUserId;
      receivedHandle = details.handle;
      return { ok: false, reason: "handle_taken" };
    },
  });
  const response = await handler(makeRequest(input));
  assert.equal(response.status, 409);
  assert.equal(receivedOwner, "verified-admin");
  assert.equal(receivedHandle, input.handle);
});

test("channel API rejects client-supplied ownership and reserved handles", async () => {
  let called = false;
  const handler = makeCreateChannelHandler({
    getSession: async () => ({ user: { id: "user-1" } }),
    createChannel: async () => { called = true; throw new Error("must not be called"); },
  });
  const spoofed = await handler(makeRequest({ ...input, ownerUserId: "other-user" }));
  assert.equal(spoofed.status, 400);
  const reserved = await handler(makeRequest({ ...input, handle: "admin" }));
  assert.equal(reserved.status, 400);
  assert.equal(called, false);
});

test("channel API rejects cross-origin writes and non-JSON bodies", async () => {
  const handler = makeCreateChannelHandler({
    getSession: async () => ({ user: { id: "user-1" } }),
    createChannel: async () => ({ ok: false, reason: "internal_error" }),
  });
  const csrf = await handler(makeRequest(input, { origin: "https://attacker.example" }));
  assert.equal(csrf.status, 403);
  const wrongType = await handler(makeRequest(input, { "content-type": "text/plain" }));
  assert.equal(wrongType.status, 415);
});

test("channel API returns a no-store creation response and maps account/uniqueness failures", async () => {
  const channel = { id: "channel-1", handle: input.handle, name: input.name, description: input.description, status: "ACTIVE" as const, createdAt: new Date("2026-11-29T00:00:00.000Z") };
  const successHandler = makeCreateChannelHandler({
    getSession: async () => ({ user: { id: "user-1" } }),
    createChannel: async () => ({ ok: true, channel }),
  });
  const success = await successHandler(makeRequest(input));
  assert.equal(success.status, 201);
  assert.equal(success.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.deepEqual((await success.json()).channel, { ...channel, createdAt: channel.createdAt.toISOString() });

  for (const [reason, status] of [["account_banned", 403], ["email_not_verified", 403], ["channel_exists", 409], ["handle_taken", 409]] as const) {
    const handler = makeCreateChannelHandler({
      getSession: async () => ({ user: { id: "user-1" } }),
      createChannel: async () => ({ ok: false, reason }),
    });
    assert.equal((await handler(makeRequest(input))).status, status, reason);
  }
});
