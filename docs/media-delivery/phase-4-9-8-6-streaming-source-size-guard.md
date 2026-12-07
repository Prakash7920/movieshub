# Phase 4.9.8.6 — Streaming source-size guard

## Status

**IN PROGRESS — isolated implementation and synthetic tests only.**

This checkpoint implements the reusable 5 GiB source-byte guard and proves its behavior with in-memory synthetic streams. It does not connect to GCS, Mux, a database, a live intake route, or any real media.

## Why this is the next technical step

The application currently has no media-upload/intake endpoint or storage-provider integration. The guard is therefore implemented as a provider-agnostic streaming primitive first. Integrating it into a real intake handler is a later, separately reviewed task.

## Contract

- Maximum source size: **5 GiB = 5,368,709,120 bytes**.
- A declared Content-Length above the limit is rejected before the body is consumed.
- A missing Content-Length is permitted; actual streamed bytes remain authoritative.
- Malformed or negative Content-Length values are rejected.
- The streamed byte count is enforced while downstream code consumes the stream; the complete source is not buffered.
- The chunk that crosses the configured limit is not forwarded and the upstream stream is cancelled.
- The default limit is the production constant; smaller limits may be injected in unit tests to exercise boundaries without allocating gigabytes.

## Synthetic test coverage

The Node test suite covers:
1. Exact 5 GiB constant.
2. Declared Content-Length at and above a small test boundary.
3. Missing and malformed Content-Length.
4. Actual stream exactly at the byte limit.
5. Actual streamed bytes exceeding the limit.
6. Upstream cancellation after overflow.
7. A single oversized chunk.
8. Empty-stream and invalid-limit behavior.

## Explicitly out of scope

- No GCP bucket or service account provisioning.
- No GCS signed URL, Mux asset, ingest URL, or upload.
- No licensed or user-provided media.
- No database/schema changes or production deployment.
- No per-user quota reservation yet.

## Follow-up gates

After this unit-level checkpoint passes, review integration into a dedicated upload-intake route. That later work must enforce limits before and during transfer and add concurrency-safe quota reservations for the already proposed Preview limits: at most 2 active UploadIntents concurrently, 10 intents per month, 20 GiB monthly new intake, and 50 GiB live source storage. Those controls must be tested in isolated PostgreSQL before any Preview provisioning.

## Acceptance criteria

- [ ] 5 GiB byte-limit utility added without buffering the full source.
- [ ] Declared-length validation rejects oversized and malformed values.
- [ ] Streamed-byte validation rejects overflow and cancels upstream.
- [ ] Synthetic unit tests pass.
- [ ] Typecheck passes.
- [ ] No cloud, database, deployment, or Production changes.
