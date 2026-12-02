import { createServer, type IncomingMessage, type Server } from "node:http";

export type LocalHttpByteCapSink = {
  write(chunk: Uint8Array): Promise<void>;
  commit(): Promise<void>;
  abort(): Promise<void>;
};

export type LocalHttpByteCapResult = {
  status: "COMPLETE" | "POLICY_LIMIT_EXCEEDED" | "CONTENT_LENGTH_MISMATCH" | "OVERFLOW" | "UNDERRUN" | "CANCELLED" | "STREAM_ERROR";
  expectedBytes: number;
  maximumAcceptedBytes: number;
  bytesSeen: number;
  bytesWrittenToSink: number;
};

export type LocalHttpByteCapSession = {
  expectedBytes: number;
  policyMaximumBytes: number;
  sink: LocalHttpByteCapSink;
};

export function createLocalHttpByteCapServer(options: {
  resolveSession: (request: IncomingMessage) => LocalHttpByteCapSession;
  onResult?: (result: LocalHttpByteCapResult) => void;
}): Server {
  return createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/__test_only/byte-cap") {
      response.writeHead(404, { connection: "close" }).end();
      return;
    }

    void (async () => {
      const session = options.resolveSession(request);
      const expectedBytes = session.expectedBytes;
      const maximumAcceptedBytes = Math.min(expectedBytes, session.policyMaximumBytes);
      const sink = session.sink;
      let bytesSeen = 0;
      let bytesWrittenToSink = 0;
      let abortCalled = false;

      const result = (status: LocalHttpByteCapResult["status"]): LocalHttpByteCapResult => ({
        status, expectedBytes, maximumAcceptedBytes, bytesSeen, bytesWrittenToSink,
      });

      const abortOnce = async (): Promise<void> => {
        if (abortCalled) return;
        abortCalled = true;
        await sink.abort();
      };

      const finish = (status: LocalHttpByteCapResult["status"], httpStatus: number): void => {
        const finalResult = result(status);
        options.onResult?.(finalResult);
        response.shouldKeepAlive = false;
        if (!response.destroyed && !response.headersSent) {
          response.writeHead(httpStatus, {
            "content-type": "application/json",
            connection: "close",
            "cache-control": "no-store",
          });
          response.end(JSON.stringify(finalResult));
        }
      };

      try {
        if (
          !Number.isSafeInteger(expectedBytes) ||
          expectedBytes <= 0 ||
          !Number.isSafeInteger(session.policyMaximumBytes) ||
          session.policyMaximumBytes <= 0 ||
          expectedBytes > session.policyMaximumBytes
        ) {
          await abortOnce();
          finish("POLICY_LIMIT_EXCEEDED", 413);
          return;
        }

        const rawLength = request.headers["content-length"];
        if (rawLength !== undefined) {
          const parsedLength = Number(rawLength);
          if (!Number.isSafeInteger(parsedLength) || parsedLength !== expectedBytes) {
            await abortOnce();
            finish("CONTENT_LENGTH_MISMATCH", 413);
            return;
          }
        }

        for await (const rawChunk of request) {
          if (!(rawChunk instanceof Uint8Array)) {
            throw new TypeError("HTTP request stream yielded a non-byte chunk");
          }
          const chunk = rawChunk;
          bytesSeen += chunk.byteLength;
          if (!Number.isSafeInteger(bytesSeen)) throw new RangeError("request byte counter exceeded safe integer range");

          const remaining = maximumAcceptedBytes - bytesWrittenToSink;
          if (chunk.byteLength > remaining) {
            if (remaining > 0) {
              await sink.write(chunk.subarray(0, remaining));
              bytesWrittenToSink += remaining;
            }
            await abortOnce();
            finish("OVERFLOW", 413);
            return;
          }

          if (chunk.byteLength > 0) {
            // Await each sink write so the request reader does not advance
            // while the test sink is applying backpressure.
            await sink.write(chunk);
            bytesWrittenToSink += chunk.byteLength;
          }
        }

        if (request.aborted) {
          await abortOnce();
          finish("CANCELLED", 499);
          return;
        }
        if (bytesSeen !== expectedBytes) {
          await abortOnce();
          finish("UNDERRUN", 400);
          return;
        }

        await sink.commit();
        finish("COMPLETE", 200);
      } catch {
        await abortOnce();
        finish(request.aborted ? "CANCELLED" : "STREAM_ERROR", 400);
      }
    })();
  });
}
