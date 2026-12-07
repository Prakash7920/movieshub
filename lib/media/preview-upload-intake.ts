import { PrismaClient, UploadIntentStatus } from "@prisma/client";

import {
  finalizePreviewUploadIntent,
  MAX_PREVIEW_SOURCE_BYTES,
  recordPreviewUploadIntentProgress,
  reservePreviewUploadIntent,
} from "./preview-upload-quota";
import {
  assertDeclaredContentLengthWithinLimit,
  enforceReadableStreamByteLimit,
  MAX_SOURCE_BYTES,
  UploadTooLargeError,
} from "./stream-limits";

export class PreviewUploadUnauthorizedError extends Error {
  readonly code = "PREVIEW_UPLOAD_UNAUTHORIZED";

  constructor() {
    super("An authenticated, active user is required for Preview intake.");
    this.name = "PreviewUploadUnauthorizedError";
  }
}

export class PreviewUploadLengthMismatchError extends Error {
  readonly code = "PREVIEW_UPLOAD_LENGTH_MISMATCH";

  constructor(
    readonly expectedBytes: bigint,
    readonly transferredBytes: bigint,
  ) {
    super("The source byte count does not match the reserved UploadIntent size.");
    this.name = "PreviewUploadLengthMismatchError";
  }
}

export class PreviewUploadSinkIncompleteError extends Error {
  readonly code = "PREVIEW_UPLOAD_SINK_INCOMPLETE";

  constructor() {
    super("The storage adapter returned before consuming the complete source stream.");
    this.name = "PreviewUploadSinkIncompleteError";
  }
}

export class PreviewUploadFinalizationError extends Error {
  readonly code = "PREVIEW_UPLOAD_FINALIZATION_FAILED";

  constructor(
    readonly intakeError: unknown,
    readonly finalizationError: unknown,
  ) {
    super("Preview intake failed and its UploadIntent could not be finalized.");
    this.name = "PreviewUploadFinalizationError";
  }
}

export type PreviewUploadSinkInput = {
  intentId: string;
  expectedBytes: bigint;
  source: ReadableStream<Uint8Array>;
};

export type PreviewUploadIntakeInput = {
  /** A NextAuth server session (or an equivalent trusted session object). */
  session: unknown;
  /** The declared source size used for quota reservation. */
  expectedBytes: bigint;
  /** The HTTP Content-Length header, when present. */
  contentLength?: string | null;
  /** Incoming request body. It is never buffered by this orchestration layer. */
  source: ReadableStream<Uint8Array>;
  /** Provider adapter. It must consume the supplied stream fully before resolving. */
  writeSource: (input: PreviewUploadSinkInput) => Promise<void>;
  now?: Date;
};

export type PreviewUploadIntakeResult = {
  intentId: string;
  status: "COMPLETED";
  transferredBytes: bigint;
};

type ObservedStream = {
  stream: ReadableStream<Uint8Array>;
  readonly bytesRead: number;
  readonly ended: boolean;
  cancel(reason?: unknown): Promise<void>;
};

/**
 * Extracts the user id from a trusted server-side session shape.
 * This helper does not establish authentication by itself; callers must pass
 * the result of a verified server-session lookup, never client-supplied JSON.
 */
export function getPreviewUploadSessionUserId(session: unknown): string | null {
  if (typeof session !== "object" || session === null) return null;

  const user = (session as { user?: unknown }).user;
  if (typeof user !== "object" || user === null) return null;

  const id = (user as { id?: unknown }).id;
  return typeof id === "string" && id.trim().length > 0 ? id.trim() : null;
}

const PROGRESS_CHECKPOINT_BYTES = 1024n * 1024n;
const PROGRESS_CHECKPOINT_INTERVAL_MS = 30_000;

function observeStream(
  source: ReadableStream<Uint8Array>,
  onProgress: (transferredBytes: bigint) => Promise<void>,
): ObservedStream {
  const reader = source.getReader();
  let totalBytes = 0;
  let ended = false;
  let readerReleased = false;
  let lastCheckpointBytes = 0n;
  let lastCheckpointAt = 0;

  const releaseReader = (): void => {
    if (readerReleased) return;
    readerReleased = true;
    try {
      reader.releaseLock();
    } catch {
      // The reader may already have been released by stream finalization.
    }
  };

  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const result = await reader.read();

          if (result.done) {
            ended = true;
            releaseReader();
            controller.close();
            return;
          }

          if (!(result.value instanceof Uint8Array)) {
            throw new TypeError("Preview source stream must emit Uint8Array chunks.");
          }

          totalBytes += result.value.byteLength;
          const currentBytes = BigInt(totalBytes);
          const checkpointAt = Date.now();
          if (
            lastCheckpointBytes === 0n ||
            currentBytes - lastCheckpointBytes >= PROGRESS_CHECKPOINT_BYTES ||
            checkpointAt - lastCheckpointAt >= PROGRESS_CHECKPOINT_INTERVAL_MS
          ) {
            await onProgress(currentBytes);
            lastCheckpointBytes = currentBytes;
            lastCheckpointAt = checkpointAt;
          }
          controller.enqueue(result.value);
        } catch (error) {
          releaseReader();
          controller.error(error);
        }
      },

      async cancel(reason) {
        if (readerReleased) return;
        try {
          await reader.cancel(reason);
        } finally {
          releaseReader();
        }
      },
    },
    { highWaterMark: 0 },
  );

  return {
    stream,
    get bytesRead() {
      return totalBytes;
    },
    get ended() {
      return ended;
    },
    async cancel(reason) {
      if (readerReleased) return;
      try {
        await reader.cancel(reason);
      } finally {
        releaseReader();
      }
    },
  };
}

/**
 * Coordinates the existing project-wide UploadIntent reservation and source
 * byte guard around an injected storage adapter.
 *
 * No storage provider is selected here. The adapter must persist the complete
 * stream and resolve only after it has consumed every byte. The caller must
 * supply a verified NextAuth session. The public upload route remains a
 * separate gate until the storage provider and per-work rights gate are ready.
 */
export async function runPreviewUploadIntake(
  client: PrismaClient,
  input: PreviewUploadIntakeInput,
): Promise<PreviewUploadIntakeResult> {
  const userId = getPreviewUploadSessionUserId(input.session);
  if (!userId) {
    throw new PreviewUploadUnauthorizedError();
  }

  const user = await client.user.findUnique({
    where: { id: userId },
    select: { id: true, isBanned: true },
  });
  if (!user || user.isBanned) {
    throw new PreviewUploadUnauthorizedError();
  }

  if (input.expectedBytes <= 0n) {
    throw new RangeError("expectedBytes must be greater than zero.");
  }
  if (
    input.expectedBytes > MAX_PREVIEW_SOURCE_BYTES ||
    input.expectedBytes > BigInt(MAX_SOURCE_BYTES)
  ) {
    throw new UploadTooLargeError(MAX_SOURCE_BYTES, {
      declaredBytes: input.expectedBytes.toString(),
    });
  }

  const contentLength = input.contentLength ?? null;
  assertDeclaredContentLengthWithinLimit(contentLength, MAX_SOURCE_BYTES);

  if (
    contentLength !== null &&
    BigInt(contentLength.trim()) !== input.expectedBytes
  ) {
    throw new PreviewUploadLengthMismatchError(
      input.expectedBytes,
      BigInt(contentLength.trim()),
    );
  }

  const intent = await reservePreviewUploadIntent(client, {
    userId,
    expectedBytes: input.expectedBytes,
    now: input.now,
  });

  let observed: ObservedStream | null = null;
  let finalized = false;

  try {
    const limited = enforceReadableStreamByteLimit(
      input.source,
      Number(input.expectedBytes),
    );
    observed = observeStream(limited, async (transferredBytes) => {
      await recordPreviewUploadIntentProgress(client, {
        intentId: intent.id,
        transferredBytes,
        now: input.now,
      });
    });

    await input.writeSource({
      intentId: intent.id,
      expectedBytes: input.expectedBytes,
      source: observed.stream,
    });

    if (!observed.ended) {
      throw new PreviewUploadSinkIncompleteError();
    }

    const transferredBytes = BigInt(observed.bytesRead);
    await recordPreviewUploadIntentProgress(client, {
      intentId: intent.id,
      transferredBytes,
      now: input.now,
    });
    if (transferredBytes !== input.expectedBytes) {
      throw new PreviewUploadLengthMismatchError(
        input.expectedBytes,
        transferredBytes,
      );
    }

    await finalizePreviewUploadIntent(client, {
      intentId: intent.id,
      status: UploadIntentStatus.COMPLETED,
      transferredBytes,
      now: input.now,
    });
    finalized = true;

    return {
      intentId: intent.id,
      status: "COMPLETED",
      transferredBytes,
    };
  } catch (intakeError) {
    if (!finalized) {
      try {
        await finalizePreviewUploadIntent(client, {
          intentId: intent.id,
          status: UploadIntentStatus.FAILED,
          transferredBytes: BigInt(observed?.bytesRead ?? 0),
          now: input.now,
        });
        finalized = true;
      } catch (finalizationError) {
        throw new PreviewUploadFinalizationError(
          intakeError,
          finalizationError,
        );
      }
    }

    throw intakeError;
  } finally {
    if (observed && !observed.ended) {
      await observed
        .cancel("Preview intake finished before stream completion")
        .catch(() => {
          // Preserve the original intake or finalization result.
        });
    }
  }
}
