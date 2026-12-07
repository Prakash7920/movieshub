import assert from "node:assert/strict";
import test from "node:test";

import {
  assertDeclaredContentLengthWithinLimit,
  enforceReadableStreamByteLimit,
  InvalidContentLengthError,
  MAX_SOURCE_BYTES,
  UploadTooLargeError,
} from "../../lib/media/stream-limits";

async function collect(stream: ReadableStream<Uint8Array>): Promise<number[]> {
  const reader = stream.getReader();
  const bytes: number[] = [];

  try {
    while (true) {
      const result = await reader.read();
      if (result.done) return bytes;
      bytes.push(...result.value);
    }
  } finally {
    reader.releaseLock();
  }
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

test("the production source cap is exactly 5 GiB", () => {
  assert.equal(MAX_SOURCE_BYTES, 5 * 1024 * 1024 * 1024);
});

test("allows a declared Content-Length at the limit", () => {
  assert.doesNotThrow(() =>
    assertDeclaredContentLengthWithinLimit("5", 5),
  );
});

test("rejects a declared Content-Length above the limit before reading", () => {
  assert.throws(
    () => assertDeclaredContentLengthWithinLimit("6", 5),
    UploadTooLargeError,
  );
});

test("allows a missing Content-Length so streamed counting can enforce the cap", () => {
  assert.doesNotThrow(() =>
    assertDeclaredContentLengthWithinLimit(null, 5),
  );
});

test("rejects malformed or negative Content-Length values", () => {
  for (const value of ["-1", "+5", "5.0", "five", ""]) {
    assert.throws(
      () => assertDeclaredContentLengthWithinLimit(value, 5),
      InvalidContentLengthError,
    );
  }
});

test("forwards a stream whose actual byte count is exactly the limit", async () => {
  const stream = sourceFromChunks([
    new Uint8Array([1, 2]),
    new Uint8Array([3, 4, 5]),
  ]);

  assert.deepEqual(
    await collect(enforceReadableStreamByteLimit(stream, 5)),
    [1, 2, 3, 4, 5],
  );
});

test("rejects actual streamed bytes above the limit and cancels upstream", async () => {
  let cancelled = false;
  const stream = sourceFromChunks(
    [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])],
    () => {
      cancelled = true;
    },
  );

  const bounded = enforceReadableStreamByteLimit(stream, 5);
  const reader = bounded.getReader();
  const received: number[] = [];

  await assert.rejects(async () => {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      received.push(...result.value);
    }
  }, UploadTooLargeError);

  assert.deepEqual(received, [1, 2, 3]);
  assert.equal(cancelled, true);
  reader.releaseLock();
});

test("rejects a single chunk larger than the limit without forwarding it", async () => {
  const stream = sourceFromChunks([new Uint8Array([1, 2, 3, 4, 5, 6])]);
  const reader = enforceReadableStreamByteLimit(stream, 5).getReader();

  await assert.rejects(() => reader.read(), UploadTooLargeError);
  reader.releaseLock();
});

test("allows an empty stream when the configured maximum is zero", async () => {
  const stream = sourceFromChunks([]);
  assert.deepEqual(await collect(enforceReadableStreamByteLimit(stream, 0)), []);
});

test("rejects invalid configured limits", () => {
  const stream = sourceFromChunks([]);
  assert.throws(
    () => enforceReadableStreamByteLimit(stream, -1),
    RangeError,
  );
  assert.throws(
    () => assertDeclaredContentLengthWithinLimit("0", Number.POSITIVE_INFINITY),
    RangeError,
  );
});
