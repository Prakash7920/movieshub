import { sha256 } from "@noble/hashes/sha2.js";
interface Env {
  BUCKET: R2Bucket;
  PROOF_LOCAL_ONLY: string;
  PROOF_ADMIN_TOKEN: string;
  PROOF_SIGNING_SECRET: string;
}

type LocalHashMode = "baseline" | "native";
type NativeDigestStreamLike = WritableStream<Uint8Array> & { readonly digest: Promise<ArrayBuffer> };
type NativeDigestStreamConstructor = new (algorithm: string) => NativeDigestStreamLike;

function getNativeDigestStreamConstructor(): NativeDigestStreamConstructor | null {
  const candidate = (crypto as unknown as { DigestStream?: NativeDigestStreamConstructor }).DigestStream;
  return typeof candidate === "function" ? candidate : null;
}

interface PartPlan { partNumber: number; expectedBytes: number; expectedSha256: string }
interface SignedPartClaims {
  ownerId: string;
  intentId: string;
  uploadId: string;
  partNumber: number;
  expectedBytes: number;
  expectedSha256: string;
  expiresAt: number;
  nonce: string;
}
interface ProofIntent {
  ownerId: string;
  intentId: string;
  key: string;
  uploadId: string;
  expectedTotalBytes: number;
  expiresAt: number;
  hashMode: LocalHashMode;
  simulateDigestFailureAfterBytes: number | null;
  partPlan: PartPlan[];
  uploadedParts: Map<number, R2UploadedPart>;
  usedPartNumbers: Set<number>;
  inFlightPartNumbers: Set<number>;
  bytesSeenByPart: Map<number, number>;
  maxChunkBytesByPart: Map<number, number>;
  sha256ByPart: Map<number, string>;
  uploadPartCalls: number;
  abortCalls: number;
  abortCalled: boolean;
  completeCalls: number;
  state: "RESERVED" | "ABORTED" | "COMPLETE" | "CLEANED";
}

const encoder = new TextEncoder();
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
const intents = new Map<string, ProofIntent>();
const MAX_PART_BYTES = 64 * 1024 * 1024;
const MAX_SOURCE_BYTES = 4 * 1024 * 1024 * 1024;

function toHex(bytes: Uint8Array): string { return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""); }

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}
function adminAuthorized(request: Request, env: Env): boolean {
  return request.headers.get("x-proof-admin") === env.PROOF_ADMIN_TOKEN;
}
function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}
async function signingKey(secret: string, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", toArrayBuffer(encoder.encode(secret)), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}
async function issuePartToken(claims: SignedPartClaims, env: Env): Promise<string> {
  const encodedPayload = base64UrlEncode(encoder.encode(JSON.stringify(claims)));
  const key = await signingKey(env.PROOF_SIGNING_SECRET, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, toArrayBuffer(encoder.encode(encodedPayload)));
  return encodedPayload + "." + base64UrlEncode(new Uint8Array(signature));
}
async function verifyPartToken(token: string, env: Env): Promise<SignedPartClaims | null> {
  const segments = token.split(".");
  if (segments.length !== 2 || !segments[0] || !segments[1]) return null;
  try {
    const key = await signingKey(env.PROOF_SIGNING_SECRET, "verify");
    const valid = await crypto.subtle.verify("HMAC", key, toArrayBuffer(base64UrlDecode(segments[1])), toArrayBuffer(encoder.encode(segments[0])));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(segments[0]))) as SignedPartClaims;
    if (typeof payload.ownerId !== "string" || typeof payload.intentId !== "string" ||
        typeof payload.uploadId !== "string" || !Number.isSafeInteger(payload.partNumber) ||
        !Number.isSafeInteger(payload.expectedBytes) || !Number.isSafeInteger(payload.expiresAt) ||
        typeof payload.nonce !== "string") return null;
    return payload;
  } catch { return null; }
}
function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  return header?.startsWith("Bearer ") ? header.slice(7) : null;
}
function parseContentLength(request: Request): { present: false } | { present: true; value: number | null } {
  const header = request.headers.get("content-length");
  if (header === null) return { present: false };
  if (!/^\d+$/.test(header)) return { present: true, value: null };
  const value = Number(header);
  return { present: true, value: Number.isSafeInteger(value) ? value : null };
}
async function abortIntent(intent: ProofIntent, env: Env): Promise<void> {
  if (intent.abortCalled || intent.state !== "RESERVED") return;
  intent.abortCalled = true;
  intent.abortCalls += 1;
  try { await env.BUCKET.resumeMultipartUpload(intent.key, intent.uploadId).abort(); }
  catch { /* An already-finished provider upload is a bounded no-op here. */ }
  finally { intent.state = "ABORTED"; }
}

async function createIntent(request: Request, env: Env): Promise<Response> {
  if (!adminAuthorized(request, env)) return json({ error: "FORBIDDEN" }, 403);
  let body: { ownerId?: unknown; intentId?: unknown; expectedTotalBytes?: unknown; parts?: unknown; ttlSeconds?: unknown; hashMode?: unknown; simulateDigestFailureAfterBytes?: unknown };
  try { body = await request.json() as typeof body; }
  catch { return json({ error: "INVALID_JSON" }, 400); }
  const { ownerId, intentId, expectedTotalBytes, parts: rawParts } = body;
  const ttlSeconds = body.ttlSeconds ?? 300;
  const hashMode = body.hashMode ?? "baseline";
  const simulateDigestFailureAfterBytes = body.simulateDigestFailureAfterBytes ?? null;
  if ((hashMode !== "baseline" && hashMode !== "native") ||
      (simulateDigestFailureAfterBytes !== null &&
        (!Number.isSafeInteger(simulateDigestFailureAfterBytes) ||
          (simulateDigestFailureAfterBytes as number) < 1 ||
          (simulateDigestFailureAfterBytes as number) >= (expectedTotalBytes as number)))) {
    return json({ error: "INVALID_LOCAL_PROOF_OPTIONS" }, 400);
  }
  if (typeof ownerId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(ownerId) ||
      typeof intentId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(intentId) ||
      !Number.isSafeInteger(expectedTotalBytes) || (expectedTotalBytes as number) <= 0 ||
      (expectedTotalBytes as number) > MAX_SOURCE_BYTES || !Array.isArray(rawParts) ||
      rawParts.length < 1 || rawParts.length > 64 || !Number.isInteger(ttlSeconds) || (ttlSeconds as number) < 1 || (ttlSeconds as number) > 3600) {
    return json({ error: "INVALID_INTENT_PLAN" }, 400);
  }
  if (intents.has(intentId)) return json({ error: "INTENT_ALREADY_EXISTS" }, 409);
  const partPlan: PartPlan[] = [];
  let total = 0;
  for (let index = 0; index < rawParts.length; index += 1) {
    const item = rawParts[index] as Record<string, unknown>;
    if (!item || item.partNumber !== index + 1 ||  !Number.isSafeInteger(item.expectedBytes) ||
        (item.expectedBytes as number) <= 0 ||
        typeof item.expectedSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(item.expectedSha256) || (item.expectedBytes as number) > MAX_PART_BYTES) {
      return json({ error: "INVALID_PART_PLAN" }, 400);
    }
    partPlan.push({ partNumber: index + 1, expectedBytes: item.expectedBytes as number, expectedSha256: item.expectedSha256 as string });
    total += item.expectedBytes as number;
  }
  if (total !== expectedTotalBytes) return json({ error: "PART_PLAN_TOTAL_MISMATCH" }, 400);

  const key = "proof/" + intentId + "/source";
  const multipart = await env.BUCKET.createMultipartUpload(key);
  const expiresAt = Date.now() + (ttlSeconds as number) * 1000;
  const intent: ProofIntent = {
    ownerId, intentId, key, uploadId: multipart.uploadId,
    expectedTotalBytes: expectedTotalBytes as number, expiresAt, hashMode: hashMode as LocalHashMode,
    simulateDigestFailureAfterBytes: simulateDigestFailureAfterBytes as number | null, partPlan,
    uploadedParts: new Map(), usedPartNumbers: new Set(), inFlightPartNumbers: new Set(), bytesSeenByPart: new Map(),
    maxChunkBytesByPart: new Map(), sha256ByPart: new Map(), uploadPartCalls: 0, abortCalls: 0,
    abortCalled: false, completeCalls: 0, state: "RESERVED",
  };
  intents.set(intentId, intent);
  const tokens: Record<string, string> = {};
  for (const part of partPlan) {
    tokens[String(part.partNumber)] = await issuePartToken({
      ownerId, intentId, uploadId: multipart.uploadId, partNumber: part.partNumber,
      expectedBytes: part.expectedBytes, expectedSha256: part.expectedSha256, expiresAt, nonce: crypto.randomUUID(),
    }, env);
  }
  return json({ intentId, expectedTotalBytes, expiresAt, parts: partPlan.map((part) => ({
    partNumber: part.partNumber, expectedBytes: part.expectedBytes, token: tokens[String(part.partNumber)],
  })) }, 201);
}

async function uploadPart(request: Request, intentId: string, partNumber: number, env: Env, coalesceTargetBytes: number | null = null): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return json({ error: "MISSING_PART_CAPABILITY" }, 401);
  const tokenVerificationStartedAt = performance.now();
  const claims = await verifyPartToken(token, env);
  const tokenVerificationElapsedMs = performance.now() - tokenVerificationStartedAt;
  if (!claims) return json({ error: "INVALID_PART_CAPABILITY" }, 403);
  if (claims.expiresAt <= Date.now()) return json({ error: "PART_CAPABILITY_EXPIRED" }, 410);
  if (claims.intentId !== intentId || claims.partNumber !== partNumber) return json({ error: "CAPABILITY_SCOPE_MISMATCH" }, 403);
  const intent = intents.get(intentId);
  if (!intent) return json({ error: "INTENT_NOT_FOUND" }, 404);
  if (claims.ownerId !== intent.ownerId || claims.uploadId !== intent.uploadId ||
      !intent.partPlan.some((part) => part.partNumber === partNumber && part.expectedBytes === claims.expectedBytes && part.expectedSha256 === claims.expectedSha256)) {
    return json({ error: "OWNER_OR_INTENT_BINDING_MISMATCH" }, 403);
  }
  if (intent.state !== "RESERVED") return json({ error: "INTENT_NOT_ACTIVE" }, 409);
  if (intent.expiresAt <= Date.now()) { await abortIntent(intent, env); return json({ error: "UPLOAD_INTENT_EXPIRED" }, 410); }
  if (intent.usedPartNumbers.has(partNumber) || intent.uploadedParts.has(partNumber) || intent.inFlightPartNumbers.has(partNumber)) return json({ error: "PART_CAPABILITY_REPLAYED_OR_IN_FLIGHT" }, 409);
  const requestBody = request.body;
  if (requestBody === null) return json({ error: "MISSING_BODY" }, 400);
  if (coalesceTargetBytes !== null && ![64 * 1024, 256 * 1024, 1024 * 1024].includes(coalesceTargetBytes)) {
    return json({ error: "INVALID_COALESCING_TARGET" }, 400);
  }
  const plan = intent.partPlan.find((part) => part.partNumber === partNumber);
  if (!plan) return json({ error: "PART_NOT_ISSUED" }, 403);
  const declared = parseContentLength(request);
  if (declared.present && declared.value !== plan.expectedBytes) {
    return json({ error: "DECLARED_LENGTH_MISMATCH", expectedBytes: plan.expectedBytes,
      receivedContentLength: declared.value, bytesSeen: 0, uploadPartCalls: intent.uploadPartCalls }, 413);
  }

  const NativeDigestStream = getNativeDigestStreamConstructor();
  if (intent.hashMode === "native" && !NativeDigestStream) {
    return json({ error: "NATIVE_DIGEST_STREAM_UNAVAILABLE" }, 501);
  }

  let bytesSeen = 0;
  let maxChunkBytes = 0;
  let observedChunkCount = 0;
  let ingressInputChunkCount = 0;
  let ingressInputBytes = 0;
  let maxIngressInputChunkBytes = 0;
  let coalescingBufferPeakBytes = 0;
  let coalescingTransformElapsedMs = 0;
  let uploadBody: ReadableStream<Uint8Array> = requestBody;
  if (coalesceTargetBytes !== null) {
    const targetBytes = coalesceTargetBytes;
    let coalescingBuffer = new Uint8Array(targetBytes);
    let bufferedBytes = 0;
    const coalescer = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const transformStartedAt = performance.now();
        ingressInputChunkCount += 1;
        ingressInputBytes += chunk.byteLength;
        maxIngressInputChunkBytes = Math.max(maxIngressInputChunkBytes, chunk.byteLength);
        let offset = 0;
        while (offset < chunk.byteLength) {
          const copyBytes = Math.min(targetBytes - bufferedBytes, chunk.byteLength - offset);
          coalescingBuffer.set(chunk.subarray(offset, offset + copyBytes), bufferedBytes);
          bufferedBytes += copyBytes;
          offset += copyBytes;
          coalescingBufferPeakBytes = Math.max(coalescingBufferPeakBytes, bufferedBytes);
          if (bufferedBytes === targetBytes) {
            controller.enqueue(coalescingBuffer);
            coalescingBuffer = new Uint8Array(targetBytes);
            bufferedBytes = 0;
          }
        }
        coalescingTransformElapsedMs += performance.now() - transformStartedAt;
      },
      flush(controller) {
        if (bufferedBytes > 0) controller.enqueue(coalescingBuffer.subarray(0, bufferedBytes));
      },
    }, { highWaterMark: 1 }, { highWaterMark: 0 });
    uploadBody = requestBody.pipeThrough(coalescer);
  }
  let byteCounterActiveMs = 0;
  let hashUpdateMs = 0;
  let digestWriteElapsedMs = 0;
  let activeDigestWrites = 0;
  let maxActiveDigestWrites = 0;
  let meterTransformElapsedMs = 0;
  const digestInitStartedAt = performance.now();
  const nativeDigest = intent.hashMode === "native" ? new NativeDigestStream!("SHA-256") : null;
  const digestWriter = nativeDigest?.getWriter();
  const hasher = intent.hashMode === "baseline" ? sha256.create() : null;
  const digestInitElapsedMs = performance.now() - digestInitStartedAt;

  const meter = new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      const transformStartedAt = performance.now();
      const counterStartedAt = performance.now();
      bytesSeen += chunk.byteLength;
      observedChunkCount += 1;
      maxChunkBytes = Math.max(maxChunkBytes, chunk.byteLength);
      byteCounterActiveMs += performance.now() - counterStartedAt;

      if (intent.simulateDigestFailureAfterBytes !== null && bytesSeen > intent.simulateDigestFailureAfterBytes) {
        throw new Error("SIMULATED_DIGEST_WRITER_FAILURE");
      }

      if (intent.hashMode === "native") {
        const digestWriteStartedAt = performance.now();
        activeDigestWrites += 1;
        maxActiveDigestWrites = Math.max(maxActiveDigestWrites, activeDigestWrites);
        try {
          await digestWriter!.write(chunk);
        } finally {
          activeDigestWrites -= 1;
        }
        digestWriteElapsedMs += performance.now() - digestWriteStartedAt;
      } else {
        const hashStartedAt = performance.now();
        hasher!.update(chunk);
        hashUpdateMs += performance.now() - hashStartedAt;
      }

      controller.enqueue(chunk);
      meterTransformElapsedMs += performance.now() - transformStartedAt;
    },
  });
  const fixed = new FixedLengthStream(plan.expectedBytes);
  const multipart = env.BUCKET.resumeMultipartUpload(intent.key, intent.uploadId);
  intent.inFlightPartNumbers.add(partNumber);
  intent.uploadPartCalls += 1;
  try {
    const streamStartedAt = performance.now();
    const pipePromise = uploadBody.pipeThrough(meter).pipeTo(fixed.writable);
    const uploadPromise = multipart.uploadPart(partNumber, fixed.readable);
    const outcomes = await Promise.allSettled([uploadPromise, pipePromise]);
    const streamElapsedMs = performance.now() - streamStartedAt;
    intent.bytesSeenByPart.set(partNumber, bytesSeen);
    intent.maxChunkBytesByPart.set(partNumber, maxChunkBytes);

    const uploadOutcome = outcomes[0];
    const pipeOutcome = outcomes[1];
    const inputTelemetry = coalesceTargetBytes === null
      ? { chunkCount: observedChunkCount, bytes: bytesSeen, maxChunkBytes }
      : { chunkCount: ingressInputChunkCount, bytes: ingressInputBytes, maxChunkBytes: maxIngressInputChunkBytes };

    if (pipeOutcome.status !== "fulfilled") {
      await digestWriter?.abort(pipeOutcome.reason).catch(() => undefined);
      await abortIntent(intent, env);
      const injectedDigestFailure = intent.simulateDigestFailureAfterBytes !== null &&
        bytesSeen > intent.simulateDigestFailureAfterBytes;
      return json({
        error: injectedDigestFailure ? "DIGEST_STREAM_FAILED" : "ACTUAL_PART_LENGTH_MISMATCH",
        expectedBytes: plan.expectedBytes,
        bytesSeen,
        maximumObservedChunkBytes: maxChunkBytes,
        uploadAborted: true,
      }, injectedDigestFailure ? 422 : 413);
    }

    let actualSha256: string;
    const digestFinalizeStartedAt = performance.now();
    try {
      if (nativeDigest && digestWriter) {
        await digestWriter.close();
        const digestBuffer = await nativeDigest.digest;
        actualSha256 = toHex(new Uint8Array(digestBuffer));
      } else {
        actualSha256 = toHex(hasher!.digest());
      }
    } catch {
      await digestWriter?.abort("digest finalization failed").catch(() => undefined);
      await abortIntent(intent, env);
      return json({ error: "DIGEST_STREAM_FAILED", bytesSeen, uploadAborted: true }, 422);
    }
    const digestFinalizeElapsedMs = performance.now() - digestFinalizeStartedAt;
    intent.sha256ByPart.set(partNumber, actualSha256);

    if (bytesSeen !== plan.expectedBytes || actualSha256 !== plan.expectedSha256) {
      await abortIntent(intent, env);
      return json({ error: "ACTUAL_PART_LENGTH_OR_DIGEST_MISMATCH", expectedBytes: plan.expectedBytes,
        bytesSeen, maximumObservedChunkBytes: maxChunkBytes, actualSha256,
        expectedSha256: plan.expectedSha256, uploadAborted: true }, 413);
    }

    if (uploadOutcome.status !== "fulfilled") {
      await abortIntent(intent, env);
      return json({ error: "R2_PART_UPLOAD_FAILED", bytesSeen, uploadAborted: true }, 502);
    }

    intent.usedPartNumbers.add(partNumber);
    intent.uploadedParts.set(partNumber, uploadOutcome.value);
    const localScreeningEstimateMs = tokenVerificationElapsedMs + digestInitElapsedMs +
      byteCounterActiveMs + (intent.hashMode === "native" ? digestWriteElapsedMs : hashUpdateMs) + digestFinalizeElapsedMs;
    return json({ partNumber: uploadOutcome.value.partNumber, etag: uploadOutcome.value.etag,
      bytesAccepted: bytesSeen, sha256: actualSha256, hashMode: intent.hashMode,
      maximumObservedChunkBytes: maxChunkBytes,
      cpuBenchmark: {
        hashMode: intent.hashMode,
        tokenVerificationElapsedMs,
        digestInitElapsedMs,
        byteCounterActiveMs,
        hashUpdateMs,
        digestWriteElapsedMs,
        maxActiveDigestWrites,
        meterTransformElapsedMs,
        observedChunkCount,
        ingressInputChunkCount: inputTelemetry.chunkCount,
        ingressInputBytes: inputTelemetry.bytes,
        ingressInputMaxChunkBytes: inputTelemetry.maxChunkBytes,
        coalescingTargetBytes: coalesceTargetBytes,
        coalescingBufferPeakBytes,
        coalescingTransformElapsedMs,
        outputChunkCount: observedChunkCount,
        outputMaxChunkBytes: maxChunkBytes,
        digestFinalizeElapsedMs,
        streamElapsedMs,
        localScreeningEstimateMs,
      } }, 201);
  } finally {
    intent.inFlightPartNumbers.delete(partNumber);
  }
}

async function completeIntent(request: Request, intentId: string, env: Env): Promise<Response> {
  if (!adminAuthorized(request, env)) return json({ error: "FORBIDDEN" }, 403);
  const intent = intents.get(intentId);
  if (!intent) return json({ error: "INTENT_NOT_FOUND" }, 404);
  if (intent.state !== "RESERVED") return json({ error: "INTENT_NOT_ACTIVE" }, 409);
  let body: { parts?: unknown };
  try { body = await request.json() as typeof body; }
  catch { return json({ error: "INVALID_MANIFEST" }, 400); }
  if (!Array.isArray(body.parts) || body.parts.length !== intent.partPlan.length) return json({ error: "MANIFEST_PART_COUNT_MISMATCH" }, 409);
  const serverParts: R2UploadedPart[] = [];
  for (const plan of intent.partPlan) {
    const saved = intent.uploadedParts.get(plan.partNumber);
    if (!saved) return json({ error: "PART_NOT_UPLOADED" }, 409);
    const supplied = (body.parts as Array<Record<string, unknown>>).find((part) => part && part.partNumber === plan.partNumber);
    if (!supplied || supplied.etag !== saved.etag || supplied.sha256 !== intent.sha256ByPart.get(plan.partNumber)) return json({ error: "MANIFEST_CHECKSUM_OR_PART_MISMATCH" }, 409);
    serverParts.push(saved);
  }
  intent.completeCalls += 1;
  try {
    const completed = await env.BUCKET.resumeMultipartUpload(intent.key, intent.uploadId).complete(serverParts);
    const head = await env.BUCKET.head(intent.key);
    if (!head || head.size !== intent.expectedTotalBytes) {
      await env.BUCKET.delete(intent.key);
      intent.state = "ABORTED";
      return json({ error: "COMPLETED_OBJECT_SIZE_MISMATCH", expectedBytes: intent.expectedTotalBytes,
        actualBytes: head?.size ?? null }, 500);
    }
    intent.state = "COMPLETE";
    return json({ state: intent.state, objectSize: head.size, objectEtag: completed.httpEtag,
      verifiedPartCount: serverParts.length, manifestVerified: true }, 200);
  } catch {
    await abortIntent(intent, env);
    return json({ error: "R2_MULTIPART_COMPLETION_FAILED" }, 400);
  }
}
async function intentStatus(intentId: string, env: Env): Promise<Response> {
  const intent = intents.get(intentId);
  if (!intent) return json({ error: "INTENT_NOT_FOUND" }, 404);
  const head = await env.BUCKET.head(intent.key);
  return json({ intentId, ownerId: intent.ownerId, state: intent.state,
    expectedTotalBytes: intent.expectedTotalBytes, expectedParts: intent.partPlan.length,
    uploadedParts: [...intent.uploadedParts.keys()].sort((a, b) => a - b),
    bytesSeenByPart: Object.fromEntries(intent.bytesSeenByPart),
    sha256ByPart: Object.fromEntries(intent.sha256ByPart),
    maxChunkBytesByPart: Object.fromEntries(intent.maxChunkBytesByPart),
    uploadPartCalls: intent.uploadPartCalls, abortCalls: intent.abortCalls,
    completeCalls: intent.completeCalls, objectExists: head !== null,
    objectSize: head?.size ?? null, objectEtag: head?.httpEtag ?? null });
}
async function cleanupIntent(intentId: string, env: Env): Promise<Response> {
  const intent = intents.get(intentId);
  if (!intent) return json({ error: "INTENT_NOT_FOUND" }, 404);
  if (intent.state === "RESERVED") await abortIntent(intent, env);
  if (intent.state === "COMPLETE") await env.BUCKET.delete(intent.key);
  intent.state = "CLEANED";
  return json({ state: intent.state, abortCalls: intent.abortCalls });
}
function getIntentId(pathname: string): string | null {
  return pathname.match(/^\/__proof__\/intents\/([a-zA-Z0-9_-]{1,80})(?:\/|$)/)?.[1] ?? null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (env.PROOF_LOCAL_ONLY !== "1") return new Response("Not Found", { status: 404 });
    const url = new URL(request.url);
    if (url.pathname === "/__proof__/health" && request.method === "GET") return json({
      status: "local-only",
      r2Binding: "Miniflare simulation",
      nativeDigestStreamAvailable: getNativeDigestStreamConstructor() !== null,
    });
    if (url.pathname === "/__proof__/intents" && request.method === "POST") return createIntent(request, env);
    const intentId = getIntentId(url.pathname);
    if (!intentId) return json({ error: "NOT_FOUND" }, 404);
    if (url.pathname === "/__proof__/intents/" + intentId + "/status" && request.method === "GET") {
      if (!adminAuthorized(request, env)) return json({ error: "FORBIDDEN" }, 403);
      return intentStatus(intentId, env);
    }
    if (url.pathname === "/__proof__/intents/" + intentId + "/complete" && request.method === "POST") return completeIntent(request, intentId, env);
    if (url.pathname === "/__proof__/intents/" + intentId && request.method === "DELETE") {
      if (!adminAuthorized(request, env)) return json({ error: "FORBIDDEN" }, 403);
      return cleanupIntent(intentId, env);
    }
    // Local-only controlled-chunk harness: construct synthetic bounded input chunks
    // inside Workerd so the host HTTP/TCP bridge cannot coalesce them into 4 KiB reads.
    const syntheticPart = url.pathname.match(/^\/__proof__\/intents\/([a-zA-Z0-9_-]{1,80})\/parts\/(\d+)\/synthetic$/);
    if (syntheticPart && request.method === "PUT") {
      if (!adminAuthorized(request, env)) return json({ error: "FORBIDDEN" }, 403);
      const intent = intents.get(syntheticPart[1]);
      if (!intent) return json({ error: "INTENT_NOT_FOUND" }, 404);
      const partNumber = Number(syntheticPart[2]);
      const plan = intent.partPlan.find((item) => item.partNumber === partNumber);
      if (!plan) return json({ error: "PART_NOT_ISSUED" }, 403);
      const chunkBytes = Number(url.searchParams.get("chunkBytes"));
      if (![64 * 1024, 256 * 1024, 1024 * 1024].includes(chunkBytes)) {
        return json({ error: "INVALID_SYNTHETIC_CHUNK_SIZE" }, 400);
      }
      let remaining = plan.expectedBytes;
      const syntheticBody = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (remaining <= 0) {
            controller.close();
            return;
          }
          const size = Math.min(chunkBytes, remaining);
          const chunk = new Uint8Array(size);
          chunk.fill(0x5a);
          remaining -= size;
          controller.enqueue(chunk);
        },
      }, { highWaterMark: 0 });
      const headers = new Headers(request.headers);
      headers.set("content-length", String(plan.expectedBytes));
      const syntheticRequest = new Request(request.url, {
        method: "PUT",
        headers,
        body: syntheticBody,
      });
      return uploadPart(syntheticRequest, syntheticPart[1], partNumber, env);
    }

    const part = url.pathname.match(/^\/__proof__\/intents\/([a-zA-Z0-9_-]{1,80})\/parts\/(\d+)$/);
    if (part && request.method === "PUT") {
      const partNumber = Number(part[2]);
      if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > 64) return json({ error: "INVALID_PART_NUMBER" }, 400);
      const coalesceParameter = url.searchParams.get("coalesceBytes");
      if (coalesceParameter !== null) {
        if (!adminAuthorized(request, env)) return json({ error: "FORBIDDEN_COALESCING_OVERRIDE" }, 403);
        const targetBytes = Number(coalesceParameter);
        if (![64 * 1024, 256 * 1024, 1024 * 1024].includes(targetBytes)) {
          return json({ error: "INVALID_COALESCING_TARGET" }, 400);
        }
        return uploadPart(request, part[1], partNumber, env, targetBytes);
      }
      return uploadPart(request, part[1], partNumber, env);
    }
    return json({ error: "NOT_FOUND" }, 404);
  },
} satisfies ExportedHandler<Env>;
