# NexaFilm — Phase 3 Local Byte-Cap Harness

**Checkpoint:** Phase 3 — deterministic local streaming byte-cap harness  
**Scope:** in-process test harness only; no network listener, storage provider, AWS resource, database change or production upload path.  
**Purpose:** validate the byte-counter/sink contract without requiring AWS account setup.

## Acceptance criteria

- A body whose actual streamed byte count equals the server-reserved size is accepted and committed exactly once.
- A body that exceeds the reserved size by one byte is rejected; the sink never receives more than the allowed ceiling and the incomplete sink is aborted exactly once.
- An under-sized body is rejected and cannot be committed.
- expectedBytes above policyMaximumBytes is rejected before the body is read.
- A present Content-Length that differs from expectedBytes is rejected before body consumption.
- When Content-Length is absent, actual stream chunks remain authoritative.
- A body that exceeds the bound despite a matching Content-Length is rejected by the actual-byte counter.
- Cancellation and source disconnect abort partial sink state exactly once.
- Concurrent harness sessions have isolated byte budgets and sink state.

## Implementation

- tests/helpers/byte-cap-harness.ts contains the in-process stream counter and a minimal sink contract.
- tests/upload-byte-cap-harness.test.ts supplies synthetic chunk streams and an in-memory sink that records the maximum buffered byte count, committed bytes and abort count.
- The tests are included in the regular npm test command. They do not require PostgreSQL or AWS credentials.

## What a PASS proves

A passing run proves this deterministic harness never forwards more than min(expectedBytes, policyMaximumBytes) bytes to its sink, refuses incomplete bodies, and aborts its incomplete test sink on overflow, cancellation or source failure.

## What a PASS does not prove

This is not a real HTTP server, raw-socket test, browser test, S3 test or provider-edge test. AsyncIterable chunks are already delivered to the in-process reader; an oversized chunk can be observed in memory before its bounded prefix is passed to the sink. Therefore these tests do not prove that excess network bytes are terminated before transmission or ingress, nor do they prove S3 multipart presigning, Content-Length signing, S3 POST policy behavior, backpressure against a real socket, IAM, private bucket controls, or lifecycle cleanup.

No production upload route, capability endpoint, provider secret, storage adapter, worker, Prisma migration, database change, public playback or publication path is enabled by this harness. Existing browser upload remains metadata-only and provider-edge upload remains NO-GO.

## Run

    npm test

A PASS is test-harness evidence only. A later, separately gated integration test must use a real network client and isolated private storage to prove ingress cancellation/backpressure and provider-side persistence boundaries before any upload capability can be issued.

## Verification record

- Commit: `6b2c64eb6324b15698ccd965561bb5f61cad83f4`
- GitHub Actions: [run #46924341933 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/46924341933)
- Checks passed: Prisma validation, Prisma Client generation, disposable PostgreSQL migration deploy/status, full unit-test command, TypeScript and Next.js build.
- Vercel Preview status for this commit: SUCCESS.
- This verifies only the in-process harness, not actual HTTP ingress, socket backpressure or provider enforcement.

## Next isolated checkpoint

A separate test-only loopback HTTP harness will exercise the byte counter through Node's HTTP request stream and synthetic clients. It will not add an app API route, bind to a public interface, use AWS/provider storage, or enable creator upload bytes. Its pass criteria must include exact-size, over/under, absent and deceptive Content-Length, chunked transfer, cancellation/disconnect, and bounded sink writes.

## Next isolated checkpoint

The test-only loopback HTTP harness is defined in docs/PHASE_3_LOCAL_HTTP_INGRESS_HARNESS.md and included in the regular test command. It exercises Node's HTTP request stream using synthetic clients and in-memory sinks. It still does not establish public ingress, reverse-proxy or provider-edge enforcement.
