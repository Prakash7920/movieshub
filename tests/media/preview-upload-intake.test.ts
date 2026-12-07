import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, beforeEach } from "node:test";
import { PrismaClient, UploadIntentStatus } from "@prisma/client";

import {
  getPreviewUploadSessionUserId,
  PreviewUploadLengthMismatchError,
  PreviewUploadSinkIncompleteError,
  PreviewUploadUnauthorizedError,
  runPreviewUploadIntake,
} from "../../lib/media/preview-upload-intake";
import { UploadTooLargeError } from "../../lib/media/stream-limits";

const prisma = new PrismaClient();
const createdUserIds: string[] = [];
const FIXED_DECEMBER = new Date("2026-12-07T06:00:00.000Z");

async function createTestUser(isBanned = false): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `intake-test-${randomUUID()}@example.invalid`,
      name: "Synthetic intake test",
      isBanned,
    },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

function sourceFromChunks(
  chunks: Uint8Array[],
  onCancel?: () => void,
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (index >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(chunks[index]);
        index += 1;
      },
      cancel() {
        onCancel?.();
      },
    },
    { highWaterMark: 0 },
  );
}

async function consume(stream: ReadableStream<Uint8Array>): Promise<number> {
  const reader = stream.getReader();
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) return total;
      total += result.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

async function readIntent(intentId: string) {
  return prisma.uploadIntent.findUniqueOrThrow({ where: { id: intentId } });
}

async function assertFailedReservation(
  intentId: string,
  transferredBytes: bigint,
) {
  const [intent, quota, month] = await Promise.all([
    readIntent(intentId),
    prisma.previewUploadQuota.findUniqueOrThrow({ where: { id: "preview" } }),
    prisma.previewUploadMonth.findUniqueOrThrow({ where: { monthKey: "2026-12" } }),
  ]);

  assert.equal(intent.status, UploadIntentStatus.FAILED);
  assert.equal(intent.transferredBytes, transferredBytes);
  assert.equal(quota.activeIntentCount, 0);
  assert.equal(quota.liveBytesReserved, 0n);
  assert.equal(month.intakeBytes, transferredBytes);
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

test("session identity extraction accepts only a non-empty server-session user id", () => {
  assert.equal(getPreviewUploadSessionUserId(null), null);
  assert.equal(getPreviewUploadSessionUserId({}), null);
  assert.equal(getPreviewUploadSessionUserId({ user: { id: "   " } }), null);
  assert.equal(
    getPreviewUploadSessionUserId({ user: { id: " user_123 " } }),
    "user_123",
  );
});

test("rejects missing authentication before creating an UploadIntent", async () => {
  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: null,
        expectedBytes: 3n,
        contentLength: "3",
        source: sourceFromChunks([new Uint8Array([1, 2, 3])]),
        writeSource: async ({ source }) => {
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    PreviewUploadUnauthorizedError,
  );

  assert.equal(await prisma.uploadIntent.count(), 0);
});

test("rejects a banned or deleted session user before reserving quota", async () => {
  const userId = await createTestUser(true);

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 1n,
        contentLength: "1",
        source: sourceFromChunks([new Uint8Array([1])]),
        writeSource: async ({ source }) => {
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    PreviewUploadUnauthorizedError,
  );

  assert.equal(await prisma.uploadIntent.count(), 0);
});

test("rejects a deleted account referenced by an otherwise valid session", async () => {
  const userId = await createTestUser();
  await prisma.user.delete({ where: { id: userId } });

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 1n,
        contentLength: "1",
        source: sourceFromChunks([new Uint8Array([1])]),
        writeSource: async ({ source }) => {
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    PreviewUploadUnauthorizedError,
  );

  assert.equal(await prisma.uploadIntent.count(), 0);
});

test("reserves quota before streaming and finalizes after the sink consumes every byte", async () => {
  const userId = await createTestUser();
  let intentId = "";
  let activeDuringWrite = -1;

  const result = await runPreviewUploadIntake(prisma, {
    session: { user: { id: userId } },
    expectedBytes: 5n,
    contentLength: "5",
    source: sourceFromChunks([
      new Uint8Array([1, 2]),
      new Uint8Array([3, 4, 5]),
    ]),
    writeSource: async ({ intentId: reservedId, expectedBytes, source }) => {
      intentId = reservedId;
      assert.equal(expectedBytes, 5n);
      const quota = await prisma.previewUploadQuota.findUniqueOrThrow({
        where: { id: "preview" },
      });
      activeDuringWrite = quota.activeIntentCount;
      assert.equal(quota.liveBytesReserved, 5n);
      assert.equal(await consume(source), 5);
    },
    now: FIXED_DECEMBER,
  });

  const [intent, quota, month] = await Promise.all([
    readIntent(intentId),
    prisma.previewUploadQuota.findUniqueOrThrow({ where: { id: "preview" } }),
    prisma.previewUploadMonth.findUniqueOrThrow({ where: { monthKey: "2026-12" } }),
  ]);

  assert.equal(result.intentId, intentId);
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.transferredBytes, 5n);
  assert.equal(activeDuringWrite, 1);
  assert.equal(intent.status, UploadIntentStatus.COMPLETED);
  assert.equal(intent.transferredBytes, 5n);
  assert.equal(quota.activeIntentCount, 0);
  assert.equal(quota.liveBytesReserved, 5n);
  assert.equal(month.intentCount, 1);
  assert.equal(month.intakeBytes, 5n);
});

test("rejects Content-Length disagreement before reserving quota", async () => {
  const userId = await createTestUser();

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 5n,
        contentLength: "4",
        source: sourceFromChunks([new Uint8Array([1, 2, 3, 4])]),
        writeSource: async ({ source }) => {
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    PreviewUploadLengthMismatchError,
  );

  assert.equal(await prisma.uploadIntent.count(), 0);
});

test("rejects declared bodies above 5 GiB before reserving quota", async () => {
  const userId = await createTestUser();
  const tooLarge = 5n * 1024n * 1024n * 1024n + 1n;

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: tooLarge,
        contentLength: tooLarge.toString(),
        source: sourceFromChunks([]),
        writeSource: async ({ source }) => {
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    UploadTooLargeError,
  );

  assert.equal(await prisma.uploadIntent.count(), 0);
});

test("stream overflow cancels upstream and finalizes actual bytes as FAILED", async () => {
  const userId = await createTestUser();
  let cancelled = false;
  let intentId = "";

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 5n,
        contentLength: "5",
        source: sourceFromChunks(
          [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])],
          () => {
            cancelled = true;
          },
        ),
        writeSource: async ({ intentId: reservedId, source }) => {
          intentId = reservedId;
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    UploadTooLargeError,
  );

  assert.equal(cancelled, true);
  await assertFailedReservation(intentId, 3n);
});

test("sink failure records consumed bytes and releases active/live reservations", async () => {
  const userId = await createTestUser();
  let intentId = "";

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 5n,
        contentLength: "5",
        source: sourceFromChunks([
          new Uint8Array([1, 2]),
          new Uint8Array([3, 4, 5]),
        ]),
        writeSource: async ({ intentId: reservedId, source }) => {
          intentId = reservedId;
          const reader = source.getReader();
          try {
            const first = await reader.read();
            assert.equal(first.value?.byteLength, 2);
            throw new Error("synthetic sink failure");
          } finally {
            reader.releaseLock();
          }
        },
        now: FIXED_DECEMBER,
      }),
    /synthetic sink failure/,
  );

  await assertFailedReservation(intentId, 2n);
});

test("fails and cancels the source when a sink returns without consuming it", async () => {
  const userId = await createTestUser();
  let cancelled = false;
  let intentId = "";

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 2n,
        contentLength: "2",
        source: sourceFromChunks([new Uint8Array([1, 2])], () => {
          cancelled = true;
        }),
        writeSource: async ({ intentId: reservedId }) => {
          intentId = reservedId;
        },
        now: FIXED_DECEMBER,
      }),
    PreviewUploadSinkIncompleteError,
  );

  assert.equal(cancelled, true);
  await assertFailedReservation(intentId, 0n);
});

test("a short stream is failed rather than recorded as a completed upload", async () => {
  const userId = await createTestUser();
  let intentId = "";

  await assert.rejects(
    () =>
      runPreviewUploadIntake(prisma, {
        session: { user: { id: userId } },
        expectedBytes: 5n,
        contentLength: null,
        source: sourceFromChunks([new Uint8Array([1, 2, 3])]),
        writeSource: async ({ intentId: reservedId, source }) => {
          intentId = reservedId;
          await consume(source);
        },
        now: FIXED_DECEMBER,
      }),
    PreviewUploadLengthMismatchError,
  );

  await assertFailedReservation(intentId, 3n);
});
