/**
 * Preview source-ingest byte limits.
 *
 * This module is deliberately storage-provider agnostic. It can be placed in
 * front of a future GCS/Mux pipeline, but does not create cloud resources,
 * persist media, or authorize an upload by itself.
 */

export const MAX_SOURCE_BYTES = 5 * 1024 * 1024 * 1024; // 5 GiB (binary)

export class InvalidContentLengthError extends Error {
  readonly code = "INVALID_CONTENT_LENGTH";

  constructor() {
    super("Content-Length must be a non-negative decimal integer.");
    this.name = "InvalidContentLengthError";
  }
}

export class UploadTooLargeError extends Error {
  readonly code = "UPLOAD_TOO_LARGE";
  readonly limitBytes: number;
  readonly observedBytes?: number;
  readonly declaredBytes?: string;

  constructor(
    limitBytes: number,
    details: { observedBytes?: number; declaredBytes?: string } = {},
  ) {
    super(`Source exceeds the configured ${limitBytes}-byte limit.`);
    this.name = "UploadTooLargeError";
    this.limitBytes = limitBytes;
    this.observedBytes = details.observedBytes;
    this.declaredBytes = details.declaredBytes;
  }
}

function assertValidLimit(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a non-negative safe integer.");
  }
}

/**
 * Rejects a declared oversized body before reading it.
 * A missing Content-Length is allowed; the streamed byte counter remains
 * authoritative for chunked or otherwise length-unknown requests.
 */
export function assertDeclaredContentLengthWithinLimit(
  contentLength: string | null,
  maxBytes = MAX_SOURCE_BYTES,
): void {
  assertValidLimit(maxBytes);

  if (contentLength === null) return;

  const normalized = contentLength.trim();
  if (!/^\d+$/.test(normalized)) {
    throw new InvalidContentLengthError();
  }

  if (BigInt(normalized) > BigInt(maxBytes)) {
    throw new UploadTooLargeError(maxBytes, { declaredBytes: normalized });
  }
}

/**
 * Wraps an incoming Web ReadableStream and counts bytes as downstream code
 * consumes it. The chunk that crosses the limit is never forwarded, and the
 * upstream stream is cancelled. This avoids buffering the complete source.
 *
 * Call assertDeclaredContentLengthWithinLimit(request.headers.get("content-length"))
 * first when a request header is available, then pass request.body here.
 */
export function enforceReadableStreamByteLimit(
  source: ReadableStream<Uint8Array>,
  maxBytes = MAX_SOURCE_BYTES,
): ReadableStream<Uint8Array> {
  assertValidLimit(maxBytes);

  const reader = source.getReader();
  let totalBytes = 0;
  let finished = false;

  const releaseReader = (): void => {
    try {
      reader.releaseLock();
    } catch {
      // The lock may already have been released by stream finalization.
    }
  };

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (finished) return;

        try {
          const result = await reader.read();

          if (result.done) {
            finished = true;
            releaseReader();
            controller.close();
            return;
          }

          const chunk = result.value;
          if (!(chunk instanceof Uint8Array)) {
            throw new TypeError("Source stream must emit Uint8Array chunks.");
          }

          const observedBytes = totalBytes + chunk.byteLength;
          if (observedBytes > maxBytes) {
            const error = new UploadTooLargeError(maxBytes, { observedBytes });
            finished = true;
            try {
              await reader.cancel(error);
            } catch {
              // Preserve the size-limit error as the observable failure.
            } finally {
              releaseReader();
            }
            controller.error(error);
            return;
          }

          totalBytes = observedBytes;
          controller.enqueue(chunk);
        } catch (error) {
          if (!finished) {
            finished = true;
            releaseReader();
            controller.error(error);
          }
        }
      },

      async cancel(reason) {
        if (finished) return;
        finished = true;
        try {
          await reader.cancel(reason);
        } finally {
          releaseReader();
        }
      },
    },
    { highWaterMark: 0 },
  );
}
