import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import http from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8787;
const BASE = "http://127.0.0.1:" + PORT;
const ADMIN = "local-proof-admin-token-never-use-in-production";
const PART_BYTES = 64 * 1024 * 1024;
const CHUNK_BYTES = 256 * 1024;
const createdIntentIds = [];
let wrangler;
let wranglerOutput = "";

function adminHeaders(extra = {}) { return Object.assign({ "x-proof-admin": ADMIN }, extra); }

async function adminRequest(method, pathname, body) {
  const response = await fetch(BASE + pathname, {
    method,
    headers: adminHeaders(body === undefined ? {} : { "content-type": "application/json" }),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* retain raw text */ }
  return { status: response.status, data, text };
}

function sha256Repeated(byteLength, fill = 0x5a) {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(CHUNK_BYTES, fill);
  let remaining = byteLength;
  while (remaining > 0) {
    const size = Math.min(CHUNK_BYTES, remaining);
    hash.update(size === CHUNK_BYTES ? chunk : chunk.subarray(0, size));
    remaining -= size;
  }
  return hash.digest("hex");
}

async function createIntent(options = {}) {
  const ownerId = options.ownerId || "creator-a";
  const intentId = options.intentId || ("intent-" + Math.random().toString(36).slice(2, 10));
  const expectedBytes = options.expectedBytes || PART_BYTES;
  const ttlSeconds = options.ttlSeconds === undefined ? 300 : options.ttlSeconds;
  const expectedSha256 = options.expectedSha256 || sha256Repeated(expectedBytes);
  const response = await adminRequest("POST", "/__proof__/intents", {
    ownerId,
    intentId,
    expectedTotalBytes: expectedBytes,
    parts: [{ partNumber: 1, expectedBytes, expectedSha256 }],
    ttlSeconds,
    hashMode: options.hashMode || "baseline",
    ...(options.simulateDigestFailureAfterBytes === undefined
      ? {}
      : { simulateDigestFailureAfterBytes: options.simulateDigestFailureAfterBytes }),
  });
  assert.equal(response.status, 201, response.text);
  createdIntentIds.push(intentId);
  return response.data;
}

async function createPlanIntent(options) {
  const intentId = options.intentId || ("intent-plan-" + Math.random().toString(36).slice(2, 10));
  const response = await adminRequest("POST", "/__proof__/intents", {
    ownerId: options.ownerId || "creator-plan",
    intentId,
    expectedTotalBytes: options.expectedTotalBytes,
    parts: options.parts,
    ttlSeconds: 300,
  });
  assert.equal(response.status, 201, response.text);
  createdIntentIds.push(intentId);
  return response.data;
}

async function readStatus(intentId) {
  const response = await adminRequest("GET", "/__proof__/intents/" + intentId + "/status");
  assert.equal(response.status, 200, response.text);
  return response.data;
}

function httpPutStream(options) {
  const intentId = options.intentId;
  const token = options.token;
  const bytesToSend = options.bytesToSend;
  const contentLength = options.contentLength;
  const abortAfterBytes = options.abortAfterBytes === undefined ? null : options.abortAfterBytes;
  const fillByte = options.fillByte === undefined ? 0x5a : options.fillByte;
  const allowServerReset = options.allowServerReset === true;

  return new Promise((resolve, reject) => {
    let settled = false;
    let responseReceived = false;
    let bodyBytesSent = 0;
    const hash = createHash("sha256");
    const headers = { authorization: "Bearer " + token };
    if (contentLength !== undefined) headers["content-length"] = String(contentLength);

    const request = http.request({
      hostname: "127.0.0.1",
      port: PORT,
      path: "/__proof__/intents/" + intentId + "/parts/1",
      method: "PUT",
      headers,
    }, (response) => {
      responseReceived = true;
      const chunks = [];
      response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      response.on("end", () => {
        if (settled) return;
        settled = true;
        const text = Buffer.concat(chunks).toString("utf8");
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch { /* retain raw text */ }
        resolve({
          status: response.statusCode ?? 0,
          data,
          text,
          bodyBytesSent,
          sentSha256: hash.digest("hex"),
        });
      });
    });

    request.on("error", (error) => {
      if (settled || responseReceived) return;
      settled = true;
      if (abortAfterBytes !== null || allowServerReset) {
        resolve({
          status: 0,
          data: null,
          text: error.message,
          bodyBytesSent,
          aborted: abortAfterBytes !== null,
          reset: allowServerReset,
        });
      } else {
        reject(error);
      }
    });

    const sendBody = async () => {
      let remaining = bytesToSend;
      while (remaining > 0) {
        if (settled || responseReceived || request.destroyed) return;
        const length = Math.min(CHUNK_BYTES, remaining);
        const chunk = Buffer.alloc(length, fillByte);
        hash.update(chunk);
        bodyBytesSent += length;
        remaining -= length;
        if (!request.write(chunk)) await once(request, "drain");
        if (abortAfterBytes !== null && bodyBytesSent >= abortAfterBytes) {
          request.destroy(new Error("intentional client disconnect for proof"));
          return;
        }
      }
      request.end();
    };
    void sendBody().catch(reject);
  });
}

async function waitForStatus(intentId, predicate, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const status = await readStatus(intentId);
    if (predicate(status)) return status;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail("Timed out waiting for intent state: " + intentId);
}

async function waitForServer() {
  let lastError = "";
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(BASE + "/__proof__/health");
      if (response.ok) {
        const data = await response.json();
        assert.equal(data.status, "local-only");
        assert.equal(data.r2Binding, "Miniflare simulation");
        assert.equal(data.nativeDigestStreamAvailable, true,
          "Pinned local Workerd runtime must expose crypto.DigestStream");
        return;
      }
    } catch (error) { lastError = String(error); }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Wrangler local Worker did not become ready: " + lastError + "\n" + wranglerOutput);
}

async function run() {
  const config = await readFile(path.join(HERE, "wrangler.toml"), "utf8");
  const workerSource = await readFile(path.join(HERE, "src/index.ts"), "utf8");
  assert.equal(/^\s*remote\s*=\s*true\b/im.test(config), false, "R2 binding must never be remote");
  for (const forbidden of [".arrayBuffer(", ".blob(", ".text(", "request.arrayBuffer(", "request.blob(", "request.text("]) {
    assert.equal(workerSource.includes(forbidden), false, "Worker must not buffer request data using " + forbidden);
  }
  assert.match(workerSource, /new FixedLengthStream\(/);
  assert.match(workerSource, /pipeThrough\(meter\)/);
  assert.match(workerSource, /\.uploadPart\(/);
  assert.match(workerSource, /async transform\(chunk, controller\)/);
  assert.match(workerSource, /await digestWriter!\.write\(chunk\)/);

  wrangler = spawn(process.execPath, [
    path.join(HERE, "node_modules/wrangler/wrangler-dist/cli.js"),
    "dev", "--local", "--port", String(PORT),
    "--persist-to", ".wrangler/proof-state",
  ], {
    cwd: HERE,
    env: Object.assign({}, process.env, { CI: "1", WRANGLER_SEND_METRICS: "false", NO_UPDATE_NOTIFIER: "1" }),
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  wrangler.stdout.on("data", (chunk) => { wranglerOutput += chunk.toString(); });
  wrangler.stderr.on("data", (chunk) => { wranglerOutput += chunk.toString(); });
  await waitForServer();

  try {
    // The 4 GiB maximum is represented by 64 fixed 64 MiB parts; no source bytes are sent.
    const fullSizeParts = Array.from({ length: 64 }, (_, index) => ({
      partNumber: index + 1,
      expectedBytes: PART_BYTES,
      expectedSha256: sha256Repeated(PART_BYTES, index),
    }));
    const fullSizePlan = await createPlanIntent({
      expectedTotalBytes: 4 * 1024 * 1024 * 1024,
      parts: fullSizeParts,
    });
    assert.equal(fullSizePlan.parts.length, 64);
    assert.equal(fullSizePlan.parts.reduce((sum, part) => sum + part.expectedBytes, 0), 4 * 1024 * 1024 * 1024);
    assert.equal(fullSizePlan.parts[63].expectedBytes, PART_BYTES);

    // A one-byte-smaller source reserves 63 full parts and a 64 MiB - 1 byte final remainder.
    const remainderParts = Array.from({ length: 64 }, (_, index) => ({
      partNumber: index + 1,
      expectedBytes: index === 63 ? PART_BYTES - 1 : PART_BYTES,
      expectedSha256: sha256Repeated(index === 63 ? PART_BYTES - 1 : PART_BYTES, index),
    }));
    const remainderPlan = await createPlanIntent({
      expectedTotalBytes: 4 * 1024 * 1024 * 1024 - 1,
      parts: remainderParts,
    });
    assert.equal(remainderPlan.parts.length, 64);
    assert.equal(remainderPlan.parts[63].expectedBytes, PART_BYTES - 1);
    assert.equal(remainderPlan.parts.reduce((sum, part) => sum + part.expectedBytes, 0), 4 * 1024 * 1024 * 1024 - 1);

    // The server rejects a plan whose declared total differs from its part lengths.
    const invalidTotal = await adminRequest("POST", "/__proof__/intents", {
      ownerId: "creator-plan",
      intentId: "intent-invalid-plan",
      expectedTotalBytes: 4 * 1024 * 1024 * 1024 - 2,
      parts: remainderParts,
      ttlSeconds: 300,
    });
    assert.equal(invalidTotal.status, 400);

    // Wrong owner/intent token is rejected before the R2 uploadPart call.
    const ownerIntent = await createIntent({ ownerId: "creator-a", expectedBytes: 8 * 1024 * 1024 });
    const otherOwnerIntent = await createIntent({ ownerId: "creator-b", expectedBytes: 8 * 1024 * 1024 });
    const wrongOwner = await fetch(BASE + "/__proof__/intents/" + ownerIntent.intentId + "/parts/1", {
      method: "PUT",
      headers: { authorization: "Bearer " + otherOwnerIntent.parts[0].token },
      body: new Uint8Array([1]),
    });
    assert.equal(wrongOwner.status, 403);
    assert.equal((await readStatus(ownerIntent.intentId)).uploadPartCalls, 0);

    // A capability is bound to one server-issued part number.
    const wrongPart = await fetch(BASE + "/__proof__/intents/" + ownerIntent.intentId + "/parts/2", {
      method: "PUT",
      headers: { authorization: "Bearer " + ownerIntent.parts[0].token },
      body: new Uint8Array([1]),
    });
    assert.equal(wrongPart.status, 403);
    assert.equal((await readStatus(ownerIntent.intentId)).uploadPartCalls, 0);

    // Expired capability cannot open a storage operation.
    const expiredIntent = await createIntent({ expectedBytes: 8 * 1024 * 1024, ttlSeconds: 1 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const expired = await fetch(BASE + "/__proof__/intents/" + expiredIntent.intentId + "/parts/1", {
      method: "PUT",
      headers: { authorization: "Bearer " + expiredIntent.parts[0].token },
      body: new Uint8Array([1]),
    });
    assert.equal(expired.status, 410);
    assert.equal((await readStatus(expiredIntent.intentId)).uploadPartCalls, 0);

    // Declared length is an admission hint and may not widen or shrink the reservation.
    const lengthIntent = await createIntent({ expectedBytes: 8 * 1024 * 1024 });
    const wrongLength = await httpPutStream({
      intentId: lengthIntent.intentId,
      token: lengthIntent.parts[0].token,
      bytesToSend: 1,
      contentLength: 1,
    });
    assert.equal(wrongLength.status, 413, wrongLength.text);
    const lengthStatus = await readStatus(lengthIntent.intentId);
    assert.equal(lengthStatus.uploadPartCalls, 0);
    assert.equal(lengthStatus.bytesSeenByPart["1"], undefined);
    assert.equal(lengthStatus.abortCalls, 0);

    // Native DigestStream is verified against a known SHA-256 vector ("abc").
    const knownVectorSha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    const knownVectorIntent = await createIntent({
      expectedBytes: 3,
      expectedSha256: knownVectorSha256,
      hashMode: "native",
    });
    const knownVectorResponse = await fetch(BASE + "/__proof__/intents/" + knownVectorIntent.intentId + "/parts/1", {
      method: "PUT",
      headers: {
        authorization: "Bearer " + knownVectorIntent.parts[0].token,
        "content-length": "3",
      },
      body: new TextEncoder().encode("abc"),
    });
    const knownVectorResult = await knownVectorResponse.json();
    assert.equal(knownVectorResponse.status, 201, JSON.stringify(knownVectorResult));
    assert.equal(knownVectorResult.sha256, knownVectorSha256);
    assert.equal(knownVectorResult.hashMode, "native");

    // Native mode hashes a larger multi-chunk body and matches independent Node SHA-256.
    const nativeExactIntent = await createIntent({
      expectedBytes: 8 * 1024 * 1024,
      hashMode: "native",
    });
    const nativeExactUpload = await httpPutStream({
      intentId: nativeExactIntent.intentId,
      token: nativeExactIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024,
      contentLength: 8 * 1024 * 1024,
    });
    assert.equal(nativeExactUpload.status, 201, nativeExactUpload.text);
    assert.equal(nativeExactUpload.data.hashMode, "native");
    assert.equal(nativeExactUpload.data.sha256, nativeExactUpload.sentSha256);
    assert.equal(nativeExactUpload.data.cpuBenchmark.maxActiveDigestWrites, 1,
      "DigestStream writes must be serialized with a single in-flight write");

    // A native DigestStream write-path failure aborts exactly once and cannot complete.
    const digestFailureIntent = await createIntent({
      expectedBytes: 8 * 1024 * 1024,
      hashMode: "native",
      simulateDigestFailureAfterBytes: 1024 * 1024,
    });
    const digestFailure = await httpPutStream({
      intentId: digestFailureIntent.intentId,
      token: digestFailureIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024,
      contentLength: 8 * 1024 * 1024,
      allowServerReset: true,
    });
    assert.ok(digestFailure.status === 422 || (digestFailure.status === 0 && digestFailure.reset),
      JSON.stringify(digestFailure));
    const digestFailureStatus = await waitForStatus(
      digestFailureIntent.intentId,
      (status) => status.state === "ABORTED",
    );
    assert.equal(digestFailureStatus.abortCalls, 1);
    assert.deepEqual(digestFailureStatus.uploadedParts, []);
    assert.equal(digestFailureStatus.objectExists, false);

    // Native digest mode must abort safely on an over-length stream.
    const nativeOverflowIntent = await createIntent({
      expectedBytes: 8 * 1024 * 1024,
      hashMode: "native",
    });
    const nativeOverflow = await httpPutStream({
      intentId: nativeOverflowIntent.intentId,
      token: nativeOverflowIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024 + 1,
    });
    assert.equal(nativeOverflow.status, 413, nativeOverflow.text);
    const nativeOverflowStatus = await waitForStatus(
      nativeOverflowIntent.intentId,
      (status) => status.state === "ABORTED",
    );
    assert.equal(nativeOverflowStatus.abortCalls, 1);
    assert.deepEqual(nativeOverflowStatus.uploadedParts, []);
    assert.equal(nativeOverflowStatus.objectExists, false);

    // Native digest mode must abort safely on an under-length stream.
    const nativeUnderflowIntent = await createIntent({
      expectedBytes: 8 * 1024 * 1024,
      hashMode: "native",
    });
    const nativeUnderflow = await httpPutStream({
      intentId: nativeUnderflowIntent.intentId,
      token: nativeUnderflowIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024 - 1,
    });
    assert.equal(nativeUnderflow.status, 413, nativeUnderflow.text);
    const nativeUnderflowStatus = await waitForStatus(
      nativeUnderflowIntent.intentId,
      (status) => status.state === "ABORTED",
    );
    assert.equal(nativeUnderflowStatus.abortCalls, 1);
    assert.deepEqual(nativeUnderflowStatus.uploadedParts, []);
    assert.equal(nativeUnderflowStatus.objectExists, false);

    // Native digest writer is aborted on client disconnect; no object may complete.
    const nativeDisconnectIntent = await createIntent({
      expectedBytes: 8 * 1024 * 1024,
      hashMode: "native",
    });
    const nativeDisconnect = await httpPutStream({
      intentId: nativeDisconnectIntent.intentId,
      token: nativeDisconnectIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024,
      abortAfterBytes: 1024 * 1024,
    });
    assert.equal(nativeDisconnect.aborted, true);
    const nativeDisconnectStatus = await waitForStatus(
      nativeDisconnectIntent.intentId,
      (status) => status.state === "ABORTED",
    );
    assert.equal(nativeDisconnectStatus.abortCalls, 1);
    assert.deepEqual(nativeDisconnectStatus.uploadedParts, []);
    assert.equal(nativeDisconnectStatus.objectExists, false);

    // Exact declared Content-Length is admitted and independently metered (JS baseline).
    const fixedLengthIntent = await createIntent({ expectedBytes: 8 * 1024 * 1024, hashMode: "baseline" });
    const fixedLengthUpload = await httpPutStream({
      intentId: fixedLengthIntent.intentId,
      token: fixedLengthIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024,
      contentLength: 8 * 1024 * 1024,
    });
    assert.equal(fixedLengthUpload.status, 201, fixedLengthUpload.text);
    assert.equal(fixedLengthUpload.data.bytesAccepted, 8 * 1024 * 1024);
    assert.equal(fixedLengthUpload.data.sha256, sha256Repeated(8 * 1024 * 1024));

    // Exact 64 MiB request without Content-Length; Node sends chunked transfer.
    const exactIntent = await createIntent();
    const exact = await httpPutStream({
      intentId: exactIntent.intentId,
      token: exactIntent.parts[0].token,
      bytesToSend: PART_BYTES,
    });
    assert.equal(exact.status, 201, exact.text);
    assert.equal(exact.data.bytesAccepted, PART_BYTES);
    assert.ok(exact.data.maximumObservedChunkBytes <= CHUNK_BYTES);
    assert.ok(typeof exact.data.etag === "string" && exact.data.etag.length > 0, "Miniflare must return a provider-issued opaque ETag");
    assert.equal(exact.data.sha256, exact.sentSha256, "Worker-computed streaming SHA-256 should match sent payload");
    assert.equal(exact.data.sha256, sha256Repeated(PART_BYTES));
    const beforeComplete = await readStatus(exactIntent.intentId);
    assert.equal(beforeComplete.state, "RESERVED");
    assert.equal(beforeComplete.objectExists, false);
    assert.deepEqual(beforeComplete.uploadedParts, [1]);

    // Replaying the same successful one-part capability fails closed.
    const replay = await httpPutStream({
      intentId: exactIntent.intentId,
      token: exactIntent.parts[0].token,
      bytesToSend: 1,
    });
    assert.equal(replay.status, 409);
    assert.equal((await readStatus(exactIntent.intentId)).uploadPartCalls, 1);

    // Concurrent replay of a capability is rejected while the first part is in flight.
    const concurrentIntent = await createIntent({ expectedBytes: 8 * 1024 * 1024 });
    const firstUpload = httpPutStream({
      intentId: concurrentIntent.intentId,
      token: concurrentIntent.parts[0].token,
      bytesToSend: 8 * 1024 * 1024,
    });
    await waitForStatus(concurrentIntent.intentId, (status) => status.uploadPartCalls === 1);
    const concurrentReplay = await fetch(BASE + "/__proof__/intents/" + concurrentIntent.intentId + "/parts/1", {
      method: "PUT",
      headers: { authorization: "Bearer " + concurrentIntent.parts[0].token },
      body: new Uint8Array([0x5a]),
    });
    assert.equal(concurrentReplay.status, 409);
    const firstUploadResult = await firstUpload;
    assert.equal(firstUploadResult.status, 201, firstUploadResult.text);
    const concurrentStatus = await readStatus(concurrentIntent.intentId);
    assert.equal(concurrentStatus.uploadPartCalls, 1);
    assert.deepEqual(concurrentStatus.uploadedParts, [1]);

    // Client-supplied ETag cannot replace the provider-issued part checksum.
    const badEtagManifest = await adminRequest("POST", "/__proof__/intents/" + exactIntent.intentId + "/complete", {
      parts: [{ partNumber: 1, etag: "not-the-r2-etag", sha256: exact.data.sha256 }],
    });
    assert.equal(badEtagManifest.status, 409);
    const badHashManifest = await adminRequest("POST", "/__proof__/intents/" + exactIntent.intentId + "/complete", {
      parts: [{ partNumber: 1, etag: exact.data.etag, sha256: "0".repeat(64) }],
    });
    assert.equal(badHashManifest.status, 409);
    assert.equal((await readStatus(exactIntent.intentId)).completeCalls, 0);
    const completed = await adminRequest("POST", "/__proof__/intents/" + exactIntent.intentId + "/complete", {
      parts: [{ partNumber: 1, etag: exact.data.etag, sha256: exact.data.sha256 }],
    });
    assert.equal(completed.status, 200, completed.text);
    assert.equal(completed.data.objectSize, PART_BYTES);
    assert.equal(completed.data.verifiedPartCount, 1);
    assert.equal(completed.data.manifestVerified, true);
    const completeStatus = await readStatus(exactIntent.intentId);
    assert.equal(completeStatus.state, "COMPLETE");
    assert.equal(completeStatus.objectExists, true);
    assert.equal(completeStatus.objectSize, PART_BYTES);

    // One byte over the fixed length must fail, never complete, and abort once.
    const overflowIntent = await createIntent();
    const overflow = await httpPutStream({
      intentId: overflowIntent.intentId,
      token: overflowIntent.parts[0].token,
      bytesToSend: PART_BYTES + 1,
    });
    assert.equal(overflow.status, 413, overflow.text);
    assert.equal(overflow.data.bytesSeen, PART_BYTES + 1);
    const overflowStatus = await waitForStatus(overflowIntent.intentId, (status) => status.state === "ABORTED");
    assert.equal(overflowStatus.abortCalls, 1);
    assert.deepEqual(overflowStatus.uploadedParts, []);
    assert.equal(overflowStatus.objectExists, false);

    // One byte under the fixed length must fail, never complete, and abort once.
    const underflowIntent = await createIntent();
    const underflow = await httpPutStream({
      intentId: underflowIntent.intentId,
      token: underflowIntent.parts[0].token,
      bytesToSend: PART_BYTES - 1,
    });
    assert.equal(underflow.status, 413, underflow.text);
    assert.equal(underflow.data.bytesSeen, PART_BYTES - 1);
    const underflowStatus = await waitForStatus(underflowIntent.intentId, (status) => status.state === "ABORTED");
    assert.equal(underflowStatus.abortCalls, 1);
    assert.deepEqual(underflowStatus.uploadedParts, []);
    assert.equal(underflowStatus.objectExists, false);

    // A client disconnect during a stream triggers one multipart abort.
    const disconnectIntent = await createIntent();
    const disconnect = await httpPutStream({
      intentId: disconnectIntent.intentId,
      token: disconnectIntent.parts[0].token,
      bytesToSend: PART_BYTES,
      abortAfterBytes: 8 * 1024 * 1024,
    });
    assert.equal(disconnect.aborted, true);
    const disconnectStatus = await waitForStatus(disconnectIntent.intentId, (status) => status.state === "ABORTED");
    assert.equal(disconnectStatus.abortCalls, 1);
    assert.deepEqual(disconnectStatus.uploadedParts, []);
    assert.equal(disconnectStatus.objectExists, false);

    // Local-only comparative CPU screen: JS baseline vs native DigestStream.
    // For each size, each mode receives two warm-ups and ten measured runs.
    // Mode order alternates on every iteration and flips for successive sizes.
    const benchmarkSizes = [
      { label: "1 MiB", bytes: 1 * 1024 * 1024 },
      { label: "8 MiB", bytes: 8 * 1024 * 1024 },
      { label: "64 MiB", bytes: 64 * 1024 * 1024 },
    ];
    const benchmarkGroups = [];
    const quantile = (values, fraction) => {
      const sorted = values.slice().sort((a, b) => a - b);
      const position = (sorted.length - 1) * fraction;
      const lower = Math.floor(position);
      const upper = Math.ceil(position);
      return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
    };
    const stats = (values) => ({
      p50: Number(quantile(values, 0.50).toFixed(4)),
      p95: Number(quantile(values, 0.95).toFixed(4)),
      max: Number(Math.max(...values).toFixed(4)),
    });

    for (let sizeIndex = 0; sizeIndex < benchmarkSizes.length; sizeIndex += 1) {
      const size = benchmarkSizes[sizeIndex];
      const measuredByMode = { baseline: [], native: [] };
      for (let iteration = 0; iteration < 24; iteration += 1) {
        const mode = ((iteration + sizeIndex) % 2 === 0) ? "baseline" : "native";
        const intent = await createIntent({ expectedBytes: size.bytes, hashMode: mode });
        const clientStartedAt = performance.now();
        const upload = await httpPutStream({
          intentId: intent.intentId,
          token: intent.parts[0].token,
          bytesToSend: size.bytes,
          contentLength: size.bytes,
        });
        const clientWallMs = performance.now() - clientStartedAt;
        assert.equal(upload.status, 201, size.label + " " + mode + " CPU benchmark upload: " + upload.text);
        assert.equal(upload.data.bytesAccepted, size.bytes);
        assert.equal(upload.data.sha256, upload.sentSha256);
        assert.equal(upload.data.hashMode, mode);
        assert.equal(upload.data.cpuBenchmark.hashMode, mode);
        assert.ok(upload.data.cpuBenchmark.localScreeningEstimateMs >= 0);
        const cleanup = await adminRequest("DELETE", "/__proof__/intents/" + intent.intentId);
        assert.equal(cleanup.status, 200, cleanup.text);
        if (iteration >= 4) {
          measuredByMode[mode].push({
            ...upload.data.cpuBenchmark,
            clientWallMs,
          });
        }
      }
      const summarizeMode = (rows) => ({
        iterations: rows.length,
        localScreeningEstimateMs: stats(rows.map((row) => row.localScreeningEstimateMs)),
        tokenVerificationElapsedMs: stats(rows.map((row) => row.tokenVerificationElapsedMs)),
        byteCounterActiveMs: stats(rows.map((row) => row.byteCounterActiveMs)),
        hashUpdateMs: stats(rows.map((row) => row.hashUpdateMs)),
        digestWriteElapsedMs: stats(rows.map((row) => row.digestWriteElapsedMs)),
        maxActiveDigestWrites: stats(rows.map((row) => row.maxActiveDigestWrites)),
        meterTransformElapsedMs: stats(rows.map((row) => row.meterTransformElapsedMs)),
        digestInitElapsedMs: stats(rows.map((row) => row.digestInitElapsedMs)),
        digestFinalizeElapsedMs: stats(rows.map((row) => row.digestFinalizeElapsedMs)),
        streamElapsedMs: stats(rows.map((row) => row.streamElapsedMs)),
        clientWallMs: stats(rows.map((row) => row.clientWallMs)),
      });
      assert.equal(measuredByMode.baseline.length, 10);
      assert.equal(measuredByMode.native.length, 10);
      benchmarkGroups.push({
        size: size.label,
        baseline: summarizeMode(measuredByMode.baseline),
        native: summarizeMode(measuredByMode.native),
      });
    }
    const cpuBenchmarkReport = {
      mode: "local-miniflare-baseline-vs-native-digeststream",
      warmupsPerModePerSize: 2,
      measuredIterationsPerModePerSize: 10,
      order: "alternating baseline/native order; starting mode flips by size",
      thresholdsMs: { screeningTarget: 8, workersFreeDocumentedCpuLimit: 10 },
      note: "Not Cloudflare CPU telemetry. The native digest write timing includes stream-writer scheduling/backpressure; it is a local comparative elapsed-time proxy, not pure CPU. No remote Cloudflare endpoint is used.",
      groups: benchmarkGroups,
    };
    console.log("CPU_BENCHMARK_REPORT=" + JSON.stringify(cpuBenchmarkReport));

    console.log(JSON.stringify({
      status: "PASS",
      tests: [
        "wrong owner/intent token rejected before R2 part write",
        "capability bound to one part number",
        "expired part capability rejected",
        "forged Content-Length rejected before R2 part write",
        "exact Content-Length admitted with actual-byte metering",
        "4 GiB plan admitted as 64 exact 64 MiB parts without transferring source bytes",
        "4 GiB - 1 byte plan admitted with exact final-part remainder",
        "part-plan total mismatch rejected before multipart creation",
        "exact 64 MiB chunked stream accepted",
        "R2 provider ETag retained as opaque and bound to completion manifest",
        "Worker-computed streaming SHA-256 matched sent bytes",
        "completion manifest rejected substituted SHA-256",
        "completion manifest rejected substituted ETag",
        "completed object HEAD size matched reservation",
        "replayed part capability rejected",
        "concurrent same-part capability replay rejected while original write is in flight",
        "64 MiB + 1 byte rejected and multipart aborted once",
        "64 MiB - 1 byte rejected and multipart aborted once",
        "client disconnect aborted multipart once",
        "Worker source contains no whole-request buffering calls",
        "Wrangler config contains no remote R2 binding",
        "native crypto.DigestStream SHA-256 matches the known abc vector",
        "native DigestStream SHA-256 matches independent Node hash for an 8 MiB multi-chunk body",
        "simulated native digest writer failure aborts multipart exactly once",
        "native DigestStream overrun aborts multipart exactly once",
        "native DigestStream underrun aborts multipart exactly once",
        "native DigestStream client disconnect aborts multipart exactly once",
        "baseline and native DigestStream benchmarks each include two warm-ups and ten measured samples per size",
      ],
      partBytes: PART_BYTES,
      chunkBytes: CHUNK_BYTES,
      createdIntents: createdIntentIds.length,
    }, null, 2));
  } finally {
    for (const intentId of createdIntentIds) {
      try { await adminRequest("DELETE", "/__proof__/intents/" + intentId); } catch { /* best-effort local cleanup */ }
    }
    if (wrangler && !wrangler.killed) {
      try { process.kill(-wrangler.pid, "SIGTERM"); } catch { wrangler.kill("SIGTERM"); }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        wrangler.once("close", () => { clearTimeout(timer); resolve(); });
      });
    }
  }
}

run().catch((error) => {
  console.error(error);
  console.error(wranglerOutput);
  process.exitCode = 1;
});
