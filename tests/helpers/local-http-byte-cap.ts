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
  onClientError?: (error: Error) => void;
}): Server {
  const handleRequest = (request: IncomingMessage, response: import("node:http").ServerResponse, expectContinue = false): void => {
    if (request.method !== "POST" || request.url !== "/__test_only/byte-cap") {
      response.writeHead(404, { connection: "close" }).end();
      return;
    }

    void (async () => {
      let session: LocalHttpByteCapSession;
      try {
        session = options.resolveSession(request);
      } catch {
        response.writeHead(500, { connection: "close", "cache-control": "no-store" }).end();
        return;
      }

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

        // Node emits checkContinue instead of request for Expect: 100-continue.
        // Do not invite the client to send a body until the reservation and
        // declared length have both passed the same admission checks.
        if (expectContinue) response.writeContinue();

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
  };

  const server = createServer((request, response) => handleRequest(request, response));
  server.on("checkContinue", (request, response) => handleRequest(request, response, true));
  server.on("clientError", (error, socket) => {
    options.onClientError?.(error);
    // Registering clientError suppresses Node's implicit parser-error response,
    // so this test-only server sends a deterministic 400 and closes the socket.
    if (!socket.destroyed && socket.writable) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    }
  });
  return server;
}
