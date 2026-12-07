import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";
import { hashShareSecret, isWellFormedShareSecret } from "@/lib/security/share-secret";

export type ShareCredentialFailureCode =
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "NOT_UNLISTED"
  | "CONFLICT"
  | "INVALID_CREDENTIAL_CHAIN"
  | "WRITE_FAILED";

export type ShareCredentialResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: ShareCredentialFailureCode }>;

export type CreateShareCredentialInput = Readonly<{
  actorUserId: string;
  videoId: string;
  expiresAt?: Date | null;
}>;

export type RotateShareCredentialInput = Readonly<{
  actorUserId: string;
  videoId: string;
  /** Current chain head observed by the owner; stale concurrent rotations conflict. */
  expectedCredentialId: string;
  /** Omitted expiry preserves the existing credential's expiry. */
  expiresAt?: Date | null;
}>;

export type RevokeShareCredentialInput = Readonly<{
  actorUserId: string;
  credentialId: string;
}>;

type Dependencies = Readonly<{
  database: PrismaClient;
  now?: () => Date;
  /** Test seam only; production uses 32 bytes from Node's cryptographic RNG. */
  generateSecret?: () => string;
}>;

type CredentialRow = Readonly<{
  id: string;
  videoId: string;
  createdByUserId: string;
  tokenHash: string;
  supersedesCredentialId: string | null;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
}>;

type CredentialChain = Readonly<{
  valid: boolean;
  head: CredentialRow | null;
  active: CredentialRow | null;
}>;

function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128;
}

function validClock(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validateExpiry(expiresAt: Date | null | undefined, now: Date): boolean {
  return expiresAt === undefined || expiresAt === null ||
    (validClock(expiresAt) && expiresAt.getTime() > now.getTime());
}

function databaseFailure(error: unknown): ShareCredentialFailureCode {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (code === "P2002" || code === "P2034" || code === "P2004" || code === "P2010") {
      return "CONFLICT";
    }
  }
  return "WRITE_FAILED";
}

async function takeVideoLock(tx: Prisma.TransactionClient, videoId: string): Promise<void> {
  // Transaction-scoped lock makes credential-chain mutations serial for one video.
  await tx.$queryRawUnsafe<Array<{ locked: boolean }>>(
    "SELECT pg_advisory_xact_lock(hashtext($1)) IS NULL AS locked",
    "video-share-credential:" + videoId,
  );
}

async function authorizeOwner(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  videoId: string,
): Promise<
  | { ok: true; ownerUserId: string }
  | { ok: false; code: "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "NOT_UNLISTED" }
> {
  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    select: { id: true, isBanned: true, isEmailVerified: true },
  });
  if (!actor) return { ok: false, code: "UNAUTHORIZED" };
  if (actor.isBanned || !actor.isEmailVerified) return { ok: false, code: "FORBIDDEN" };

  const video = await tx.video.findUnique({
    where: { id: videoId },
    select: {
      id: true,
      visibility: true,
      channel: { select: { ownerUserId: true } },
    },
  });
  if (!video) return { ok: false, code: "NOT_FOUND" };
  if (video.channel.ownerUserId !== actor.id) return { ok: false, code: "FORBIDDEN" };
  if (video.visibility !== "UNLISTED") return { ok: false, code: "NOT_UNLISTED" };
  return { ok: true, ownerUserId: video.channel.ownerUserId };
}

function inspectCredentialChain(rows: readonly CredentialRow[], videoId: string, ownerUserId: string): CredentialChain {
  if (rows.length === 0) return { valid: true, head: null, active: null };

  const byId = new Map(rows.map((row) => [row.id, row]));
  const roots = rows.filter((row) => row.supersedesCredentialId === null);
  if (roots.length !== 1) return { valid: false, head: null, active: null };
  if (rows.some((row) => row.videoId !== videoId || row.createdByUserId !== ownerUserId)) {
    return { valid: false, head: null, active: null };
  }

  const children = new Map<string, CredentialRow[]>();
  for (const row of rows) {
    if (row.supersedesCredentialId === null) continue;
    if (!byId.has(row.supersedesCredentialId)) return { valid: false, head: null, active: null };
    const list = children.get(row.supersedesCredentialId) ?? [];
    list.push(row);
    children.set(row.supersedesCredentialId, list);
  }

  const visited = new Set<string>();
  let head = roots[0];
  while (true) {
    if (visited.has(head.id)) return { valid: false, head: null, active: null };
    visited.add(head.id);
    const next = children.get(head.id) ?? [];
    if (next.length > 1) return { valid: false, head: null, active: null };
    if (next.length === 0) break;
    head = next[0];
  }
  if (visited.size !== rows.length) return { valid: false, head: null, active: null };

  const activeRows = rows.filter((row) => row.revokedAt === null);
  if (activeRows.length > 1) return { valid: false, head: null, active: null };
  const active = activeRows[0] ?? null;
  if (active && active.id !== head.id) return { valid: false, head: null, active: null };

  return { valid: true, head, active };
}

async function loadCredentialChain(
  tx: Prisma.TransactionClient,
  videoId: string,
  ownerUserId: string,
): Promise<CredentialChain> {
  const rows = await tx.videoShareCredential.findMany({
    where: { videoId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      videoId: true,
      createdByUserId: true,
      tokenHash: true,
      supersedesCredentialId: true,
      createdAt: true,
      expiresAt: true,
      revokedAt: true,
    },
  });
  return inspectCredentialChain(rows, videoId, ownerUserId);
}

function newSecret(generateSecret: () => string): string {
  const secret = generateSecret();
  if (!isWellFormedShareSecret(secret)) throw new Error("SHARE_SECRET_GENERATOR_INVALID");
  return secret;
}

export function createShareCredentialServices(dependencies: Dependencies) {
  const database = dependencies.database;
  const clock = dependencies.now ?? (() => new Date());
  const generateSecret = dependencies.generateSecret ?? (() => randomBytes(32).toString("hex"));

  async function createShareCredential(
    input: CreateShareCredentialInput,
  ): Promise<ShareCredentialResult<{ credentialId: string; secret: string; expiresAt: Date | null }>> {
    if (!input || !validId(input.actorUserId) || !validId(input.videoId)) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    const now = clock();
    if (!validClock(now) || !validateExpiry(input.expiresAt, now)) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    try {
      return await database.$transaction(async (tx) => {
        await takeVideoLock(tx, input.videoId);
        const authorization = await authorizeOwner(tx, input.actorUserId, input.videoId);
        if (!authorization.ok) return authorization;

        const chain = await loadCredentialChain(tx, input.videoId, authorization.ownerUserId);
        if (!chain.valid) return { ok: false as const, code: "INVALID_CREDENTIAL_CHAIN" as const };
        if (chain.head !== null) return { ok: false as const, code: "CONFLICT" as const };

        const secret = newSecret(generateSecret);
        const expiresAt = input.expiresAt ?? null;
        const credential = await tx.videoShareCredential.create({
          data: {
            videoId: input.videoId,
            createdByUserId: authorization.ownerUserId,
            tokenHash: hashShareSecret(secret),
            createdAt: now,
            expiresAt,
          },
          select: { id: true },
        });

        await writeAdminAuditEvent(tx, {
          actorUserId: authorization.ownerUserId,
          action: "VIDEO_SHARE_CREDENTIAL_CREATED",
          resourceType: "VIDEO_SHARE_CREDENTIAL",
          resourceId: credential.id,
          metadata: { videoId: input.videoId, expiresAt: expiresAt?.toISOString() ?? null },
        });

        // The raw bearer secret is returned only in this creation response. It is never stored,
        // audited, or recoverable through these services after this one-time reveal.
        return {
          ok: true as const,
          value: { credentialId: credential.id, secret, expiresAt },
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  async function rotateShareCredential(
    input: RotateShareCredentialInput,
  ): Promise<ShareCredentialResult<{
    credentialId: string;
    secret: string;
    supersedesCredentialId: string;
    expiresAt: Date | null;
  }>> {
    if (
      !input ||
      !validId(input.actorUserId) ||
      !validId(input.videoId) ||
      !validId(input.expectedCredentialId)
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    const now = clock();
    if (!validClock(now)) return { ok: false, code: "INVALID_INPUT" };

    try {
      return await database.$transaction(async (tx) => {
        await takeVideoLock(tx, input.videoId);
        const authorization = await authorizeOwner(tx, input.actorUserId, input.videoId);
        if (!authorization.ok) return authorization;

        const chain = await loadCredentialChain(tx, input.videoId, authorization.ownerUserId);
        if (!chain.valid) return { ok: false as const, code: "INVALID_CREDENTIAL_CHAIN" as const };
        const current = chain.head;
        if (!current) return { ok: false as const, code: "NOT_FOUND" as const };
        if (current.id !== input.expectedCredentialId) {
          return { ok: false as const, code: "CONFLICT" as const };
        }
        if (now.getTime() < current.createdAt.getTime()) {
          return { ok: false as const, code: "INVALID_CREDENTIAL_CHAIN" as const };
        }

        const expiresAt = input.expiresAt === undefined ? current.expiresAt : input.expiresAt;
        if (!validateExpiry(expiresAt, now)) return { ok: false as const, code: "INVALID_INPUT" as const };

        if (chain.active) {
          const revoked = await tx.videoShareCredential.updateMany({
            where: { id: current.id, revokedAt: null },
            data: { revokedAt: now },
          });
          if (revoked.count !== 1) return { ok: false as const, code: "CONFLICT" as const };
        }

        const secret = newSecret(generateSecret);
        const credential = await tx.videoShareCredential.create({
          data: {
            videoId: input.videoId,
            createdByUserId: authorization.ownerUserId,
            tokenHash: hashShareSecret(secret),
            supersedesCredentialId: current.id,
            createdAt: now,
            expiresAt: expiresAt ?? null,
          },
          select: { id: true },
        });

        await writeAdminAuditEvent(tx, {
          actorUserId: authorization.ownerUserId,
          action: "VIDEO_SHARE_CREDENTIAL_ROTATED",
          resourceType: "VIDEO_SHARE_CREDENTIAL",
          resourceId: credential.id,
          metadata: {
            videoId: input.videoId,
            supersedesCredentialId: current.id,
            expiresAt: expiresAt?.toISOString() ?? null,
          },
        });

        return {
          ok: true as const,
          value: {
            credentialId: credential.id,
            secret,
            supersedesCredentialId: current.id,
            expiresAt: expiresAt ?? null,
          },
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  async function revokeShareCredential(
    input: RevokeShareCredentialInput,
  ): Promise<ShareCredentialResult<{ credentialId: string; revokedAt: Date }>> {
    if (!input || !validId(input.actorUserId) || !validId(input.credentialId)) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    const now = clock();
    if (!validClock(now)) return { ok: false, code: "INVALID_INPUT" };

    try {
      const initial = await database.videoShareCredential.findUnique({
        where: { id: input.credentialId },
        select: { videoId: true },
      });
      if (!initial) return { ok: false, code: "NOT_FOUND" };

      return await database.$transaction(async (tx) => {
        await takeVideoLock(tx, initial.videoId);
        const authorization = await authorizeOwner(tx, input.actorUserId, initial.videoId);
        if (!authorization.ok) return authorization;

        const chain = await loadCredentialChain(tx, initial.videoId, authorization.ownerUserId);
        if (!chain.valid) return { ok: false as const, code: "INVALID_CREDENTIAL_CHAIN" as const };
        if (!chain.head || chain.head.id !== input.credentialId || !chain.active) {
          return { ok: false as const, code: "CONFLICT" as const };
        }
        if (now.getTime() < chain.active.createdAt.getTime()) {
          return { ok: false as const, code: "INVALID_CREDENTIAL_CHAIN" as const };
        }

        const revoked = await tx.videoShareCredential.updateMany({
          where: { id: chain.active.id, revokedAt: null },
          data: { revokedAt: now },
        });
        if (revoked.count !== 1) return { ok: false as const, code: "CONFLICT" as const };

        await writeAdminAuditEvent(tx, {
          actorUserId: authorization.ownerUserId,
          action: "VIDEO_SHARE_CREDENTIAL_REVOKED",
          resourceType: "VIDEO_SHARE_CREDENTIAL",
          resourceId: chain.active.id,
          metadata: { videoId: initial.videoId },
        });

        return { ok: true as const, value: { credentialId: chain.active.id, revokedAt: now } };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  return { createShareCredential, rotateShareCredential, revokeShareCredential };
}

const defaultServices = createShareCredentialServices({ database: prisma });

export const createShareCredential = defaultServices.createShareCredential;
export const rotateShareCredential = defaultServices.rotateShareCredential;
export const revokeShareCredential = defaultServices.revokeShareCredential;
