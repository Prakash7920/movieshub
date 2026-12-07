# Phase 4.9.8.8 — Preview upload-intake orchestration

## Status

**PASS — provider-agnostic orchestration core and synthetic isolated CI verified on 2026-12-07.** This is a provider-agnostic server-side orchestration primitive. It does not expose an HTTP upload route or enable real-media intake.

## Scope and flow

`lib/media/preview-upload-intake.ts` coordinates the two previously verified controls:

1. Extract the user id from a trusted server-side NextAuth session shape.
2. Re-check the account in PostgreSQL and reject missing or banned users.
3. Validate the expected source size, optional Content-Length, and the 5 GiB maximum before reserving quota.
4. Reserve the project-wide UploadIntent and expected bytes before the source is consumed.
5. Enforce the streaming byte guard at the reserved byte count (which cannot exceed 5 GiB).
6. Pass the bounded stream and immutable UploadIntent id to an injected storage adapter. The adapter must consume the complete stream before resolving.
7. Mark the intent COMPLETED only when the stream ended and the consumed byte count exactly matches the reserved size.
8. On sink errors, stream overflow, premature sink return, or short input, cancel unfinished input and finalize the intent as FAILED with the bytes actually handed to the sink. The quota service then releases active/live reservations and retains the actual bytes in monthly intake accounting.

The orchestration layer never buffers the complete source. It measures bytes delivered to the injected sink, not bytes claimed by the caller.

## Adapter and route boundary

No GCS or Mux adapter exists in this checkpoint. Tests use in-memory synthetic streams and a synthetic sink only. The public upload HTTP route is intentionally not created: there is not yet an authorized provider/storage configuration or a completed per-work legal/rights gate. Do not wire this service to client traffic or real media until those separate approvals and provider controls exist.

A future route must call `getServerSession(authOptions)` on the server and pass that verified session to `runPreviewUploadIntake`. Never pass session identity from request JSON or trust a client-supplied user id. A future storage adapter must durably persist all bytes and resolve only after full consumption; merely draining and discarding a stream is not a valid production adapter.

## Verification plan

The dedicated `npm run test:media-intake` suite exercises:

- Missing session, malformed session identity, deleted user, and banned user rejection before reservation.
- Reservation visibility while the sink is consuming the stream.
- Successful exact-size transfer and COMPLETED finalization.
- Content-Length mismatch and over-5-GiB rejection before reservation.
- Actual stream overflow with upstream cancellation and FAILED finalization.
- Mid-stream sink failure with actual-byte accounting and reservation release.
- Sink early return with source cancellation and FAILED finalization.
- Short source rejection rather than false COMPLETED status.

The quota workflow deploys migrations only to its disposable PostgreSQL 16 service, then runs existing quota tests, the new orchestration tests, and TypeScript checks. No Neon, Preview database, Production database, GCP, Mux, or media provider is used.

## Verification evidence

- PR: https://github.com/Prakash7920/movieshub/pull/28
- Verified latest head: `3ff952665fb6aee46453a625c8db347345e165d6`.
- Preview UploadIntent quota + intake GitHub Actions run: https://github.com/Prakash7920/movieshub/actions/runs/47758374156 — existing quota tests 11/11; new intake orchestration tests 11/11; 0 failures; Prisma schema validation/client generation; all three migrations applied to disposable PostgreSQL 16; TypeScript passed.
- Streaming regression GitHub Actions run: https://github.com/Prakash7920/movieshub/actions/runs/47758374179 — 10/10 tests passed; TypeScript passed.
- Vercel build validation: https://github.com/Prakash7920/movieshub/actions/runs/47758374273 — SUCCESS.
- Vercel Preview status: SUCCESS.

## Acceptance criteria

- [x] Trusted session identity, active-user, deleted-user and banned-user checks pass before quota reservation.
- [x] UploadIntent reservation precedes sink consumption.
- [x] 5 GiB and reserved-byte streaming caps reject overflow and cancel upstream without forwarding the over-limit chunk.
- [x] Successful complete streams finalize as COMPLETED only after exact byte-count verification.
- [x] Failure paths cancel unfinished streams and finalize actual transferred bytes as FAILED, releasing active/live reservations.
- [x] Existing quota (11/11) and stream-limit (10/10) regression tests remain green.
- [x] New intake orchestration tests pass (11/11).
- [x] Prisma schema and all migrations validate/apply on isolated PostgreSQL 16; Prisma Client generation and TypeScript pass.
- [x] No public intake route, cloud resource, provider integration, connected database migration, real-media upload, or Production change.

**Checkpoint result: TECHNICAL ORCHESTRATION PASS — REVIEW REQUIRED; PUBLIC INTAKE, PROVIDER PROVISIONING AND REAL-MEDIA INTAKE REMAIN BLOCKED.**
