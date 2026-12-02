# NexaFilm — Phase 3 Local HTTP Ingress Harness

**Checkpoint:** Phase 3 — test-only local HTTP ingress, byte-cap enforcement and raw HTTP/1.1 framing security  
**Scope:** loopback (127.0.0.1) test server only. No application route, public listener, storage provider, AWS resource, database, creator file, or byte-transfer capability.

## Acceptance criteria

- Exact Content-Length bodies complete and commit exactly once.
- Chunked transfer without Content-Length is counted from actual request bytes.
- One-byte chunked overflow returns 413, aborts the sink and never forwards more than the reserved bytes.
- Chunked underflow returns 400 and cannot commit.
- Smaller/larger declared Content-Length values are rejected before the test sink receives body bytes.
- Reservations above the test policy maximum are rejected before body consumption.
- Asynchronous sink writes are awaited serially; overlapping sink writes remain bounded to one per request.
- A client disconnect after partial input aborts the incomplete sink exactly once.
- Concurrent requests use isolated server-resolved expected sizes and isolated sink state.
- Expect: 100-continue requests with an invalid reservation or declared length are rejected before a 100 Continue response and before body consumption.
- Conflicting Content-Length and Transfer-Encoding framing is rejected as malformed HTTP/1.1 before request dispatch.
- Duplicate Content-Length header fields are rejected before request dispatch, including identical duplicate values.
- Truncated chunked requests are rejected; any sink state that received partial bytes is aborted exactly once and never committed.
- Ambiguous framing requests resolve no sink session and cause zero sink writes.

## Implementation boundary

- tests/helpers/local-http-byte-cap.ts creates an HTTP server only for the exact test path /__test_only/byte-cap.
- Tests bind it to 127.0.0.1 and an ephemeral port and use synthetic in-memory request bodies and raw TCP request bytes.
- Test sessions are selected by test code, never by an application or creator-facing route.
- The checkContinue handler applies the same policy and Content-Length admission checks before sending 100 Continue.
- The test-only clientError handler returns a deterministic 400 for HTTP parser errors; malformed framing is rejected before resolveSession can create a sink session.
- Sink writes are limited to the remaining reserved bytes; overflow, underflow or stream failure aborts the incomplete sink.

## What a PASS proves

A passing run shows that Node's local HTTP request stream is counted by actual body chunks, the test sink receives no more than the server-resolved reservation, invalid Expect requests are rejected before body upload is invited, ambiguous HTTP/1.1 framing is rejected before sink dispatch, truncated chunked bodies cannot commit, and incomplete sink operations abort exactly once.

## What a PASS does not prove

It does not prove browser behavior, production reverse-proxy or load-balancer behavior, public-network early termination, kernel-level ingress limits, AWS/S3 presigned URL enforcement, object-store part persistence, IAM scope, or storage lifecycle cleanup. Bytes observed by Node have already reached the local host. This test therefore cannot justify issuing upload capabilities.

No code in app/, application runtime libraries, Prisma schema, migrations, Vercel runtime configuration, AWS resources, storage secrets, workers or publication paths is changed by this harness.

## Verification record

- Baseline harness commit: `a7a99f099ecb715a510c8eafcef6e3590cc3e3cd`
- Baseline GitHub Actions: [run #46926002331 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/46926002331)
- Baseline validation included Prisma schema validation, Prisma Client generation, disposable PostgreSQL migration deploy/status, unit tests, TypeScript and Next.js production build.
- Baseline Vercel Preview status: SUCCESS; deployment [5X8tepgT8vZyFF8kmi4ZLUm7WEs5](https://vercel.com/nexa-cead/movieshub/5X8tepgT8vZyFF8kmi4ZLUm7WEs5).
- Raw HTTP/1.1 cases are implemented on `rebuild/youtube-style-video-platform`.
- Full repository `npm test` against exact branch source commit `8ed6aae56119c2834aee86be9bafdab1cb58b3ad`: **99 passed, 0 failed, 0 skipped** in an isolated Vercel Sandbox. All 13 local HTTP ingress subtests passed, including the four raw HTTP/1.1 adversarial cases.
- Database-backed DraftVideo, UploadIntent create and UploadIntent lifecycle groups also ran and passed. They used a new, disposable local `nexafilm_video_test` database on PostgreSQL 18 inside the sandbox. The two repository migrations were applied there with Prisma CLI; migration status was up to date. No Preview, Neon main or Production database was connected.
- `npm install` (Prisma Client generation), `npx prisma validate`, `npx prisma migrate deploy`, `npx prisma migrate status`, `npm test` and `npm run typecheck`: **PASS**. Node.js v24.22.3 satisfies the package's `>=20.10.0` engine requirement.
- Vercel Preview for commit `8ed6aae56119c2834aee86be9bafdab1cb58b3ad`: **READY** — [deployment](https://movieshub-7vyyjs0ov-nexa-cead.vercel.app). GitHub Actions did not provide an independently verifiable run record for this exact commit; no GitHub CI success is claimed.
- Evidence remains limited to local Node HTTP parsing and a synthetic sink. Public ingress, reverse proxies, browsers and storage-provider enforcement remain unverified.

## Next isolated checkpoint

Start the separately gated AWS S3 provider-edge byte-cap proof readiness check. First inspect the existing personal AWS account's Organizations SCP denial and establish whether an authorized disposable proof environment is possible. Do not deploy a stack, create a bucket, change IAM/SCP, create paid resources or issue upload capabilities without authorization and separate approval. If AWS remains blocked, retain the NO-GO and evaluate the documented non-AWS proof/gateway route.
