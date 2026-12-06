# NexaFilm Phase 3 — Workers CPU Optimization Evaluation

**Reviewed:** 2026-12-06 (Asia/Kolkata)  
**Checkpoint:** Documentation-only design evaluation  
**Status:** LOCAL PROTOTYPE + COMPARATIVE TESTS PASS — measured improvement; Workers Free compatibility remains AT RISK / remote CPU unverified  
**Scope:** Existing test-only Worker + local Miniflare R2 simulation  
**Purchase policy:** No additional purchase; Workers Paid remains deferred until final consolidated cost review.

## 1. Objective and evidence baseline

The local Workers Free CPU feasibility benchmark is classified **AT RISK**. Two independent local Workerd/Miniflare runs passed TypeScript and all 21 local correctness checks, but measured meter-active p95 estimates exceeded the internal 8 ms screening target at every part size:

| Part size | Run #3 meter-active p95 | Run #4 meter-active p95 |
|---|---:|---:|
| 1 MiB | 18.55 ms | 20.55 ms |
| 8 MiB | 124.10 ms | 146.65 ms |
| 64 MiB | 943.20 ms | 1,099.20 ms |

The benchmark's meter-active section includes the current pure-JavaScript `@noble/hashes` SHA-256 update plus byte-count bookkeeping. In each run, the SHA-256 update timing accounts for nearly all of the measured meter-active time. These are local `performance.now()` screening measurements, **not** Cloudflare's authoritative CPU-time telemetry; they do not prove a remote Worker exceeds or meets its plan limit.

Cloudflare's Workers limits documentation, last updated 2026-11-25, lists 10 ms CPU per HTTP request on Workers Free and up to five minutes on Workers Paid (default 30 seconds). It separately states incoming request-body limits are based on the zone plan, not the Workers subscription. The optimization should therefore focus first on per-invocation CPU, not on buying a higher plan or changing the upload-size limit.

## 2. Official API findings

### 2.1 Native streaming digest is available

Cloudflare Workers' Web Crypto documentation describes `crypto.DigestStream(algorithm)` as a non-standard extension that accepts streamed data through a `WritableStream`, does not retain the written data, and resolves a digest when the stream finishes. The same documentation states Web Crypto operations are significantly faster than performing cryptographic operations purely in JavaScript.

This is the strongest no-purchase optimization candidate because it preserves streaming SHA-256 while moving the cryptographic work from the current pure-JavaScript hash update path to a Worker-native implementation. It must still be benchmarked in the pinned local Workerd/Wrangler version; the documentation's general performance statement is not a measured speed guarantee for this exact workload.

### 2.2 Do not use one-shot SubtleCrypto.digest for a video part

Cloudflare documents `crypto.subtle.digest(algorithm, data)` with a `BufferSource` input. The documented `DigestStream` exists specifically for streaming content. Replacing incremental hashing with one-shot `subtle.digest()` would require collecting the complete part in an `ArrayBuffer` or equivalent first. That conflicts with the no-whole-body-buffering requirement and the Worker's memory bound. Reject this approach.

### 2.3 Do not replace SHA-256 with ETag or an assumed R2 checksum

The R2 Workers multipart API documents `uploadPart()` as accepting a known-length stream and returning an `R2UploadedPart` containing `etag` and `partNumber`. Its documented `R2MultipartOptions` fields are HTTP metadata, custom metadata, storage class and SSE-C key; the reference does not list a SHA-256 checksum option for multipart `uploadPart()`.

Cloudflare's R2 object-upload documentation describes each multipart part ETag as an MD5 hash of that part's contents. An ETag is required for the completion manifest, but MD5 is not a safe replacement for a collision-resistant SHA-256 integrity check. The R2 S3 compatibility table lists SHA-256 as a composite checksum type, but marks the `x-amz-checksum-algorithm` checksum feature on `UploadPart` unsupported; it lists `Content-MD5` as supported. The reviewed documentation therefore does not establish a provider-native SHA-256 replacement for the Worker's per-part verification.

Keep the provider ETag as an opaque completion identifier and retain the server-computed SHA-256 comparison.

### 2.4 Reducing part size is only a secondary lever

R2 multipart parts must be at least 5 MiB except for the final part; each part is written through its own Worker request. Smaller parts can reduce the CPU required by one invocation, but do not reduce the total number of bytes that need hashing. They also increase request count, part count and orchestration work. Consider 5–8 MiB parts only after testing the native digest path; do not change the 4 GiB source policy or part plan in this design review.

## 3. Options comparison

| Option | CPU expectation | Integrity | Memory / streaming | Decision |
|---|---|---|---|---|
| Keep current `@noble/hashes` per-chunk SHA-256 | Existing local screen is above target | Server-computed SHA-256 | Streaming and bounded | Keep as baseline/fallback; optimize |
| **Cloudflare `crypto.DigestStream("SHA-256")`** | Cloudflare says native Web Crypto is faster than pure JS; exact workload still needs measurement | Server-computed SHA-256 | Streaming; documented not to retain written data | **Recommended local prototype** |
| One-shot `crypto.subtle.digest()` | Native crypto, but requires whole input buffer | Server-computed SHA-256 | Requires full-part buffer | Reject |
| Trust client digest only | Low Worker hash CPU | Not independently verified by server | No server-side hash | Reject |
| Use R2 ETag / MD5 as SHA-256 substitute | Could remove own SHA-256 | Weaker; not equivalent to SHA-256 | Provider supplied | Reject |
| Reduce part size / hash in separate stages | Can reduce per-invocation work, total work persists; more requests | Requires unchanged or redesigned manifest contract | Streaming possible; more orchestration | Secondary fallback only |

## 4. Recommended design

Prototype a **single-pass, backpressure-aware native digest transform** inside the local-only fixture:

1. Retain the server-issued part plan, owner/intent/upload/part/expiry-bound capability, actual-byte counter, and `FixedLengthStream(expectedPartBytes)`.
2. Create `new crypto.DigestStream("SHA-256")` and acquire its writer.
3. In the existing metering `TransformStream`, count actual bytes and forward each original chunk unchanged to the bounded R2 input stream. Write that same chunk to the digest writer and await its write promise so digest processing participates in backpressure.
4. Close the digest writer only after the source stream completes successfully. Compare the resolved native digest to the immutable server-issued expected SHA-256 before a part can be included in the completion manifest.
5. On overflow, underflow, disconnect, R2 error or cancellation, abort the digest writer and multipart upload; do not await a digest promise that cannot resolve after an aborted stream. Preserve exactly-once abort behavior.
6. Keep the R2 part ETag opaque and bound to the completion manifest as today. Do not treat ETag as the SHA-256 result.

Avoid `ReadableStream.tee()` for the first prototype: a slower branch can cause queued data on the other branch. A single TransformStream with an awaited digest-writer write is the proposed bounded-flow design; local tests must verify actual backpressure and cancellation behavior. Do not introduce whole-part arrays, `arrayBuffer()`, `blob()`, `text()`, extra copies of complete parts, or a second hash pass.

This is a **candidate design**, not yet implemented or proven. The local Workerd version must expose `crypto.DigestStream`; if it does not, mark the prototype blocked rather than silently switching to a full-buffer digest.

## 5. Local-only proof plan for the next checkpoint

Run only `tests/fixtures/cloudflare-r2-local/` with its existing `wrangler dev --local` and Miniflare R2 binding. No Cloudflare account, real bucket, remote binding, deployed Worker, NexaFilm DB connection or paid plan is involved.

### Functional and integrity tests

- Feature-detect `crypto.DigestStream` in the pinned Workerd runtime.
- Verify SHA-256 against independent Node `crypto` values for empty input, short known vectors, multiple chunks, non-aligned chunk boundaries and fixed synthetic 1 MiB / 8 MiB / 64 MiB bodies.
- Verify the streamed digest is equal to the current `@noble/hashes` baseline for every test vector.
- Preserve all 21 existing proof cases: exact and chunked lengths; +1 / −1 byte; forged or missing length; owner/intent/part binding; expiry; replay and concurrent replay; manifest ETag/hash substitution; object size; disconnect; exactly-once abort; no whole-body buffering; no remote binding.
- Inject digest writer failure, R2 upload failure and client cancellation. Assert there is no hanging digest promise, no completed object, and multipart abort occurs once.
- Verify the TransformStream does not pull another input chunk while the digest writer is backpressured; record maximum in-flight chunk/queue bounds.

### Comparative performance tests

- Run both `@noble/hashes` baseline and native `DigestStream` variant in the same Workerd runtime and runner.
- Use two warm-ups and ten measured runs for 1 MiB, 8 MiB and 64 MiB; alternate baseline/native order to reduce run-order bias.
- Record p50/p95/max for active byte-meter JavaScript, digest path elapsed time, full stream wall time and client wall time separately.
- Keep the existing 8 ms local screening target as a screening threshold only. Do not convert local timing into a claim about Cloudflare CPU telemetry.
- If the native implementation is not faster, is unavailable, fails cancellation/backpressure tests, or adds unbounded buffering, retain the current safe behavior and mark optimization BLOCKED. Do not weaken integrity or raise the part cap to improve a metric.

## 6. Acceptance and safety gate

- [x] Native DigestStream prototype passes feature detection and the known SHA-256 `abc` vector.
- [x] Native digest matches an independent Node SHA-256 over an 8 MiB multi-chunk synthetic body.
- [x] All 28 listed original + new local proof/benchmark checks pass, including injected digest-path failure, overrun, underrun, disconnect and exactly-once abort.
- [x] No whole-body buffering, stream tee, remote R2 binding or client-trusted digest was introduced.
- [x] Native-vs-baseline benchmark report includes p50/p95/max for all three sizes.
- [x] Result is labelled local screening only; remote Cloudflare CPU remains unverified.

**No purchase:** Workers Paid and all additional paid products remain deferred until the final consolidated cost review.  
**No remote action:** no bucket creation, Worker deployment, R2 binding/route, database integration, creator upload capability, public playback or media transfer.  
**Release decision:** uploads and public playback remain NO-GO until the full Phase 3 trust, byte-cap, provider-edge and operational acceptance gates pass.

## 7. Official references reviewed 2026-12-06

- Cloudflare Workers Web Crypto (DigestStream, SubtleCrypto and native crypto performance): https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- Cloudflare Workers limits (Free/Paid CPU, request-size vs zone-plan limit, CPU monitoring): https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare R2 Workers API reference (`uploadPart`, known-length streams, `R2MultipartOptions`, `R2UploadedPart`, checksums): https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
- Cloudflare R2 object upload / multipart ETags and part limits: https://developers.cloudflare.com/r2/objects/upload-objects/
- Cloudflare R2 S3 API compatibility (checksum types and UploadPart feature support): https://developers.cloudflare.com/r2/api/s3/api/


## 8. Prototype implementation and benchmark result — PASS (local only)

**Source:** commit `6e70177780e6c78a9d5deee33c9dfc99085f8a92`  
**Local workflow:** [NexaFilm Local Workers CPU Feasibility run #11](https://github.com/Prakash7920/movieshub/actions/runs/47664065976) — SUCCESS  
**Full application CI:** [NexaFilm Video Platform CI run #437](https://github.com/Prakash7920/movieshub/actions/runs/47664065974) — SUCCESS, including Prisma validation/generation, disposable migrations/status, unit tests, root TypeScript and Next.js build.

The fixture now retains `@noble/hashes` as its local comparison baseline and adds a test-selectable native `crypto.DigestStream("SHA-256")` path. The native path writes every request chunk to one DigestStream writer and awaits each `writer.write(chunk)` inside an async TransformStream before forwarding the original chunk into `FixedLengthStream`. This serializes digest writes; the test reports `maxActiveDigestWrites = 1` for native runs. It does not create a second body branch or retain a whole part in memory.

The new local tests cover the known SHA-256 value for `abc`, an 8 MiB independent Node hash comparison, an injected digest-path failure, native overrun/underrun and disconnect aborts. All 21 pre-existing security/manifest/byte-cap checks continue to pass. The full run reports **28 named proof/benchmark checks PASS** and 90 local synthetic UploadIntents created/cleaned during the run.

### Comparative measurements

Two warm-ups and ten measured samples per mode and size were used. Baseline/native execution order alternated, and starting mode flipped by size. All numbers below are local Miniflare/Workerd `performance.now()` measurements, not Cloudflare CPU telemetry.

| Part size | Baseline JS hash p95 | Native DigestStream write p95 | Native local screening estimate p95 | Baseline/native hash-path improvement |
|---|---:|---:|---:|---:|
| 1 MiB | 19.10 ms | 4.65 ms | 4.65 ms | 4.1× |
| 8 MiB | 148.10 ms | 33.55 ms | 34.00 ms | 4.4× |
| 64 MiB | 979.55 ms | 184.15 ms | 185.70 ms | 5.3× |

Native stream wall-time p95 was 27.60 ms, 177.40 ms and 1,309.00 ms respectively. Baseline stream wall-time p95 was 63.20 ms, 352.90 ms and 2,253.15 ms respectively.

**Interpretation:** native DigestStream materially reduces the local digest-path elapsed time by roughly 4–5×. The 1 MiB single-final-part case falls below the local 8 ms screening target, but ordinary non-final R2 multipart parts must be at least 5 MiB; the 8 MiB and 64 MiB cases remain above that target. This is therefore a **local optimization PASS**, not a Workers Free compatibility PASS. The local writer timing includes asynchronous stream-writer scheduling/backpressure and is not an authoritative measure of billable CPU. Remote plan compatibility remains unverified.

**Purchase and deployment decision unchanged:** no Workers Paid plan, bucket, remote Worker, R2 binding, route, database integration or real media transfer was added. All additional purchases remain deferred until the user's final consolidated cost review. Creator uploads and public playback remain NO-GO.


## 9. Minimum non-final multipart part and controlled chunk-size comparison — PASS (local only)

**Local workflow:** [NexaFilm Local Workers CPU Feasibility run #19](https://github.com/Prakash7920/movieshub/actions/runs/47665589549) — SUCCESS  
**Full application CI:** [NexaFilm Video Platform CI run #457](https://github.com/Prakash7920/movieshub/actions/runs/47665589577) — SUCCESS, including Prisma validation/generation, disposable migrations/status, unit tests, root TypeScript and Next.js build.  
**Source revision:** a42233eabd38f4814215f0847f0f09d3fb39443e.

Cloudflare's current R2 multipart documentation (last updated 2026-11-30) says every part except the final part must be at least 5 MiB. The local benchmark therefore creates a two-part multipart upload for every measurement: **part 1 = exactly 5 MiB non-final**, part 2 = **1 MiB final**. Each pair is uploaded, the completion manifest is verified, final object size is checked at 6 MiB, and the local object is deleted after the run. All four benchmark configurations successfully completed this two-part object.

The first attempt used the loopback HTTP client to write 64 KiB/256 KiB/1 MiB payload blocks, but Workerd's local HTTP bridge delivered the body to the Worker as 4 KiB chunks in all cases. That first data set was rejected as an invalid chunk-size comparison. The final test instead uses a local-only admin-protected synthetic-stream route that constructs the bounded source ReadableStream inside Workerd with highWaterMark 0, then calls the same uploadPart pipeline. This isolates the effect of actual 64 KiB/256 KiB/1 MiB stream chunk boundaries on byte counting and native digest writes. It does not claim that network ingress will preserve those boundaries; a separate actual-ingress coalescing test remains required.

### Benchmark methodology

- Four configurations: JavaScript @noble/hashes baseline at 256 KiB; native crypto.DigestStream SHA-256 at 64 KiB, 256 KiB and 1 MiB.
- Two warm-up completions and ten measured completions per configuration.
- Configuration order alternated forward/reverse on each round.
- 5 MiB part bytes were identical synthetic 0x5a data. The 1 MiB trailing final part was also synthetic and independently hashed.
- The Worker asserted exact observed maximum chunk size and exact chunk count for the 5 MiB part; all native runs retained exactly one in-flight digest write.
- Measurements are Workerd/Miniflare performance.now elapsed-time proxies, not Cloudflare CPU telemetry.

| Configuration | Actual chunk count / max chunk | Digest p95 | Local screening p95 | Stream wall p95 | Client wall p95 |
|---|---:|---:|---:|---:|---:|
| JS baseline / 256 KiB | 20 / 256 KiB | 87.00 ms JS hash update | 97.10 ms | 157.20 ms | 164.93 ms |
| Native / 64 KiB | 80 / 64 KiB | 6.55 ms | 6.55 ms | 71.75 ms | 79.22 ms |
| Native / 256 KiB | 20 / 256 KiB | 5.00 ms | 5.00 ms | 74.55 ms | 81.87 ms |
| Native / 1 MiB | 5 / 1 MiB | 4.55 ms | 5.55 ms | 123.75 ms | 134.99 ms |

**Decision:** all three native controlled-chunk configurations completed the true 5 MiB non-final + 1 MiB final multipart object and passed SHA-256, byte-cap, manifest, ETag, abort and cleanup checks. All native digest/screening p95 values were below the internal 8 ms screen in this controlled local stream test. The 1 MiB chunk had the lowest digest p95 but materially higher stream/client wall time; 64 KiB had the highest digest p95 and most chunks. **256 KiB is the best balanced local candidate**: 5.00 ms screening p95 with 74.55 ms stream wall p95 and 20 exact chunks.

This is a **controlled local stream-path PASS only**. The separate actual loopback HTTP test revealed 4 KiB Workerd input chunking, so the synthetic chunk-boundary result cannot be applied directly to real incoming requests. Cloudflare's authoritative per-invocation CPU time and deployed request-body chunking remain unverified; Workers Free compatibility stays **AT RISK / UNVERIFIED**. Do not enable upload or remote resources from this result.

**Checkpoint completion:** the real local HTTP Request.body coalescing comparison is recorded in Section 10. It preserves the bounded staging buffer, serial DigestStream writes, actual-byte counting, FixedLengthStream, and abort-on-overrun/underrun/disconnect. Remote deployment and Workers Paid remain out of scope.


## 10. Bounded coalescing on the actual HTTP Request.body ingress path — PASS (local only)

**Source revision:** 8a39753250e81d13d36a201e4bad4c0de166bc3a  
**Local workflow:** [NexaFilm Local Workers CPU Feasibility run #23](https://github.com/Prakash7920/movieshub/actions/runs/47667536663) — SUCCESS  
**Full application CI:** [NexaFilm Video Platform CI](https://github.com/Prakash7920/movieshub/actions/runs/47667542285) — SUCCESS (Prisma validation/generation, disposable migrations/status, unit tests, type check and Next.js build).

### Method

- The test sends bytes over the real loopback HTTP path and consumes the Workerd Request.body; it no longer synthesizes the input stream inside the Worker for this comparison.
- The Node sender uses identical 256 KiB writes in every configuration. The request is streamed without a declared Content-Length, so actual request bytes remain authoritative.
- Four configurations are compared: uncoalesced baseline, then bounded aggregation targets of 64 KiB, 256 KiB and 1 MiB. All use the native SHA-256 crypto.DigestStream.
- Two warm-up runs and ten measured runs per configuration, alternating forward/reverse order.
- Every measured upload uses an exact 5 MiB non-final part and a 1 MiB final part. The local two-part object must complete at exactly 6 MiB with its SHA-256/ETag manifest verified; the object is deleted after each run.
- Raw ingress chunks are measured before coalescing. Output chunks and digest-write timings are measured after coalescing. The staging-buffer peak is measured independently.

### Actual ingress observations and results

Workerd received a median of **1,306 input chunks per 5 MiB part**, with a maximum input chunk of **4,096 bytes**, for all four configurations. That is the observed local HTTP bridge behavior for this pinned runtime, not a general statement about Cloudflare's remote edge.

| Configuration | Output chunks | Output max | Staging-buffer peak | Digest p95 | Local screening p95 | Stream wall p95 | Client wall p95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Uncoalesced | 1,306 | 4 KiB | 0 | 20.75 ms | 21.20 ms | 148.10 ms | 153.62 ms |
| Coalesced 64 KiB | 80 | 64 KiB | 64 KiB | 7.65 ms | 7.65 ms | 123.15 ms | 127.78 ms |
| Coalesced 256 KiB | 20 | 256 KiB | 256 KiB | 5.00 ms | 5.55 ms | 125.80 ms | 130.35 ms |
| Coalesced 1 MiB | 5 | 1 MiB | 1 MiB | 4.55 ms | 5.00 ms | 111.40 ms | 115.86 ms |

The input chunk count and 4 KiB maximum remained the same across configurations. Coalescing changed only the downstream chunk shape: 1,306 raw input chunks became 80, 20 or 5 output chunks. Native DigestStream writes remained serialized (maxActiveDigestWrites = 1) in every run.

### Decision

- **No coalescing is not a good local candidate:** the local screening p95 was 21.20 ms, above the internal 8 ms screening target.
- **64 KiB passes the local screen** at 7.65 ms, but retains 80 output chunks and is closest to the threshold.
- **256 KiB is the balanced local candidate:** 5.55 ms screening p95, 20 output chunks and a 256 KiB staging-buffer cap.
- **1 MiB is the fastest local latency candidate:** 5.00 ms screening p95 and the lowest stream/client wall p95, but it uses four times the staging-buffer capacity of 256 KiB.

For the next design discussion, retain **256 KiB as the conservative memory/CPU balance** and keep 1 MiB as the measured latency alternative. This is a local candidate selection, not a production setting or a deployment approval.

### Integrity and boundary checks

- All four configurations completed the exact 5 MiB non-final + 1 MiB final object and passed SHA-256, ETag/manifest and exact object-size checks.
- The coalescing staging buffer never exceeded its configured target.
- The local suite also verified coalesced HTTP overrun, underflow and client disconnect; each incomplete multipart upload was aborted exactly once and no object was completed.
- Existing owner/intent/part/expiry/replay, checksum substitution, exact byte cap and no-whole-body-buffering checks remained PASS.
- Local Worker fixture TypeScript validation and all local proof checks passed. Full application CI passed on the same source revision.

**Limitations:** timings are local Workerd/Miniflare performance.now() elapsed-time measurements, not Cloudflare CPU telemetry. This does not prove remote request chunking, Cloudflare edge early termination, R2 provider persistence, Workers Free compatibility, browser behavior or production ingress. No Cloudflare account/resource, real R2 bucket, deployed Worker, database, application route, upload capability or Production resource was used or changed. Workers Free compatibility remains **AT RISK / UNVERIFIED**; creator uploads and public playback remain NO-GO.
