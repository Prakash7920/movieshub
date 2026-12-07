import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, beforeEach } from "node:test";
import { PrismaClient, UploadIntentStatus } from "@prisma/client";

import {
  expireExpiredPreviewUploadIntents,
  MAX_PREVIEW_UPLOAD_RECOVERY_BATCH_SIZE,
  PREVIEW_UPLOAD_INTENT_LEASE_MS,
  PreviewUploadIntentLeaseExpiredError,
  recordPreviewUploadIntentProgress,
  reservePreviewUploadIntent,
} from "../../lib/media/preview-upload-quota";

const prisma = new PrismaClient();
const createdUserIds: string[] = [];
const FIXED_NOW = new Date("2026-12-07T06:00:00.000Z");

async function createTestUser(): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `expiry-test-${randomUUID()}@example.invalid`,
      name: "Synthetic expiry test",
    },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function createIntent(expectedBytes = 10n) {
  const userId = await createTestUser();
  return reservePreviewUploadIntent(prisma, {
    userId,
    expectedBytes,
    now: FIXED_NOW,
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

test("new reservations start with a bounded inactivity lease", async () => {
  const intent = await createIntent(10n);

  assert.equal(
    intent.leaseExpiresAt.getTime(),
    FIXED_NOW.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS,
  );
  assert.equal(intent.transferredBytes, 0n);
  assert.equal(intent.status, UploadIntentStatus.ACTIVE);
});

test("progress checkpoints are monotonic and renew the lease", async () => {
  const intent = await createIntent(10n);
  const checkpointAt = new Date(FIXED_NOW.getTime() + 60_000);

  const updated = await recordPreviewUploadIntentProgress(prisma, {
    intentId: intent.id,
    transferredBytes: 4n,
    now: checkpointAt,
  });

  assert.equal(updated.transferredBytes, 4n);
  assert.equal(
    updated.leaseExpiresAt.getTime(),
    checkpointAt.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS,
  );

  await assert.rejects(
    () =>
      recordPreviewUploadIntentProgress(prisma, {
        intentId: intent.id,
        transferredBytes: 3n,
        now: new Date(checkpointAt.getTime() + 1_000),
      }),
    /cannot move transferredBytes backwards/,
  );

  await assert.rejects(
    () =>
      recordPreviewUploadIntentProgress(prisma, {
        intentId: intent.id,
        transferredBytes: 11n,
        now: new Date(checkpointAt.getTime() + 1_000),
      }),
    /cannot exceed the reserved source size/,
  );
});

test("recovery respects the renewed lease and then releases quota using durable progress", async () => {
  const intent = await createIntent(10n);
  const checkpointAt = new Date(FIXED_NOW.getTime() + 5 * 60_000);
  await recordPreviewUploadIntentProgress(prisma, {
    intentId: intent.id,
    transferredBytes: 4n,
    now: checkpointAt,
  });

  const beforeExpiry = new Date(
    checkpointAt.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS - 1,
  );
  const early = await expireExpiredPreviewUploadIntents(prisma, {
    now: beforeExpiry,
  });
  assert.equal(early.expiredCount, 0);

  await assert.rejects(
    () =>
      recordPreviewUploadIntentProgress(prisma, {
        intentId: intent.id,
        transferredBytes: 5n,
        now: new Date(checkpointAt.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS),
      }),
    PreviewUploadIntentLeaseExpiredError,
  );

  const expiredAt = new Date(
    checkpointAt.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS,
  );
  const recovered = await expireExpiredPreviewUploadIntents(prisma, {
    now: expiredAt,
  });
  const [stored, quota, month] = await Promise.all([
    prisma.uploadIntent.findUniqueOrThrow({ where: { id: intent.id } }),
    prisma.previewUploadQuota.findUniqueOrThrow({ where: { id: "preview" } }),
    prisma.previewUploadMonth.findUniqueOrThrow({ where: { monthKey: "2026-12" } }),
  ]);

  assert.equal(recovered.expiredCount, 1);
  assert.equal(recovered.releasedActiveSlots, 1);
  assert.equal(recovered.releasedLiveBytes, 10n);
  assert.equal(recovered.retainedTransferredBytes, 4n);
  assert.deepEqual(recovered.expiredIntentIds, [intent.id]);
  assert.equal(stored.status, UploadIntentStatus.EXPIRED);
  assert.equal(stored.transferredBytes, 4n);
  assert.equal(stored.completedAt?.getTime(), expiredAt.getTime());
  assert.equal(quota.activeIntentCount, 0);
  assert.equal(quota.liveBytesReserved, 0n);
  assert.equal(month.intentCount, 1);
  assert.equal(month.intakeBytes, 4n);

  const retry = await expireExpiredPreviewUploadIntents(prisma, {
    now: expiredAt,
  });
  assert.equal(retry.expiredCount, 0);
  assert.equal(
    (await prisma.previewUploadMonth.findUniqueOrThrow({
      where: { monthKey: "2026-12" },
    })).intakeBytes,
    4n,
  );
});

test("concurrent recovery retries release one reservation exactly once", async () => {
  await createIntent(7n);
  const expiryTime = new Date(
    FIXED_NOW.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS,
  );

  const results = await Promise.all([
    expireExpiredPreviewUploadIntents(prisma, { now: expiryTime }),
    expireExpiredPreviewUploadIntents(prisma, { now: expiryTime }),
  ]);

  assert.deepEqual(
    results.map((result) => result.expiredCount).sort(),
    [0, 1],
  );

  const [quota, month, expiredCount] = await Promise.all([
    prisma.previewUploadQuota.findUniqueOrThrow({ where: { id: "preview" } }),
    prisma.previewUploadMonth.findUniqueOrThrow({ where: { monthKey: "2026-12" } }),
    prisma.uploadIntent.count({ where: { status: UploadIntentStatus.EXPIRED } }),
  ]);
  assert.equal(quota.activeIntentCount, 0);
  assert.equal(quota.liveBytesReserved, 0n);
  assert.equal(month.intentCount, 1);
  assert.equal(month.intakeBytes, 0n);
  assert.equal(expiredCount, 1);
});

test("recovery batches are bounded and drain remaining expired intents on retry", async () => {
  const intents = await Promise.all([
    createIntent(2n),
    createIntent(3n),
  ]);
  const expiryTime = new Date(
    FIXED_NOW.getTime() + PREVIEW_UPLOAD_INTENT_LEASE_MS,
  );

  const first = await expireExpiredPreviewUploadIntents(prisma, {
    now: expiryTime,
    limit: 2,
  });
  const thirdIntent = await createIntent(4n);
  const second = await expireExpiredPreviewUploadIntents(prisma, {
    now: expiryTime,
    limit: 2,
  });
  intents.push(thirdIntent);

  assert.equal(first.expiredCount, 2);
  assert.equal(second.expiredCount, 1);
  assert.equal(
    await prisma.uploadIntent.count({
      where: {
        id: { in: intents.map((intent) => intent.id) },
        status: UploadIntentStatus.EXPIRED,
      },
    }),
    3,
  );
  assert.equal(
    (await prisma.previewUploadQuota.findUniqueOrThrow({
      where: { id: "preview" },
    })).activeIntentCount,
    0,
  );
});

test("recovery rejects unsafe batch sizes", async () => {
  await assert.rejects(
    () => expireExpiredPreviewUploadIntents(prisma, { limit: 0 }),
    /limit must be an integer/,
  );
  await assert.rejects(
    () =>
      expireExpiredPreviewUploadIntents(prisma, {
        limit: MAX_PREVIEW_UPLOAD_RECOVERY_BATCH_SIZE + 1,
      }),
    /limit must be an integer/,
  );
});
