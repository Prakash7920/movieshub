import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, beforeEach } from "node:test";
import { PrismaClient, UploadIntentStatus } from "@prisma/client";

import {
  finalizePreviewUploadIntent,
  MAX_ACTIVE_PREVIEW_UPLOAD_INTENTS,
  MAX_PREVIEW_LIVE_SOURCE_BYTES,
  MAX_PREVIEW_MONTHLY_INTAKE_BYTES,
  MAX_PREVIEW_UPLOAD_INTENTS_PER_MONTH,
  MAX_PREVIEW_SOURCE_BYTES,
  PreviewQuotaExceededError,
  reservePreviewUploadIntent,
} from "../../lib/media/preview-upload-quota";

const prisma = new PrismaClient();
const createdUserIds: string[] = [];
const GIB = 1024n * 1024n * 1024n;
const FIVE_GIB = 5n * GIB;
const FIXED_DECEMBER = new Date("2026-12-07T04:00:00.000Z");

async function createTestUser(): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `quota-test-${randomUUID()}@example.invalid`,
      name: "Synthetic quota test",
    },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function reserveAndComplete(
  userId: string,
  expectedBytes: bigint,
  now: Date,
  transferredBytes = expectedBytes,
): Promise<void> {
  const intent = await reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes,
    now,
  });
  await finalizePreviewUploadIntent(prisma, {
    intentId: intent.id,
    status: UploadIntentStatus.COMPLETED,
    transferredBytes,
    now,
  });
}

beforeEach(async () => {
  await prisma.uploadIntent.deleteMany();
  await prisma.previewUploadMonth.deleteMany();
  await prisma.previewUploadQuota.update({
    where: { id: "preview" },
    data: { activeIntentCount: 0, liveBytesReserved: 0n },
  });
});

after(async () => {
  await prisma.uploadIntent.deleteMany();
  await prisma.previewUploadMonth.deleteMany();
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

test("configured Preview quota limits match the approved workload envelope", () => {
  assert.equal(MAX_ACTIVE_PREVIEW_UPLOAD_INTENTS, 2);
  assert.equal(MAX_PREVIEW_UPLOAD_INTENTS_PER_MONTH, 10);
  assert.equal(MAX_PREVIEW_MONTHLY_INTAKE_BYTES, 20n * GIB);
  assert.equal(MAX_PREVIEW_LIVE_SOURCE_BYTES, 50n * GIB);
  assert.equal(MAX_PREVIEW_SOURCE_BYTES, 5n * GIB);
});

test("reserves active slot, monthly intent and byte capacity atomically", async () => {
  const userId = await createTestUser();
  const intent = await reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes: 128n,
    now: FIXED_DECEMBER,
  });

  assert.equal(intent.status, UploadIntentStatus.ACTIVE);
  assert.equal(intent.expectedBytes, 128n);
  assert.equal(intent.monthKey, "2026-12");

  const quota = await prisma.previewUploadQuota.findUniqueOrThrow({
    where: { id: "preview" },
  });
  const month = await prisma.previewUploadMonth.findUniqueOrThrow({
    where: { monthKey: "2026-12" },
  });

  assert.equal(quota.activeIntentCount, 1);
  assert.equal(quota.liveBytesReserved, 128n);
  assert.equal(month.intentCount, 1);
  assert.equal(month.intakeBytes, 128n);
});

test("concurrent reservations cannot exceed two active intents", async () => {
  const userId = await createTestUser();
  const results = await Promise.allSettled(
    Array.from({ length: 3 }, () =>
      reservePreviewUploadIntent(prisma, {
        userId,
        expectedBytes: 1n,
        now: FIXED_DECEMBER,
      }),
    ),
  );

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
  const rejected = results.filter(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof PreviewQuotaExceededError);
  assert.equal(rejected[0].reason.reason, "ACTIVE_INTENTS");

  const quota = await prisma.previewUploadQuota.findUniqueOrThrow({
    where: { id: "preview" },
  });
  assert.equal(quota.activeIntentCount, 2);
});

test("limits a UTC month to ten UploadIntents, including cancelled or completed attempts", async () => {
  const userId = await createTestUser();

  for (let index = 0; index < MAX_PREVIEW_UPLOAD_INTENTS_PER_MONTH; index += 1) {
    await reserveAndComplete(userId, 1n, FIXED_DECEMBER);
  }

  await assert.rejects(
    () =>
      reservePreviewUploadIntent(prisma, {
        userId,
        expectedBytes: 1n,
        now: FIXED_DECEMBER,
      }),
    (error: unknown) =>
      error instanceof PreviewQuotaExceededError &&
      error.reason === "MONTHLY_INTENTS",
  );

  const month = await prisma.previewUploadMonth.findUniqueOrThrow({
    where: { monthKey: "2026-12" },
  });
  assert.equal(month.intentCount, 10);
});

test("limits monthly intake reservations to exactly 20 GiB", async () => {
  const userId = await createTestUser();

  for (let index = 0; index < 4; index += 1) {
    await reserveAndComplete(userId, FIVE_GIB, FIXED_DECEMBER);
  }

  await assert.rejects(
    () =>
      reservePreviewUploadIntent(prisma, {
        userId,
        expectedBytes: 1n,
        now: FIXED_DECEMBER,
      }),
    (error: unknown) =>
      error instanceof PreviewQuotaExceededError &&
      error.reason === "MONTHLY_INTAKE_BYTES",
  );

  const month = await prisma.previewUploadMonth.findUniqueOrThrow({
    where: { monthKey: "2026-12" },
  });
  assert.equal(month.intakeBytes, MAX_PREVIEW_MONTHLY_INTAKE_BYTES);
});

test("limits live source storage to 50 GiB across multiple UTC months", async () => {
  const userId = await createTestUser();
  const months = [
    new Date("2026-12-07T04:00:00.000Z"),
    new Date("2027-01-07T04:00:00.000Z"),
    new Date("2027-02-07T04:00:00.000Z"),
  ];
  const uploadsPerMonth = [4, 4, 2];

  for (let monthIndex = 0; monthIndex < months.length; monthIndex += 1) {
    for (let upload = 0; upload < uploadsPerMonth[monthIndex]; upload += 1) {
      await reserveAndComplete(userId, FIVE_GIB, months[monthIndex]);
    }
  }

  const quota = await prisma.previewUploadQuota.findUniqueOrThrow({
    where: { id: "preview" },
  });
  assert.equal(quota.liveBytesReserved, MAX_PREVIEW_LIVE_SOURCE_BYTES);

  await assert.rejects(
    () =>
      reservePreviewUploadIntent(prisma, {
        userId,
        expectedBytes: 1n,
        now: new Date("2027-02-08T04:00:00.000Z"),
      }),
    (error: unknown) =>
      error instanceof PreviewQuotaExceededError &&
      error.reason === "LIVE_SOURCE_BYTES",
  );
});

test("completion releases unused reservation and retains actual live bytes", async () => {
  const userId = await createTestUser();
  const intent = await reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes: 100n,
    now: FIXED_DECEMBER,
  });

  await finalizePreviewUploadIntent(prisma, {
    intentId: intent.id,
    status: UploadIntentStatus.COMPLETED,
    transferredBytes: 70n,
    now: FIXED_DECEMBER,
  });

  const quota = await prisma.previewUploadQuota.findUniqueOrThrow({
    where: { id: "preview" },
  });
  const month = await prisma.previewUploadMonth.findUniqueOrThrow({
    where: { monthKey: "2026-12" },
  });
  const saved = await prisma.uploadIntent.findUniqueOrThrow({
    where: { id: intent.id },
  });

  assert.equal(quota.activeIntentCount, 0);
  assert.equal(quota.liveBytesReserved, 70n);
  assert.equal(month.intakeBytes, 70n);
  assert.equal(saved.transferredBytes, 70n);
  assert.equal(saved.status, UploadIntentStatus.COMPLETED);
});

test("failed transfer counts actual transferred bytes and releases live capacity", async () => {
  const userId = await createTestUser();
  const intent = await reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes: 100n,
    now: FIXED_DECEMBER,
  });

  await finalizePreviewUploadIntent(prisma, {
    intentId: intent.id,
    status: UploadIntentStatus.FAILED,
    transferredBytes: 40n,
    now: FIXED_DECEMBER,
  });

  const quota = await prisma.previewUploadQuota.findUniqueOrThrow({
    where: { id: "preview" },
  });
  const month = await prisma.previewUploadMonth.findUniqueOrThrow({
    where: { monthKey: "2026-12" },
  });

  assert.equal(quota.activeIntentCount, 0);
  assert.equal(quota.liveBytesReserved, 0n);
  assert.equal(month.intentCount, 1);
  assert.equal(month.intakeBytes, 40n);
});

test("finalization is idempotency-protected and cannot be repeated", async () => {
  const userId = await createTestUser();
  const intent = await reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes: 10n,
    now: FIXED_DECEMBER,
  });

  await finalizePreviewUploadIntent(prisma, {
    intentId: intent.id,
    status: UploadIntentStatus.CANCELLED,
    transferredBytes: 0n,
    now: FIXED_DECEMBER,
  });

  await assert.rejects(
    () =>
      finalizePreviewUploadIntent(prisma, {
        intentId: intent.id,
        status: UploadIntentStatus.COMPLETED,
        transferredBytes: 10n,
        now: FIXED_DECEMBER,
      }),
  );
});

test("rejects single-source sizes above 5 GiB and zero-byte reservations", async () => {
  const userId = await createTestUser();

  await assert.rejects(
    () =>
      reservePreviewUploadIntent(prisma, {
        userId,
        expectedBytes: MAX_PREVIEW_SOURCE_BYTES + 1n,
        now: FIXED_DECEMBER,
      }),
  );

  await assert.rejects(
    () =>
      reservePreviewUploadIntent(prisma, {
        userId,
        expectedBytes: 0n,
        now: FIXED_DECEMBER,
      }),
  );
});

test("uses UTC calendar month boundaries, not the caller's local timezone", async () => {
  const userId = await createTestUser();
  const intent = await reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes: 1n,
    now: new Date("2027-01-01T00:30:00+05:30"),
  });

  assert.equal(intent.monthKey, "2026-12");
});
