import { createHash, createHmac, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";
import type { CreateUploadIntentInput } from "@/lib/validations/upload-intent";
import { UPLOAD_POLICY_V1 } from "@/lib/uploads/upload-policy";

const intentSelect = {
  id: true,
  videoId: true,
  declaredBytes: true,
  declaredMimeType: true,
  displayFilename: true,
  policyVersion: true,
  state: true,
  expectedPartCount: true,
  expiresAt: true,
  createdAt: true,
  requestFingerprint: true,
} satisfies Prisma.UploadIntentSelect;

type UploadIntentProjection = Prisma.UploadIntentGetPayload<{ select: typeof intentSelect }>;
type UploadDatabase = Pick<PrismaClient, "$transaction" | "uploadIntent">;

export type CreateUploadIntentResult =
  | { ok: true; created: boolean; intent: UploadIntentProjection }
  | { ok: false; reason:
      | "account_not_found"
      | "account_banned"
      | "email_not_verified"
      | "channel_not_found"
      | "channel_inactive"
      | "video_not_found"
      | "video_intent_exists"
      | "idempotency_conflict"
      | "quota_exceeded"
      | "active_intents_limit"
      | "capacity_race"
      | "internal_error"
    };

class UploadIntentDomainError extends Error {
  constructor(readonly reason: "quota_exceeded" | "active_intents_limit" | "idempotency_conflict" | "video_intent_exists") {
    super(reason);
    this.name = "UploadIntentDomainError";
  }
}

class UploadAdmissionRaceError extends Error {
  constructor() {
    super("UPLOAD_ADMISSION_COMPARE_AND_SET_LOST");
    this.name = "UploadAdmissionRaceError";
  }
}

function getIdempotencySecret(): string {
  const secret = process.env.RATE_LIMIT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("UPLOAD_IDEMPOTENCY_SECRET_UNAVAILABLE");
  return secret;
}

function hashIdempotencyKey(ownerUserId: string, key: string): string {
  return createHmac("sha256", getIdempotencySecret())
    .update(`nexafilm-upload-intent:v1:${ownerUserId}:${key}`, "utf8")
    .digest("hex");
}

function requestFingerprint(input: CreateUploadIntentInput): string {
  const canonical = JSON.stringify([
    UPLOAD_POLICY_V1.version,
    input.videoId,
    input.declaredBytes,
    input.declaredMimeType,
    input.displayFilename,
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function makePartPlan(declaredBytes: number): Array<{ partNumber: number; expectedBytes: bigint }> {
  const parts: Array<{ partNumber: number; expectedBytes: bigint }> = [];
  let remaining = declaredBytes;
  while (remaining > 0) {
    const partBytes = Math.min(UPLOAD_POLICY_V1.partSizeBytes, remaining);
    parts.push({ partNumber: parts.length + 1, expectedBytes: BigInt(partBytes) });
    remaining -= partBytes;
  }
  if (parts.length < 1 || parts.length > UPLOAD_POLICY_V1.maxParts ||
      parts.reduce((sum, part) => sum + Number(part.expectedBytes), 0) !== declaredBytes) {
    throw new Error("UPLOAD_PART_PLAN_INVALID");
  }
  return parts;
}

function getUtcQuotaWindow(now: Date): { windowStart: Date; windowEnd: Date } {
  const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return { windowStart, windowEnd: new Date(windowStart.getTime() + 24 * 60 * 60 * 1000) };
}

function prismaCode(error: unknown): string | null {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
}

async function findIdempotentIntent(
  database: UploadDatabase,
  ownerUserId: string,
  keyHash: string,
  fingerprint: string,
): Promise<CreateUploadIntentResult | null> {
  const existing = await database.uploadIntent.findUnique({
    where: { ownerUserId_idempotencyKeyHash: { ownerUserId, idempotencyKeyHash: keyHash } },
    select: intentSelect,
  });
  if (!existing) return null;
  return existing.requestFingerprint === fingerprint
    ? { ok: true, created: false, intent: existing }
    : { ok: false, reason: "idempotency_conflict" };
}

export async function createUploadIntentForUser(
  ownerUserId: string,
  input: CreateUploadIntentInput,
  idempotencyKey: string,
  database: UploadDatabase = prisma,
): Promise<CreateUploadIntentResult> {
  if (!ownerUserId || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    return { ok: false, reason: "internal_error" };
  }

  let keyHash: string;
  let fingerprint: string;
  let partPlan: ReturnType<typeof makePartPlan>;
  try {
    keyHash = hashIdempotencyKey(ownerUserId, idempotencyKey);
    fingerprint = requestFingerprint(input);
    partPlan = makePartPlan(input.declaredBytes);
  } catch {
    return { ok: false, reason: "internal_error" };
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const now = new Date();
    try {
      return await database.$transaction(async (tx) => {
        const actor = await tx.user.findUnique({
          where: { id: ownerUserId },
          select: { id: true, isEmailVerified: true, isBanned: true },
        });
        if (!actor) return { ok: false as const, reason: "account_not_found" as const };
        if (actor.isBanned) return { ok: false as const, reason: "account_banned" as const };
        if (!actor.isEmailVerified) return { ok: false as const, reason: "email_not_verified" as const };

        const channel = await tx.channel.findUnique({
          where: { ownerUserId },
          select: { id: true, status: true },
        });
        if (!channel) return { ok: false as const, reason: "channel_not_found" as const };
        if (channel.status !== "ACTIVE") return { ok: false as const, reason: "channel_inactive" as const };

        // Compound lookup binds the submitted video ID to the server-resolved channel.
        const video = await tx.video.findUnique({
          where: { id_channelId: { id: input.videoId, channelId: channel.id } },
          select: { id: true, status: true, visibility: true },
        });
        if (!video || video.status !== "DRAFT" || video.visibility !== "PRIVATE") {
          return { ok: false as const, reason: "video_not_found" as const };
        }

        const existing = await tx.uploadIntent.findUnique({
          where: { ownerUserId_idempotencyKeyHash: { ownerUserId, idempotencyKeyHash: keyHash } },
          select: intentSelect,
        });
        if (existing) {
          if (existing.requestFingerprint !== fingerprint) throw new UploadIntentDomainError("idempotency_conflict");
          return { ok: true as const, created: false, intent: existing };
        }

        // Same-key retries replay above. A different key must not reserve the same
        // draft twice. This predicate is protected by the surrounding SERIALIZABLE
        // transaction; PostgreSQL SSI conflicts are retried and re-evaluated here.
        const activeVideoIntent = await tx.uploadIntent.findFirst({
          where: {
            ownerUserId,
            videoId: video.id,
            state: { in: ["RESERVED", "ISSUED", "RECEIVED", "VERIFYING", "QUEUED"] },
          },
          select: { id: true },
        });
        if (activeVideoIntent) throw new UploadIntentDomainError("video_intent_exists");

        const { windowStart, windowEnd } = getUtcQuotaWindow(now);
        const quotaWindow = await tx.uploadQuotaWindow.upsert({
          where: { ownerUserId_windowStart: { ownerUserId, windowStart } },
          create: {
            ownerUserId,
            windowStart,
            windowEnd,
            maxBytes: BigInt(UPLOAD_POLICY_V1.dailyByteQuota),
          },
          update: {},
          select: { id: true, maxBytes: true, reservedBytes: true, committedBytes: true },
        });
        if (quotaWindow.maxBytes !== BigInt(UPLOAD_POLICY_V1.dailyByteQuota)) {
          throw new Error("UPLOAD_QUOTA_POLICY_MISMATCH");
        }

        const requestedBytes = BigInt(input.declaredBytes);
        if (quotaWindow.reservedBytes + quotaWindow.committedBytes + requestedBytes > quotaWindow.maxBytes) {
          throw new UploadIntentDomainError("quota_exceeded");
        }
        const quotaUpdated = await tx.uploadQuotaWindow.updateMany({
          where: {
            id: quotaWindow.id,
            ownerUserId,
            reservedBytes: quotaWindow.reservedBytes,
            committedBytes: quotaWindow.committedBytes,
          },
          data: { reservedBytes: { increment: requestedBytes } },
        });
        if (quotaUpdated.count !== 1) throw new UploadAdmissionRaceError();

        const usage = await tx.uploadAccountUsage.upsert({
          where: { ownerUserId },
          create: { ownerUserId, activeIntentCount: 0, activeTransferCount: 0 },
          update: {},
          select: { id: true, activeIntentCount: true },
        });
        if (usage.activeIntentCount >= UPLOAD_POLICY_V1.maxActiveIntents) {
          throw new UploadIntentDomainError("active_intents_limit");
        }
        const usageUpdated = await tx.uploadAccountUsage.updateMany({
          where: { id: usage.id, ownerUserId, activeIntentCount: usage.activeIntentCount },
          data: { activeIntentCount: { increment: 1 } },
        });
        if (usageUpdated.count !== 1) throw new UploadAdmissionRaceError();

        const expiresAt = new Date(now.getTime() + UPLOAD_POLICY_V1.intentLifetimeMs);
        const intent = await tx.uploadIntent.create({
          data: {
            ownerUserId,
            channelId: channel.id,
            videoId: video.id,
            idempotencyKeyHash: keyHash,
            requestFingerprint: fingerprint,
            storageObjectKey: `quarantine/${randomUUID()}`,
            declaredBytes: requestedBytes,
            declaredMimeType: input.declaredMimeType,
            displayFilename: input.displayFilename,
            policyVersion: UPLOAD_POLICY_V1.version,
            expectedPartCount: partPlan.length,
            expiresAt,
            parts: {
              create: partPlan.map((part) => ({
                partNumber: part.partNumber,
                expectedBytes: part.expectedBytes,
              })),
            },
          },
          select: intentSelect,
        });

        await tx.uploadQuotaReservation.create({
          data: {
            uploadIntentId: intent.id,
            ownerUserId,
            quotaWindowId: quotaWindow.id,
            reservedBytes: requestedBytes,
          },
          select: { id: true },
        });

        await writeAdminAuditEvent(tx, {
          actorUserId: ownerUserId,
          action: "UPLOAD_INTENT_CREATED",
          resourceType: "UPLOAD_INTENT",
          resourceId: intent.id,
          metadata: {
            declaredBytes: input.declaredBytes,
            declaredMimeType: input.declaredMimeType,
            expectedPartCount: partPlan.length,
            policyVersion: UPLOAD_POLICY_V1.version,
          },
        });

        return { ok: true as const, created: true, intent };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 15_000 });
    } catch (error) {
      if (error instanceof UploadIntentDomainError) {
        return { ok: false, reason: error.reason };
      }

      const code = prismaCode(error);
      if (code === "P2002") {
        try {
          const replay = await findIdempotentIntent(database, ownerUserId, keyHash, fingerprint);
          if (replay) return replay;
        } catch {
          return { ok: false, reason: "internal_error" };
        }
      }

      if (error instanceof UploadAdmissionRaceError || code === "P2034" || code === "P2002") {
        if (attempt < 7) continue;

        // A concurrent request may have committed the same draft's reservation
        // while this transaction exhausted its bounded Serializable retries.
        // Return the stable draft-conflict result rather than a misleading generic
        // capacity race when that reservation now exists.
        try {
          const activeVideoIntent = await database.uploadIntent.findFirst({
            where: {
              ownerUserId,
              videoId: input.videoId,
              state: { in: ["RESERVED", "ISSUED", "RECEIVED", "VERIFYING", "QUEUED"] },
            },
            select: { id: true },
          });
          if (activeVideoIntent) return { ok: false, reason: "video_intent_exists" };
        } catch {
          return { ok: false, reason: "internal_error" };
        }

        return { ok: false, reason: "capacity_race" };
      }
      return { ok: false, reason: "internal_error" };
    }
  }

  return { ok: false, reason: "capacity_race" };
}
