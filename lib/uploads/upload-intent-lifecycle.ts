import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";

const intentSelect = {
  id: true,
  channelId: true,
  videoId: true,
  declaredBytes: true,
  declaredMimeType: true,
  displayFilename: true,
  policyVersion: true,
  state: true,
  expectedPartCount: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
  cancelledAt: true,
} satisfies Prisma.UploadIntentSelect;

type UploadIntentProjection = Prisma.UploadIntentGetPayload<{ select: typeof intentSelect }>;
type LifecycleDatabase = Pick<PrismaClient, "$transaction">;
type LifecycleState = "CANCELLED" | "EXPIRED";

export type UploadIntentLifecycleResult =
  | { ok: true; changed: boolean; intent: UploadIntentProjection }
  | { ok: false; reason:
      | "account_not_found"
      | "account_banned"
      | "email_not_verified"
      | "channel_not_found"
      | "channel_inactive"
      | "intent_not_found"
      | "not_cancellable"
      | "internal_error"
    };

class LifecycleInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LifecycleInvariantError";
  }
}

class LifecycleRetryError extends Error {
  constructor() {
    super("UPLOAD_INTENT_STATE_CHANGED_CONCURRENTLY");
    this.name = "LifecycleRetryError";
  }
}

function prismaCode(error: unknown): string | null {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
}

async function loadOwnerIntent(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  intentId: string,
): Promise<
  | { ok: false; reason: "account_not_found" | "account_banned" | "email_not_verified" | "channel_not_found" | "channel_inactive" | "intent_not_found" }
  | { ok: true; intent: UploadIntentProjection }
> {
  const actor = await tx.user.findUnique({
    where: { id: ownerUserId },
    select: { id: true, isEmailVerified: true, isBanned: true },
  });
  if (!actor) return { ok: false, reason: "account_not_found" };
  if (actor.isBanned) return { ok: false, reason: "account_banned" };
  if (!actor.isEmailVerified) return { ok: false, reason: "email_not_verified" };

  const channel = await tx.channel.findUnique({
    where: { ownerUserId },
    select: { id: true, status: true },
  });
  if (!channel) return { ok: false, reason: "channel_not_found" };
  if (channel.status !== "ACTIVE") return { ok: false, reason: "channel_inactive" };

  const intent = await tx.uploadIntent.findFirst({
    where: { id: intentId, ownerUserId, channelId: channel.id },
    select: intentSelect,
  });
  if (!intent) return { ok: false, reason: "intent_not_found" };
  return { ok: true, intent };
}

async function settleReservationAndUsage(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  intent: UploadIntentProjection,
  terminalState: LifecycleState,
  now: Date,
): Promise<void> {
  const reservation = await tx.uploadQuotaReservation.findUnique({
    where: { uploadIntentId_ownerUserId: { uploadIntentId: intent.id, ownerUserId } },
    select: { id: true, quotaWindowId: true, reservedBytes: true, state: true },
  });
  if (!reservation || reservation.state !== "RESERVED") {
    throw new LifecycleInvariantError("UPLOAD_RESERVATION_NOT_RESERVED");
  }

  const released = await tx.uploadQuotaReservation.updateMany({
    where: { id: reservation.id, ownerUserId, state: "RESERVED" },
    data: { state: "RELEASED", releasedAt: now },
  });
  if (released.count !== 1) {
    throw new LifecycleInvariantError("UPLOAD_RESERVATION_RELEASE_RACE");
  }

  const quota = await tx.uploadQuotaWindow.updateMany({
    where: {
      id: reservation.quotaWindowId,
      ownerUserId,
      reservedBytes: { gte: reservation.reservedBytes },
    },
    data: { reservedBytes: { decrement: reservation.reservedBytes } },
  });
  if (quota.count !== 1) {
    throw new LifecycleInvariantError("UPLOAD_QUOTA_RESERVATION_COUNTER_MISMATCH");
  }

  const usage = await tx.uploadAccountUsage.updateMany({
    where: { ownerUserId, activeIntentCount: { gt: 0 } },
    data: { activeIntentCount: { decrement: 1 } },
  });
  if (usage.count !== 1) {
    throw new LifecycleInvariantError("UPLOAD_ACTIVE_INTENT_COUNTER_MISMATCH");
  }

  const reason = terminalState;
  const dedupeKey = createHash("sha256")
    .update(`nexafilm:upload-intent-cleanup:v1:${intent.id}`, "utf8")
    .digest("hex");

  await tx.outboxEvent.create({
    data: {
      aggregateType: "UploadIntent",
      aggregateId: intent.id,
      eventType: "UPLOAD_INTENT_CLEANUP_REQUESTED",
      eventVersion: 1,
      dedupeKey,
      payload: { uploadIntentId: intent.id, reason },
    },
    select: { id: true },
  });

  await writeAdminAuditEvent(tx, {
    actorUserId: ownerUserId,
    action: terminalState === "CANCELLED" ? "UPLOAD_INTENT_CANCELLED" : "UPLOAD_INTENT_EXPIRED",
    resourceType: "UPLOAD_INTENT",
    resourceId: intent.id,
    metadata: {
      terminalState,
      declaredBytes: intent.declaredBytes.toString(),
      quotaWindowId: reservation.quotaWindowId,
    },
  });
}

async function transitionAndSettle(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  intent: UploadIntentProjection,
  terminalState: LifecycleState,
  now: Date,
): Promise<boolean> {
  const eligibleStates = terminalState === "CANCELLED"
    ? ["RESERVED", "ISSUED"] as const
    : ["RESERVED", "ISSUED", "RECEIVED"] as const;

  const transitioned = await tx.uploadIntent.updateMany({
    where: {
      id: intent.id,
      ownerUserId,
      state: { in: [...eligibleStates] },
      ...(terminalState === "CANCELLED" ? { expiresAt: { gt: now } } : { expiresAt: { lte: now } }),
    },
    data: {
      state: terminalState,
      ...(terminalState === "CANCELLED" ? { cancelledAt: now } : {}),
    },
  });
  if (transitioned.count !== 1) throw new LifecycleRetryError();

  await settleReservationAndUsage(tx, ownerUserId, intent, terminalState, now);
  return true;
}

async function findCurrentProjection(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  intentId: string,
): Promise<UploadIntentProjection | null> {
  return tx.uploadIntent.findFirst({
    where: { id: intentId, ownerUserId },
    select: intentSelect,
  });
}

export async function getUploadIntentStatusForUser(
  ownerUserId: string,
  intentId: string,
  database: LifecycleDatabase = prisma,
): Promise<UploadIntentLifecycleResult> {
  if (!ownerUserId || !intentId) return { ok: false, reason: "intent_not_found" };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const now = new Date();
    try {
      return await database.$transaction(async (tx) => {
        const context = await loadOwnerIntent(tx, ownerUserId, intentId);
        if (!context.ok) return context;

        const intent = context.intent;
        const shouldExpire = intent.expiresAt <= now &&
          ["RESERVED", "ISSUED", "RECEIVED"].includes(intent.state);

        let changed = false;
        if (shouldExpire) {
          changed = await transitionAndSettle(tx, ownerUserId, intent, "EXPIRED", now);
        }

        const current = shouldExpire
          ? await findCurrentProjection(tx, ownerUserId, intentId)
          : intent;
        if (!current) return { ok: false as const, reason: "intent_not_found" as const };
        return { ok: true as const, changed, intent: current };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if ((error instanceof LifecycleRetryError || prismaCode(error) === "P2034") && attempt < 4) continue;
      return { ok: false, reason: "internal_error" };
    }
  }

  return { ok: false, reason: "internal_error" };
}

export async function cancelUploadIntentForUser(
  ownerUserId: string,
  intentId: string,
  database: LifecycleDatabase = prisma,
): Promise<UploadIntentLifecycleResult> {
  if (!ownerUserId || !intentId) return { ok: false, reason: "intent_not_found" };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const now = new Date();
    try {
      return await database.$transaction(async (tx) => {
        const context = await loadOwnerIntent(tx, ownerUserId, intentId);
        if (!context.ok) return context;

        const intent = context.intent;
        if (["CANCELLED", "EXPIRED", "COMPLETED", "REJECTED", "FAILED"].includes(intent.state)) {
          return { ok: true as const, changed: false, intent };
        }

        const expiredState = intent.expiresAt <= now &&
          ["RESERVED", "ISSUED", "RECEIVED"].includes(intent.state);
        if (!expiredState && !["RESERVED", "ISSUED"].includes(intent.state)) {
          return { ok: false as const, reason: "not_cancellable" as const };
        }

        const terminalState: LifecycleState = expiredState ? "EXPIRED" : "CANCELLED";
        const changed = await transitionAndSettle(tx, ownerUserId, intent, terminalState, now);
        if (!changed) {
          const current = await findCurrentProjection(tx, ownerUserId, intentId);
          if (!current) return { ok: false as const, reason: "intent_not_found" as const };
          return { ok: true as const, changed: false, intent: current };
        }

        const current = await findCurrentProjection(tx, ownerUserId, intentId);
        if (!current) return { ok: false as const, reason: "intent_not_found" as const };
        return { ok: true as const, changed: true, intent: current };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (prismaCode(error) === "P2034" && attempt < 4) continue;
      return { ok: false, reason: "internal_error" };
    }
  }

  return { ok: false, reason: "internal_error" };
}
