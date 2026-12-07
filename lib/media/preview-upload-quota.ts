import { Prisma, PrismaClient, UploadIntentStatus } from "@prisma/client";

export const MAX_ACTIVE_PREVIEW_UPLOAD_INTENTS = 2;
export const MAX_PREVIEW_UPLOAD_INTENTS_PER_MONTH = 10;
export const MAX_PREVIEW_MONTHLY_INTAKE_BYTES = 20n * 1024n * 1024n * 1024n;
export const MAX_PREVIEW_LIVE_SOURCE_BYTES = 50n * 1024n * 1024n * 1024n;
export const MAX_PREVIEW_SOURCE_BYTES = 5n * 1024n * 1024n * 1024n;
export const PREVIEW_UPLOAD_INTENT_LEASE_MS = 15 * 60 * 1000;
export const MAX_PREVIEW_UPLOAD_RECOVERY_BATCH_SIZE = 100;

export type PreviewQuotaFailureReason =
  | "ACTIVE_INTENTS"
  | "MONTHLY_INTENTS"
  | "MONTHLY_INTAKE_BYTES"
  | "LIVE_SOURCE_BYTES";

export class PreviewQuotaExceededError extends Error {
  readonly code = "PREVIEW_QUOTA_EXCEEDED";

  constructor(readonly reason: PreviewQuotaFailureReason) {
    super(`Preview upload quota exceeded: ${reason}.`);
    this.name = "PreviewQuotaExceededError";
  }
}

export class PreviewUploadIntentNotFoundError extends Error {
  readonly code = "PREVIEW_UPLOAD_INTENT_NOT_FOUND";

  constructor() {
    super("Preview UploadIntent was not found.");
    this.name = "PreviewUploadIntentNotFoundError";
  }
}

export class PreviewUploadIntentStateError extends Error {
  readonly code = "PREVIEW_UPLOAD_INTENT_STATE";

  constructor() {
    super("Only an ACTIVE Preview UploadIntent can be finalized.");
    this.name = "PreviewUploadIntentStateError";
  }
}

export class PreviewUploadIntentLeaseExpiredError extends Error {
  readonly code = "PREVIEW_UPLOAD_INTENT_LEASE_EXPIRED";

  constructor() {
    super("The Preview UploadIntent lease has expired and cannot be renewed.");
    this.name = "PreviewUploadIntentLeaseExpiredError";
  }
}

export class InvalidPreviewUploadIntentError extends Error {
  readonly code = "INVALID_PREVIEW_UPLOAD_INTENT";

  constructor(message: string) {
    super(message);
    this.name = "InvalidPreviewUploadIntentError";
  }
}

type TransactionClient = Prisma.TransactionClient;

type QuotaRow = {
  id: string;
  activeIntentCount: number;
  liveBytesReserved: bigint;
};

type MonthRow = {
  monthKey: string;
  intentCount: number;
  intakeBytes: bigint;
};

export type ReservePreviewUploadIntentInput = {
  userId: string;
  expectedBytes: bigint;
  now?: Date;
};

export type RecordPreviewUploadIntentProgressInput = {
  intentId: string;
  transferredBytes: bigint;
  now?: Date;
};

export type ExpirePreviewUploadIntentsInput = {
  now?: Date;
  limit?: number;
};

export type FinalizePreviewUploadIntentInput = {
  intentId: string;
  status: Extract<
    UploadIntentStatus,
    "COMPLETED" | "FAILED" | "CANCELLED" | "EXPIRED"
  >;
  transferredBytes: bigint;
  now?: Date;
};

function toUtcMonthKey(date: Date): string {
  if (!Number.isFinite(date.getTime())) {
    throw new InvalidPreviewUploadIntentError("A valid timestamp is required.");
  }

  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function lockProjectQuota(tx: TransactionClient): Promise<QuotaRow> {
  const rows = await tx.$queryRaw<QuotaRow[]>(Prisma.sql`
    SELECT "id", "activeIntentCount", "liveBytesReserved"
    FROM "PreviewUploadQuota"
    WHERE "id" = 'preview'
    FOR UPDATE
  `);

  if (rows.length !== 1) {
    throw new Error("PreviewUploadQuota singleton row is missing.");
  }

  return rows[0];
}

async function lockMonthQuota(
  tx: TransactionClient,
  monthKey: string,
  now: Date,
): Promise<MonthRow> {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO "PreviewUploadMonth" ("monthKey", "intentCount", "intakeBytes", "updatedAt")
    VALUES (${monthKey}, 0, 0, ${now})
    ON CONFLICT ("monthKey") DO NOTHING
  `);

  const rows = await tx.$queryRaw<MonthRow[]>(Prisma.sql`
    SELECT "monthKey", "intentCount", "intakeBytes"
    FROM "PreviewUploadMonth"
    WHERE "monthKey" = ${monthKey}
    FOR UPDATE
  `);

  if (rows.length !== 1) {
    throw new Error("PreviewUploadMonth row could not be locked.");
  }

  return rows[0];
}

/**
 * Atomically reserves one active slot and the declared source bytes.
 *
 * The singleton row lock serializes all project-wide reservations. Monthly
 * counters are keyed by UTC calendar month. Expected bytes are reserved before
 * any transfer starts so concurrent and unknown-length uploads cannot exceed
 * the configured project caps.
 */
export async function reservePreviewUploadIntent(
  client: PrismaClient,
  input: ReservePreviewUploadIntentInput,
) {
  const now = input.now ?? new Date();
  const monthKey = toUtcMonthKey(now);
  const expectedBytes = input.expectedBytes;

  if (!input.userId.trim()) {
    throw new InvalidPreviewUploadIntentError("userId is required.");
  }
  if (expectedBytes <= 0n) {
    throw new InvalidPreviewUploadIntentError("expectedBytes must be greater than zero.");
  }
  if (expectedBytes > MAX_PREVIEW_SOURCE_BYTES) {
    throw new InvalidPreviewUploadIntentError("A single source cannot exceed 5 GiB.");
  }

  return client.$transaction(
    async (tx) => {
      const quota = await lockProjectQuota(tx);
      const month = await lockMonthQuota(tx, monthKey, now);

      if (quota.activeIntentCount >= MAX_ACTIVE_PREVIEW_UPLOAD_INTENTS) {
        throw new PreviewQuotaExceededError("ACTIVE_INTENTS");
      }
      if (month.intentCount >= MAX_PREVIEW_UPLOAD_INTENTS_PER_MONTH) {
        throw new PreviewQuotaExceededError("MONTHLY_INTENTS");
      }
      if (month.intakeBytes + expectedBytes > MAX_PREVIEW_MONTHLY_INTAKE_BYTES) {
        throw new PreviewQuotaExceededError("MONTHLY_INTAKE_BYTES");
      }
      if (quota.liveBytesReserved + expectedBytes > MAX_PREVIEW_LIVE_SOURCE_BYTES) {
        throw new PreviewQuotaExceededError("LIVE_SOURCE_BYTES");
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PreviewUploadQuota"
        SET "activeIntentCount" = "activeIntentCount" + 1,
            "liveBytesReserved" = "liveBytesReserved" + ${expectedBytes},
            "updatedAt" = ${now}
        WHERE "id" = 'preview'
      `);

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PreviewUploadMonth"
        SET "intentCount" = "intentCount" + 1,
            "intakeBytes" = "intakeBytes" + ${expectedBytes},
            "updatedAt" = ${now}
        WHERE "monthKey" = ${monthKey}
      `);

      return tx.uploadIntent.create({
        data: {
          userId: input.userId,
          status: UploadIntentStatus.ACTIVE,
          expectedBytes,
          transferredBytes: 0n,
          leaseExpiresAt: new Date(now.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS),
          monthKey,
          createdAt: now,
          updatedAt: now,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

/**
 * Finalizes an intent exactly once. Successful sources retain their actual
 * byte count in the live-storage ledger. Failed/cancelled/expired transfers
 * release live capacity but still count bytes that were actually transferred
 * toward that month's intake. The monthly intent count is never refunded.
 */
export async function finalizePreviewUploadIntent(
  client: PrismaClient,
  input: FinalizePreviewUploadIntentInput,
) {
  const now = input.now ?? new Date();

  if (
    input.status !== UploadIntentStatus.COMPLETED &&
    input.status !== UploadIntentStatus.FAILED &&
    input.status !== UploadIntentStatus.CANCELLED &&
    input.status !== UploadIntentStatus.EXPIRED
  ) {
    throw new InvalidPreviewUploadIntentError("Invalid final UploadIntent status.");
  }
  if (input.transferredBytes < 0n) {
    throw new InvalidPreviewUploadIntentError("transferredBytes cannot be negative.");
  }

  return client.$transaction(
    async (tx) => {
      const quota = await lockProjectQuota(tx);

      const intentRows = await tx.$queryRaw<
        Array<{
          id: string;
          status: UploadIntentStatus;
          expectedBytes: bigint;
          transferredBytes: bigint;
          monthKey: string;
        }>
      >(Prisma.sql`
        SELECT "id", "status", "expectedBytes", "transferredBytes", "monthKey"
        FROM "UploadIntent"
        WHERE "id" = ${input.intentId}
        FOR UPDATE
      `);

      if (intentRows.length !== 1) {
        throw new PreviewUploadIntentNotFoundError();
      }

      const intent = intentRows[0];
      if (intent.status !== UploadIntentStatus.ACTIVE) {
        throw new PreviewUploadIntentStateError();
      }
      if (input.transferredBytes < intent.transferredBytes) {
        throw new InvalidPreviewUploadIntentError(
          "Final transferredBytes cannot be below the last durable progress checkpoint.",
        );
      }
      if (input.transferredBytes > intent.expectedBytes) {
        throw new InvalidPreviewUploadIntentError(
          "transferredBytes cannot exceed the reserved source size.",
        );
      }
      if (input.status === UploadIntentStatus.COMPLETED && input.transferredBytes === 0n) {
        throw new InvalidPreviewUploadIntentError(
          "A completed source must contain at least one byte.",
        );
      }

      const month = await lockMonthQuota(tx, intent.monthKey, now);
      if (month.intakeBytes < intent.expectedBytes) {
        throw new Error("Monthly intake ledger is inconsistent with its UploadIntent.");
      }
      if (quota.activeIntentCount < 1 || quota.liveBytesReserved < intent.expectedBytes) {
        throw new Error("Project quota ledger is inconsistent with its UploadIntent.");
      }

      const releasedLiveBytes =
        input.status === UploadIntentStatus.COMPLETED
          ? intent.expectedBytes - input.transferredBytes
          : intent.expectedBytes;

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PreviewUploadQuota"
        SET "activeIntentCount" = "activeIntentCount" - 1,
            "liveBytesReserved" = "liveBytesReserved" - ${releasedLiveBytes},
            "updatedAt" = ${now}
        WHERE "id" = 'preview'
      `);

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PreviewUploadMonth"
        SET "intakeBytes" = "intakeBytes" - ${intent.expectedBytes} + ${input.transferredBytes},
            "updatedAt" = ${now}
        WHERE "monthKey" = ${intent.monthKey}
      `);

      return tx.uploadIntent.update({
        where: { id: intent.id },
        data: {
          status: input.status,
          transferredBytes: input.transferredBytes,
          completedAt: now,
          updatedAt: now,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}


/**
 * Persists a monotonic byte-progress checkpoint and extends the inactivity
 * lease. Every state transition takes the project quota lock before locking
 * the UploadIntent row; this keeps lock ordering consistent with finalization
 * and expiry recovery.
 */
export async function recordPreviewUploadIntentProgress(
  client: PrismaClient,
  input: RecordPreviewUploadIntentProgressInput,
) {
  const now = input.now ?? new Date();
  if (!Number.isFinite(now.getTime())) {
    throw new InvalidPreviewUploadIntentError("A valid timestamp is required.");
  }
  if (input.transferredBytes < 0n) {
    throw new InvalidPreviewUploadIntentError("transferredBytes cannot be negative.");
  }

  return client.$transaction(
    async (tx) => {
      // This progress-only operation never requests the project quota lock.
      // Recovery/finalization may hold that lock while waiting for this row,
      // so not acquiring it here avoids a reverse lock dependency.
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          status: UploadIntentStatus;
          expectedBytes: bigint;
          transferredBytes: bigint;
          leaseExpiresAt: Date;
        }>
      >(Prisma.sql`
        SELECT "id", "status", "expectedBytes", "transferredBytes", "leaseExpiresAt"
        FROM "UploadIntent"
        WHERE "id" = ${input.intentId}
        FOR UPDATE
      `);

      if (rows.length !== 1) {
        throw new PreviewUploadIntentNotFoundError();
      }
      const intent = rows[0];
      if (intent.status !== UploadIntentStatus.ACTIVE) {
        throw new PreviewUploadIntentStateError();
      }
      if (intent.leaseExpiresAt.getTime() <= now.getTime()) {
        throw new PreviewUploadIntentLeaseExpiredError();
      }
      if (input.transferredBytes < intent.transferredBytes) {
        throw new InvalidPreviewUploadIntentError(
          "Progress checkpoints cannot move transferredBytes backwards.",
        );
      }
      if (input.transferredBytes > intent.expectedBytes) {
        throw new InvalidPreviewUploadIntentError(
          "transferredBytes cannot exceed the reserved source size.",
        );
      }

      return tx.uploadIntent.update({
        where: { id: intent.id },
        data: {
          transferredBytes: input.transferredBytes,
          leaseExpiresAt: new Date(now.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS),
          updatedAt: now,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}

/**
 * Expires at most one bounded batch of abandoned ACTIVE intents. The global
 * quota row is locked first, then intents and month ledgers are locked in
 * deterministic order. Repeated or concurrent invocations are safe: only
 * rows still ACTIVE with an elapsed lease can be selected and released.
 *
 * The month ledger retains the last durable progress checkpoint. Bytes that
 * were streamed after the most recent checkpoint cannot be reconstructed
 * after a process crash and are intentionally not guessed.
 */
export async function expireExpiredPreviewUploadIntents(
  client: PrismaClient,
  input: ExpirePreviewUploadIntentsInput = {},
) {
  const now = input.now ?? new Date();
  const limit = input.limit ?? MAX_PREVIEW_UPLOAD_RECOVERY_BATCH_SIZE;
  if (!Number.isFinite(now.getTime())) {
    throw new InvalidPreviewUploadIntentError("A valid timestamp is required.");
  }
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_PREVIEW_UPLOAD_RECOVERY_BATCH_SIZE
  ) {
    throw new InvalidPreviewUploadIntentError(
      `limit must be an integer from 1 to ${MAX_PREVIEW_UPLOAD_RECOVERY_BATCH_SIZE}.`,
    );
  }

  return client.$transaction(
    async (tx) => {
      const quota = await lockProjectQuota(tx);
      const expiredRows = await tx.$queryRaw<
        Array<{
          id: string;
          expectedBytes: bigint;
          transferredBytes: bigint;
          monthKey: string;
        }>
      >(Prisma.sql`
        SELECT "id", "expectedBytes", "transferredBytes", "monthKey"
        FROM "UploadIntent"
        WHERE "status" = ${UploadIntentStatus.ACTIVE}::"UploadIntentStatus"
          AND "leaseExpiresAt" <= ${now}
        ORDER BY "leaseExpiresAt" ASC, "id" ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `);

      if (expiredRows.length === 0) {
        return {
          expiredCount: 0,
          releasedActiveSlots: 0,
          releasedLiveBytes: 0n,
          retainedTransferredBytes: 0n,
          expiredIntentIds: [] as string[],
        };
      }

      const expectedBytesTotal = expiredRows.reduce(
        (total, intent) => total + intent.expectedBytes,
        0n,
      );
      const transferredBytesTotal = expiredRows.reduce(
        (total, intent) => total + intent.transferredBytes,
        0n,
      );
      if (
        quota.activeIntentCount < expiredRows.length ||
        quota.liveBytesReserved < expectedBytesTotal
      ) {
        throw new Error("Project quota ledger is inconsistent with expired UploadIntents.");
      }

      const monthTotals = new Map<
        string,
        { expectedBytes: bigint; transferredBytes: bigint }
      >();
      for (const intent of expiredRows) {
        const current = monthTotals.get(intent.monthKey) ?? {
          expectedBytes: 0n,
          transferredBytes: 0n,
        };
        current.expectedBytes += intent.expectedBytes;
        current.transferredBytes += intent.transferredBytes;
        monthTotals.set(intent.monthKey, current);
      }

      const monthKeys = [...monthTotals.keys()].sort();
      const lockedMonths = new Map<string, MonthRow>();
      for (const monthKey of monthKeys) {
        lockedMonths.set(monthKey, await lockMonthQuota(tx, monthKey, now));
      }
      for (const [monthKey, totals] of monthTotals) {
        const month = lockedMonths.get(monthKey);
        if (!month || month.intakeBytes < totals.expectedBytes) {
          throw new Error("Monthly intake ledger is inconsistent with expired UploadIntents.");
        }
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PreviewUploadQuota"
        SET "activeIntentCount" = "activeIntentCount" - ${expiredRows.length},
            "liveBytesReserved" = "liveBytesReserved" - ${expectedBytesTotal},
            "updatedAt" = ${now}
        WHERE "id" = 'preview'
      `);

      for (const [monthKey, totals] of monthTotals) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "PreviewUploadMonth"
          SET "intakeBytes" = "intakeBytes" - ${totals.expectedBytes} + ${totals.transferredBytes},
              "updatedAt" = ${now}
          WHERE "monthKey" = ${monthKey}
        `);
      }

      const update = await tx.uploadIntent.updateMany({
        where: {
          id: { in: expiredRows.map((intent) => intent.id) },
          status: UploadIntentStatus.ACTIVE,
          leaseExpiresAt: { lte: now },
        },
        data: {
          status: UploadIntentStatus.EXPIRED,
          completedAt: now,
          updatedAt: now,
        },
      });
      if (update.count !== expiredRows.length) {
        throw new Error("The expired UploadIntent batch changed during recovery.");
      }

      return {
        expiredCount: expiredRows.length,
        releasedActiveSlots: expiredRows.length,
        releasedLiveBytes: expectedBytesTotal,
        retainedTransferredBytes: transferredBytesTotal,
        expiredIntentIds: expiredRows.map((intent) => intent.id),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
