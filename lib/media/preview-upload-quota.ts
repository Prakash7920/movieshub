import { Prisma, PrismaClient, UploadIntentStatus } from "@prisma/client";

export const MAX_ACTIVE_PREVIEW_UPLOAD_INTENTS = 2;
export const MAX_PREVIEW_UPLOAD_INTENTS_PER_MONTH = 10;
export const MAX_PREVIEW_MONTHLY_INTAKE_BYTES = 20n * 1024n * 1024n * 1024n;
export const MAX_PREVIEW_LIVE_SOURCE_BYTES = 50n * 1024n * 1024n * 1024n;
export const MAX_PREVIEW_SOURCE_BYTES = 5n * 1024n * 1024n * 1024n;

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
          monthKey: string;
        }>
      >(Prisma.sql`
        SELECT "id", "status", "expectedBytes", "monthKey"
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
