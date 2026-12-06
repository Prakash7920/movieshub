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

The same local-only test command also runs the Workers Free CPU feasibility screen: two warm-ups plus ten measured uploads for each of 1 MiB, 8 MiB and 64 MiB. It emits a `CPU_BENCHMARK_REPORT=` JSON line with token-verification elapsed time, digest setup/finalization, active meter-transform time, stream wall time and client wall time. The screening estimate is deliberately labelled as a local proxy, not Cloudflare CPU telemetry. The benchmark uses only Miniflare's local R2 state and synthetic bytes; it does not contact a Cloudflare account or require paid Workers.

## What a pass proves

The test proves the Worker-side stream-to-local-R2 path respects the reserved part size, binds one-time signed local test capabilities to owner/intent/upload/part/expiry, rejects replay (including concurrent in-flight replay) and altered manifests, computes SHA-256 while streaming, binds the provider-issued ETag and SHA-256 in the completion manifest, aborts overrun/underrun/disconnect cases once, and verifies the completed local R2 object size. Miniflare's local ETag is treated as an opaque emulator value; this fixture does not claim it matches deployed R2's ETag format. It also performs a source-level check that the Worker does not call whole-body buffering methods.

The Worker uses an in-memory owner/intent map only for the local proof; durable state, authenticated creator identity, quota settlement and multi-instance concurrency are not implemented in this fixture. It does not prove public Cloudflare edge ingress termination, real R2 behavior, production plan enforcement, browser/mobile compatibility, or data-plane/provider persistence under remote Cloudflare infrastructure. A remote synthetic proof would require separate explicit approval and is outside this task.
