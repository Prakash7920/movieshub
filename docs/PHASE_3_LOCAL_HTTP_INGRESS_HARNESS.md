# NexaFilm — Phase 3 Local HTTP Ingress Harness

**Checkpoint:** Phase 3 — test-only local HTTP ingress and byte-cap enforcement  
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

## Implementation boundary

- tests/helpers/local-http-byte-cap.ts creates an HTTP server only for the exact test path /__test_only/byte-cap.
- Tests bind it to 127.0.0.1 and an ephemeral port and use synthetic in-memory request bodies.
- Test sessions are selected by test code, never by an application or creator-facing route.
- Sink writes are limited to the remaining reserved bytes; overflow, underflow or stream failure aborts the incomplete sink.

## What a PASS proves

A passing run shows that Node's local HTTP request stream is counted by actual body chunks, the test sink receives no more than the server-resolved reservation, Content-Length mismatches are rejected before sink writes, and sink operations are serialized.

## What a PASS does not prove

It does not prove browser behavior, production reverse-proxy or load-balancer behavior, public-network early termination, kernel-level ingress limits, AWS/S3 presigned URL enforcement, object-store part persistence, IAM scope, or storage lifecycle cleanup. Bytes observed by Node have already reached the local host. This test therefore cannot justify issuing upload capabilities.

No code in app/, application runtime libraries, Prisma schema, migrations, Vercel runtime configuration, AWS resources, storage secrets, workers or publication paths is changed by this harness.

## Verification record

- Commit: `a7a99f099ecb715a510c8eafcef6e3590cc3e3cd`
- GitHub Actions: [run #46926002331 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/46926002331)
- Passed: Prisma schema validation, Prisma Client generation, disposable PostgreSQL migration deploy/status, unit tests (including this loopback HTTP suite), TypeScript and Next.js production build.
- Vercel Preview status: SUCCESS; deployment [5X8tepgT8vZyFF8kmi4ZLUm7WEs5](https://vercel.com/nexa-cead/movieshub/5X8tepgT8vZyFF8kmi4ZLUm7WEs5).
- The evidence is limited to local Node HTTP request streams and a synthetic sink. Public ingress, reverse proxies, browsers and storage-provider enforcement remain unverified.

## Next isolated checkpoint

Add raw HTTP/1.1 framing and early-rejection cases to the loopback-only tests. Cover Expect: 100-continue, ambiguous Content-Length/Transfer-Encoding framing, duplicate Content-Length, and truncated chunked bodies. The tests must verify no sink bytes are written for ambiguous requests and abort occurs exactly once for incomplete requests.
