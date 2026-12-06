# NexaFilm Phase 3 — Cloudflare Worker + local R2 proof fixture

This fixture is test-only. It runs a Worker with Wrangler and Miniflare's local R2 simulation. It is not imported by the NexaFilm app and is not a production upload endpoint.

## Safety boundaries

- No Cloudflare account login, account ID, remote R2 binding, real bucket, Worker deployment, paid plan, database or app secret is needed.
- The Wrangler R2 binding intentionally omits remote=true; wrangler dev --local uses Miniflare local state.
- The hard-coded admin and signing tokens are explicitly local fixture values and must never be reused in any real environment.
- The Worker exposes only /__proof__/* fixture routes. PROOF_LOCAL_ONLY must equal 1 or all routes return 404.
- The in-memory intent/session map is test scaffolding. It is not durable and is not a proposed production state store.
- The fixture streams Request.body through a byte counter and FixedLengthStream into R2 multipart uploadPart; it never buffers the full request body.

## Run

```sh
npm install
npm run typecheck
npm test
```

npm test starts wrangler dev --local, uses a loopback-only HTTP client, runs synthetic tests, deletes test objects/aborts open multipart uploads and stops Wrangler. Local R2 state is stored under .wrangler/proof-state and is ignored from source control.

The same local-only test command compares the `@noble/hashes` JavaScript baseline with native `crypto.DigestStream("SHA-256")`: two warm-ups plus ten measured uploads per mode for 1 MiB, 8 MiB and 64 MiB, with alternating mode order. It emits a `CPU_BENCHMARK_REPORT=` JSON line containing digest/byte-counter timings, maximum in-flight native digest writes, stream wall time and client wall time. The native implementation awaits one DigestStream writer operation inside an async TransformStream before forwarding each chunk; the test asserts no more than one digest write is in flight. These are local elapsed-time screening proxies, not Cloudflare CPU telemetry. The benchmark uses only Miniflare's local R2 state and synthetic bytes; it does not contact a Cloudflare account or require paid Workers.

## What a pass proves

The test proves the Worker-side stream-to-local-R2 path respects the reserved part size, binds one-time signed local test capabilities to owner/intent/upload/part/expiry, rejects replay (including concurrent in-flight replay) and altered manifests, computes SHA-256 while streaming, binds the provider-issued ETag and SHA-256 in the completion manifest, aborts overrun/underrun/disconnect cases once, and verifies the completed local R2 object size. Miniflare's local ETag is treated as an opaque emulator value; this fixture does not claim it matches deployed R2's ETag format. It also performs a source-level check that the Worker does not call whole-body buffering methods.

The Worker uses an in-memory owner/intent map only for the local proof; durable state, authenticated creator identity, quota settlement and multi-instance concurrency are not implemented in this fixture. It does not prove public Cloudflare edge ingress termination, real R2 behavior, production plan enforcement, browser/mobile compatibility, or data-plane/provider persistence under remote Cloudflare infrastructure. A remote synthetic proof would require separate explicit approval and is outside this task.


## 5 MiB non-final multipart chunk-size screen

The local CPU suite creates a two-part multipart object for each benchmark configuration: a 5 MiB non-final first part and a 1 MiB final second part. The final object must complete at exactly 6 MiB, its manifest and object-size check must pass, and the local object is then deleted.

The test-only /parts/:number/synthetic route is protected by both the local fixture admin token and the issued one-use part capability. It creates a synthetic ReadableStream inside Workerd at exactly 64 KiB, 256 KiB or 1 MiB per chunk, with highWaterMark 0. This bypasses the loopback HTTP/TCP bridge because that bridge coalesced the sender's 64 KiB/256 KiB/1 MiB writes into 4 KiB Worker chunks. The synthetic benchmark therefore isolates stream-chunk sizing in the Worker digest/byte-meter path; it does not prove actual HTTP ingress preserves the same chunk boundaries.

The 2026-12-06 actual-ingress checkpoint is complete. On the real loopback HTTP Request.body path, Workerd received a median of 1,306 × 4 KiB chunks for each 5 MiB part. A bounded coalescer reduced downstream chunks to 80 at 64 KiB, 20 at 256 KiB and 5 at 1 MiB while retaining the exact bytes and SHA-256. The measured staging-buffer peak never exceeded the selected target.

| Actual HTTP Request.body configuration | Output chunks | Staging-buffer peak | Digest p95 | Stream wall p95 |
|---|---:|---:|---:|---:|
| Uncoalesced | 1,306 | 0 | 20.75 ms | 148.10 ms |
| 64 KiB coalescing | 80 | 64 KiB | 7.65 ms | 123.15 ms |
| 256 KiB coalescing | 20 | 256 KiB | 5.00 ms | 125.80 ms |
| 1 MiB coalescing | 5 | 1 MiB | 4.55 ms | 111.40 ms |

**Local decision:** 256 KiB remains the balanced memory/CPU candidate; 1 MiB has the best local p95 latency but uses 4× the staging buffer. The actual 5 MiB non-final + 1 MiB final multipart object, manifest verification, exact size, and coalesced overflow/underflow/disconnect abort checks all passed. See [local workflow run #23](https://github.com/Prakash7920/movieshub/actions/runs/47667536663).

These are local Workerd/Miniflare elapsed-time measurements, not Cloudflare CPU telemetry. They do not establish remote edge behavior or Workers Free compatibility. No remote Cloudflare resources or creator upload capability were enabled.
