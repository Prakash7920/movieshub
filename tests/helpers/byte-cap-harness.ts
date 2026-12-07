export type ByteCapSink = {
  write(chunk: Uint8Array): Promise<void>;
  commit(): Promise<void>;
  abort(): Promise<void>;
};

export type ByteCapHarnessStatus =
  | "COMPLETE"
  | "POLICY_LIMIT_EXCEEDED"
  | "CONTENT_LENGTH_MISMATCH"
  | "OVERFLOW"
  | "UNDERRUN"
  | "CANCELLED"
  | "STREAM_ERROR";

export type ByteCapHarnessResult = {
  status: ByteCapHarnessStatus;
  expectedBytes: number;
  maximumAcceptedBytes: number;
  bytesSeen: number;
  bytesWrittenToSink: number;
};

export type ByteCapHarnessInput = {
  expectedBytes: number;
  policyMaximumBytes: number;
  contentLength?: number;
  signal?: AbortSignal;
};

/**
 * Deterministic in-process harness for the gateway's byte-counting contract.
 *
 * Test support only: this is not an HTTP server, network proxy, storage
 * adapter, or production upload implementation. It counts bytes delivered by
 * an AsyncIterable and bounds all writes to the supplied test sink.
 */
export async function runByteCapHarness(
  input: ByteCapHarnessInput,
  body: AsyncIterable<Uint8Array>,
  sink: ByteCapSink,
): Promise<ByteCapHarnessResult> {
  if (!Number.isSafeInteger(input.expectedBytes) || input.expectedBytes <= 0) {
    throw new RangeError("expectedBytes must be a positive safe integer");
  }
  if (!Number.isSafeInteger(input.policyMaximumBytes) || input.policyMaximumBytes <= 0) {
    throw new RangeError("policyMaximumBytes must be a positive safe integer");
  }
  if (
    input.contentLength !== undefined &&
    (!Number.isSafeInteger(input.contentLength) || input.contentLength < 0)
  ) {
    throw new RangeError("contentLength must be a non-negative safe integer");
  }

  const maximumAcceptedBytes = Math.min(input.expectedBytes, input.policyMaximumBytes);
  let bytesSeen = 0;
  let bytesWrittenToSink = 0;
  let abortCalled = false;

  const result = (status: ByteCapHarnessStatus): ByteCapHarnessResult => ({
    status,
    expectedBytes: input.expectedBytes,
    maximumAcceptedBytes,
    bytesSeen,
    bytesWrittenToSink,
  });

  const abortOnce = async (): Promise<void> => {
    if (abortCalled) return;
    abortCalled = true;
    await sink.abort();
  };

  try {
    if (input.expectedBytes > input.policyMaximumBytes) {
      await abortOnce();
      return result("POLICY_LIMIT_EXCEEDED");
    }

    // Content-Length is an early consistency check only. Actual chunk counts
    // remain authoritative when the header is absent or the body is deceptive.
    if (input.contentLength !== undefined && input.contentLength !== input.expectedBytes) {
      await abortOnce();
      return result("CONTENT_LENGTH_MISMATCH");
    }

    if (input.signal?.aborted) {
      await abortOnce();
      return result("CANCELLED");
    }

    for await (const chunk of body) {
      if (!(chunk instanceof Uint8Array)) {
        throw new TypeError("stream chunks must be Uint8Array values");
      }

      bytesSeen += chunk.byteLength;
      if (!Number.isSafeInteger(bytesSeen)) {
        throw new RangeError("stream byte count exceeded the safe integer range");
      }

      if (input.signal?.aborted) {
        await abortOnce();
        return result("CANCELLED");
      }

      const remaining = maximumAcceptedBytes - bytesWrittenToSink;
      if (chunk.byteLength > remaining) {
        // Only a bounded prefix may reach the sink; the incomplete sink is
        // then aborted and cannot be committed as a completed object.
        if (remaining > 0) {
          await sink.write(chunk.subarray(0, remaining));
          bytesWrittenToSink += remaining;
        }
        await abortOnce();
        return result("OVERFLOW");
      }

      if (chunk.byteLength > 0) {
        await sink.write(chunk);
        bytesWrittenToSink += chunk.byteLength;
      }
    }

    if (input.signal?.aborted) {
      await abortOnce();
      return result("CANCELLED");
    }

    if (bytesSeen !== input.expectedBytes) {
      await abortOnce();
      return result("UNDERRUN");
    }

    await sink.commit();
    return result("COMPLETE");
  } catch {
    await abortOnce();
    return result("STREAM_ERROR");
  }
}
