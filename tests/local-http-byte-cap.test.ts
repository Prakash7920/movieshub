import assert from "node:assert/strict";
import { request as httpRequest, type IncomingMessage, type Server } from "node:http";
import { connect } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import {
  createLocalHttpByteCapServer,
  type LocalHttpByteCapResult,
  type LocalHttpByteCapSession,
  type LocalHttpByteCapSink,
} from "./helpers/local-http-byte-cap";

function bytes(length: number): Buffer {
  return Buffer.alloc(length, 9);
}

function memorySink(delayMs = 0) {
  let buffered = Buffer.alloc(0);
  let committed = Buffer.alloc(0);
  let maximumBuffered = 0;
  let writeCalls = 0;
  let abortCalls = 0;
  let commitCalls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  let closed = false;
  const sink: LocalHttpByteCapSink = {
    async write(chunk) {
      writeCalls += 1;
      assert.equal(closed, false);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      buffered = Buffer.concat([buffered, Buffer.from(chunk)]);
      maximumBuffered = Math.max(maximumBuffered, buffered.byteLength);
      inFlight -= 1;
    },
    async commit() {
      assert.equal(closed, false);
      committed = Buffer.from(buffered);
      buffered = Buffer.alloc(0);
      commitCalls += 1;
      closed = true;
    },
    async abort() {
      if (closed) return;
      abortCalls += 1;
      buffered = Buffer.alloc(0);
      closed = true;
    },
  };
  return {
    sink,
    get bufferedBytes() { return buffered.byteLength; },
    get committedBytes() { return committed.byteLength; },
    get maximumBufferedBytes() { return maximumBuffered; },
    get writeCalls() { return writeCalls; },
    get abortCalls() { return abortCalls; },
    get commitCalls() { return commitCalls; },
    get maxInFlightWrites() { return maxInFlight; },
  };
}

async function startServer(resolveSession: (request: IncomingMessage) => LocalHttpByteCapSession) {
  const results: LocalHttpByteCapResult[] = [];
  const clientErrors: string[] = [];
  const server: Server = createLocalHttpByteCapServer({
    resolveSession,
    onResult: (result) => results.push(result),
    onClientError: (error) => clientErrors.push(error.message),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return {
    port: address.port,
    results,
    clientErrors,
    close: async () => {
      if (!server.listening) return;
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    },
  };
}

type ClientResponse = { statusCode: number; body: string };

async function postChunks(port: number, chunks: Buffer[], headers: Record<string, string> = {}): Promise<ClientResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: "127.0.0.1",
      port,
      path: "/__test_only/byte-cap",
      method: "POST",
      headers,
    }, (response) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(Buffer.from(part)));
      response.on("end", () => resolve({
        statusCode: response.statusCode ?? 0,
        body: Buffer.concat(parts).toString("utf8"),
      }));
    });
    req.on("error", reject);
    for (const chunk of chunks) req.write(chunk);
    req.end();
  });
}

async function rawRequest(port: number, wireBytes: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port });
    let response = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(response);
    };

    socket.on("data", (chunk) => { response += chunk.toString("latin1"); });
    socket.on("error", (error) => {
      if (response.length > 0) finish();
      else reject(error);
    });
    socket.on("close", finish);
    socket.setTimeout(2_000, () => socket.destroy(new Error("timed out waiting for raw HTTP response")));
    socket.on("connect", () => socket.end(wireBytes, "latin1"));
  });
}

function rawStatus(response: string): number {
  const match = response.match(/^HTTP\/1\.1 (\d{3}) /m);
  assert.ok(match, `expected an HTTP/1.1 status line, received: ${response}`);
  return Number(match[1]);
}

async function waitForResult(results: LocalHttpByteCapResult[]) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = results.at(-1);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("server did not publish a test result");
}

test("local HTTP ingress harness enforces byte caps on loopback HTTP", async (t) => {
  await t.test("accepts an exact Content-Length request", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(3), bytes(5)], { "content-length": "8" });
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 200);
      assert.equal(result.status, "COMPLETE");
      assert.equal(store.committedBytes, 8);
      assert.equal(store.commitCalls, 1);
      assert.equal(store.abortCalls, 0);
    } finally { await app.close(); }
  });

  await t.test("rejects chunked one-byte overflow without writing beyond the cap", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(5), bytes(4)]);
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 413);
      assert.equal(result.status, "OVERFLOW");
      assert.equal(result.bytesSeen, 9);
      assert.equal(result.bytesWrittenToSink, 8);
      assert.equal(store.maximumBufferedBytes, 8);
      assert.equal(store.committedBytes, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("rejects chunked underflow", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(3), bytes(4)]);
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 400);
      assert.equal(result.status, "UNDERRUN");
      assert.equal(result.bytesSeen, 7);
      assert.equal(store.committedBytes, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("rejects a forged larger Content-Length before sink writes", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(9)], { "content-length": "9" });
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 413);
      assert.equal(result.status, "CONTENT_LENGTH_MISMATCH");
      assert.equal(result.bytesSeen, 0);
      assert.equal(store.maximumBufferedBytes, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("rejects a forged smaller Content-Length before sink writes", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(7)], { "content-length": "7" });
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 413);
      assert.equal(result.status, "CONTENT_LENGTH_MISMATCH");
      assert.equal(result.bytesSeen, 0);
      assert.equal(store.maximumBufferedBytes, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("rejects a reservation above the policy maximum", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 9, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(9)]);
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 413);
      assert.equal(result.status, "POLICY_LIMIT_EXCEEDED");
      assert.equal(result.bytesSeen, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("awaits asynchronous sink writes serially", async () => {
    const store = memorySink(2);
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await postChunks(app.port, [bytes(2), bytes(3), bytes(3)]);
      const result = await waitForResult(app.results);
      assert.equal(response.statusCode, 200);
      assert.equal(result.status, "COMPLETE");
      assert.equal(store.maxInFlightWrites, 1);
      assert.equal(store.committedBytes, 8);
    } finally { await app.close(); }
  });

  await t.test("aborts incomplete sink state when the client disconnects", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      await new Promise<void>((resolve) => {
        const req = httpRequest({
          hostname: "127.0.0.1",
          port: app.port,
          path: "/__test_only/byte-cap",
          method: "POST",
        });
        req.on("error", () => resolve());
        req.write(bytes(3));
        setTimeout(() => {
          req.destroy();
          resolve();
        }, 30);
      });
      const result = await waitForResult(app.results);
      assert.equal(result.status, "CANCELLED");
      assert.equal(result.bytesSeen, 3);
      assert.equal(store.committedBytes, 0);
      assert.equal(store.bufferedBytes, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("isolates concurrent session budgets", async () => {
    const stores = new Map<string, ReturnType<typeof memorySink>>();
    const app = await startServer((request) => {
      if (request.headers["x-test-session"] === "small") {
        const store = memorySink();
        stores.set("small", store);
        return { expectedBytes: 4, policyMaximumBytes: 4, sink: store.sink };
      }
      const store = memorySink();
      stores.set("large", store);
      return { expectedBytes: 6, policyMaximumBytes: 6, sink: store.sink };
    });
    try {
      const [small, large] = await Promise.all([
        postChunks(app.port, [bytes(4)], { "content-length": "4", "x-test-session": "small" }),
        postChunks(app.port, [bytes(3), bytes(4)], { "x-test-session": "large" }),
      ]);
      assert.equal(small.statusCode, 200);
      assert.equal(large.statusCode, 413);
      assert.equal(stores.get("small")?.committedBytes, 4);
      assert.equal(stores.get("small")?.abortCalls, 0);
      assert.equal(stores.get("large")?.maximumBufferedBytes, 6);
      assert.equal(stores.get("large")?.committedBytes, 0);
      assert.equal(stores.get("large")?.abortCalls, 1);
    } finally { await app.close(); }
  });

  await t.test("rejects Expect: 100-continue before asking the client to send an invalid body", async () => {
    const store = memorySink();
    let resolveCalls = 0;
    const app = await startServer(() => {
      resolveCalls += 1;
      return { expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink };
    });
    try {
      const response = await rawRequest(app.port,
        "POST /__test_only/byte-cap HTTP/1.1\r\n" +
        "Host: 127.0.0.1\r\n" +
        "Content-Length: 9\r\n" +
        "Expect: 100-continue\r\n" +
        "Connection: close\r\n\r\n",
      );
      const result = await waitForResult(app.results);
      assert.equal(rawStatus(response), 413);
      assert.doesNotMatch(response, /100 Continue/i);
      assert.equal(result.status, "CONTENT_LENGTH_MISMATCH");
      assert.equal(result.bytesSeen, 0);
      assert.equal(resolveCalls, 1);
      assert.equal(store.writeCalls, 0);
      assert.equal(store.abortCalls, 1);
      assert.equal(store.commitCalls, 0);
    } finally { await app.close(); }
  });

  await t.test("rejects conflicting Content-Length and Transfer-Encoding before request dispatch", async () => {
    const store = memorySink();
    let resolveCalls = 0;
    const app = await startServer(() => {
      resolveCalls += 1;
      return { expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink };
    });
    try {
      const response = await rawRequest(app.port,
        "POST /__test_only/byte-cap HTTP/1.1\r\n" +
        "Host: 127.0.0.1\r\n" +
        "Content-Length: 8\r\n" +
        "Transfer-Encoding: chunked\r\n" +
        "Connection: close\r\n\r\n" +
        "0\r\n\r\n",
      );
      assert.equal(rawStatus(response), 400);
      assert.equal(app.clientErrors.length, 1);
      assert.equal(resolveCalls, 0);
      assert.equal(store.writeCalls, 0);
      assert.equal(store.maximumBufferedBytes, 0);
      assert.equal(store.abortCalls, 0);
      assert.equal(store.commitCalls, 0);
    } finally { await app.close(); }
  });

  await t.test("rejects duplicate Content-Length fields before request dispatch", async () => {
    const store = memorySink();
    let resolveCalls = 0;
    const app = await startServer(() => {
      resolveCalls += 1;
      return { expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink };
    });
    try {
      const response = await rawRequest(app.port,
        "POST /__test_only/byte-cap HTTP/1.1\r\n" +
        "Host: 127.0.0.1\r\n" +
        "Content-Length: 8\r\n" +
        "Content-Length: 8\r\n" +
        "Connection: close\r\n\r\n" +
        "12345678",
      );
      assert.equal(rawStatus(response), 400);
      assert.equal(app.clientErrors.length, 1);
      assert.equal(resolveCalls, 0);
      assert.equal(store.writeCalls, 0);
      assert.equal(store.maximumBufferedBytes, 0);
      assert.equal(store.abortCalls, 0);
      assert.equal(store.commitCalls, 0);
    } finally { await app.close(); }
  });

  await t.test("aborts a truncated raw chunked request exactly once", async () => {
    const store = memorySink();
    const app = await startServer(() => ({ expectedBytes: 8, policyMaximumBytes: 8, sink: store.sink }));
    try {
      const response = await rawRequest(app.port,
        "POST /__test_only/byte-cap HTTP/1.1\r\n" +
        "Host: 127.0.0.1\r\n" +
        "Transfer-Encoding: chunked\r\n" +
        "Connection: close\r\n\r\n" +
        "5\r\nabc",
      );
      const result = await waitForResult(app.results);
      assert.equal(rawStatus(response), 400);
      assert.equal(result.status, "CANCELLED");
      assert.equal(result.bytesSeen, 3);
      assert.equal(result.bytesWrittenToSink, 3);
      assert.equal(store.writeCalls, 1);
      assert.equal(store.committedBytes, 0);
      assert.equal(store.bufferedBytes, 0);
      assert.equal(store.commitCalls, 0);
      assert.equal(store.abortCalls, 1);
    } finally { await app.close(); }
  });
});
