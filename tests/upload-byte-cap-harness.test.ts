import assert from "node:assert/strict";
import { test } from "node:test";
import { runByteCapHarness, type ByteCapSink } from "./helpers/byte-cap-harness";

function bytes(length: number): Uint8Array {
  return new Uint8Array(length).fill(7);
}

async function* body(...chunks: number[]): AsyncGenerator<Uint8Array> {
  for (const length of chunks) yield bytes(length);
}

function memorySink(): {
  sink: ByteCapSink;
  get bufferedBytes(): number;
  get committedBytes(): number;
  get maximumBufferedBytes(): number;
  get abortCalls(): number;
  get commitCalls(): number;
} {
  let buffered = new Uint8Array(0);
  let committed = new Uint8Array(0);
  let maximumBuffered = 0;
  let aborts = 0;
  let commits = 0;
  let closed = false;

  return {
    sink: {
      async write(chunk) {
        assert.equal(closed, false, "sink must not accept writes after close");
        const next = new Uint8Array(buffered.byteLength + chunk.byteLength);
        next.set(buffered);
        next.set(chunk, buffered.byteLength);
        buffered = next;
        maximumBuffered = Math.max(maximumBuffered, buffered.byteLength);
      },
      async commit() {
        assert.equal(closed, false, "sink must not commit after close");
        committed = buffered.slice();
        buffered = new Uint8Array(0);
        commits += 1;
        closed = true;
      },
      async abort() {
        if (closed) return;
        aborts += 1;
        buffered = new Uint8Array(0);
        closed = true;
      },
    },
    get bufferedBytes() {
      return buffered.byteLength;
    },
    get committedBytes() {
      return committed.byteLength;
    },
    get maximumBufferedBytes() {
      return maximumBuffered;
    },
    get abortCalls() {
      return aborts;
    },
    get commitCalls() {
      return commits;
    },
  };
}

test("local byte-cap harness enforces the server-reserved byte ceiling", async (t) => {
  await t.test("accepts the exact boundary and commits exactly once", async () => {
    const storage = memorySink();
    const result = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 8, contentLength: 8 },
      body(3, 2, 3),
      storage.sink,
    );

    assert.equal(result.status, "COMPLETE");
    assert.equal(result.bytesSeen, 8);
    assert.equal(result.bytesWrittenToSink, 8);
    assert.equal(storage.committedBytes, 8);
    assert.equal(storage.commitCalls, 1);
    assert.equal(storage.abortCalls, 0);
    assert.ok(storage.maximumBufferedBytes <= 8);
  });

  await t.test("rejects a one-byte overflow and never sends more than the cap to the sink", async () => {
    const storage = memorySink();
    const result = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 8 },
      body(5, 4),
      storage.sink,
    );

    assert.equal(result.status, "OVERFLOW");
    assert.equal(result.bytesSeen, 9);
    assert.equal(result.bytesWrittenToSink, 8);
    assert.equal(storage.maximumBufferedBytes, 8);
    assert.equal(storage.bufferedBytes, 0);
    assert.equal(storage.committedBytes, 0);
    assert.equal(storage.abortCalls, 1);
    assert.equal(storage.commitCalls, 0);
  });

  await t.test("rejects an underflow and aborts the incomplete sink", async () => {
    const storage = memorySink();
    const result = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 16, contentLength: 8 },
      body(3, 4),
      storage.sink,
    );

    assert.equal(result.status, "UNDERRUN");
    assert.equal(result.bytesSeen, 7);
    assert.equal(storage.bufferedBytes, 0);
    assert.equal(storage.committedBytes, 0);
    assert.equal(storage.abortCalls, 1);
  });

  await t.test("rejects a declared size above policy maximum before reading the body", async () => {
    const storage = memorySink();
    let bodyStarted = false;
    async function* unreadBody() {
      bodyStarted = true;
      yield bytes(1);
    }
    const result = await runByteCapHarness(
      { expectedBytes: 9, policyMaximumBytes: 8 },
      unreadBody(),
      storage.sink,
    );

    assert.equal(result.status, "POLICY_LIMIT_EXCEEDED");
    assert.equal(bodyStarted, false);
    assert.equal(storage.abortCalls, 1);
    assert.equal(storage.maximumBufferedBytes, 0);
  });

  await t.test("rejects smaller or larger Content-Length before consuming the body", async () => {
    for (const contentLength of [7, 9]) {
      const storage = memorySink();
      let bodyStarted = false;
      async function* unreadBody() {
        bodyStarted = true;
        yield bytes(8);
      }

      const result = await runByteCapHarness(
        { expectedBytes: 8, policyMaximumBytes: 8, contentLength },
        unreadBody(),
        storage.sink,
      );

      assert.equal(result.status, "CONTENT_LENGTH_MISMATCH");
      assert.equal(bodyStarted, false);
      assert.equal(storage.maximumBufferedBytes, 0);
      assert.equal(storage.abortCalls, 1);
    }
  });

  await t.test("counts actual chunks when Content-Length is absent", async () => {
    const exactStorage = memorySink();
    const exact = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 8 },
      body(2, 2, 4),
      exactStorage.sink,
    );
    assert.equal(exact.status, "COMPLETE");

    const overflowStorage = memorySink();
    const overflow = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 8 },
      body(2, 7),
      overflowStorage.sink,
    );
    assert.equal(overflow.status, "OVERFLOW");
    assert.equal(overflowStorage.maximumBufferedBytes, 8);
    assert.equal(overflowStorage.committedBytes, 0);
    assert.equal(overflowStorage.abortCalls, 1);
  });

  await t.test("aborts once when the caller cancels between stream chunks", async () => {
    const storage = memorySink();
    const controller = new AbortController();
    async function* cancelledBody() {
      controller.abort();
      yield bytes(4);
    }
    const result = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 8, signal: controller.signal },
      cancelledBody(),
      storage.sink,
    );

    assert.equal(result.status, "CANCELLED");
    assert.equal(result.bytesSeen, 4);
    assert.equal(result.bytesWrittenToSink, 0);
    assert.equal(storage.bufferedBytes, 0);
    assert.equal(storage.committedBytes, 0);
    assert.equal(storage.abortCalls, 1);
  });

  await t.test("aborts once when the source disconnects after a partial chunk", async () => {
    const storage = memorySink();
    async function* disconnectedBody() {
      yield bytes(3);
      throw new Error("synthetic client disconnect");
    }
    const result = await runByteCapHarness(
      { expectedBytes: 8, policyMaximumBytes: 8 },
      disconnectedBody(),
      storage.sink,
    );

    assert.equal(result.status, "STREAM_ERROR");
    assert.equal(result.bytesSeen, 3);
    assert.equal(storage.bufferedBytes, 0);
    assert.equal(storage.committedBytes, 0);
    assert.equal(storage.abortCalls, 1);
  });

  await t.test("keeps independent budgets isolated across concurrent sessions", async () => {
    const firstStorage = memorySink();
    const secondStorage = memorySink();
    const [first, second] = await Promise.all([
      runByteCapHarness(
        { expectedBytes: 4, policyMaximumBytes: 4 },
        body(2, 2),
        firstStorage.sink,
      ),
      runByteCapHarness(
        { expectedBytes: 6, policyMaximumBytes: 6 },
        body(3, 4),
        secondStorage.sink,
      ),
    ]);

    assert.equal(first.status, "COMPLETE");
    assert.equal(second.status, "OVERFLOW");
    assert.equal(firstStorage.committedBytes, 4);
    assert.equal(firstStorage.abortCalls, 0);
    assert.equal(secondStorage.maximumBufferedBytes, 6);
    assert.equal(secondStorage.committedBytes, 0);
    assert.equal(secondStorage.abortCalls, 1);
  });
});
