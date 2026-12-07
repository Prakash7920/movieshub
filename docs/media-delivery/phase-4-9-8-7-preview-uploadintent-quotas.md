# Phase 4.9.8.7 — Preview UploadIntent quota reservations

## Status

**PASS — isolated PostgreSQL model/service/tests verified on 2026-12-07.**

This checkpoint adds a project-wide, concurrency-safe reservation ledger for Preview UploadIntents. It does not expose an upload API, integrate GCS or Mux, or authorize real-media intake.

## Project-wide quota envelope

| Limit | Value |
| --- | ---: |
| Active UploadIntents at one time | 2 |
| Created UploadIntents per UTC calendar month | 10 |
| Monthly intake bytes | 20 GiB |
| Live plus active-reserved source bytes | 50 GiB |
| One source | 5 GiB |

GiB uses binary units (1 GiB = 1,073,741,824 bytes). Monthly periods are keyed by UTC calendar month (`YYYY-MM`). These limits are project-wide, not per-user.

## Reservation and finalization semantics

- A new intent reserves one active slot, its declared source bytes against the monthly intake budget, and the same bytes against live-source capacity before transfer starts.
- The singleton `PreviewUploadQuota` row is locked with `SELECT ... FOR UPDATE` for every reservation/finalization. This serializes concurrent requests before checking and mutating project-wide counters.
- A per-month ledger row is also locked and tracks the intent count and intake bytes for that UTC month.
- Intent count is not refunded on cancellation/failure; it measures monthly intent creation attempts.
- On finalization, monthly intake bytes are corrected from expected bytes to actual transferred bytes.
- A completed intent releases the active slot and keeps only actual transferred bytes in the live-source counter.
- A failed, cancelled or expired intent releases its active slot and live-source reservation; actual transferred bytes remain counted in monthly intake.
- Finalization is permitted only once from ACTIVE.
- The DB CHECK constraints prohibit negative counters, zero/negative expected source size, and transferred bytes above the intent's expected bytes.

## Implementation

- Prisma models: `PreviewUploadQuota`, `PreviewUploadMonth`, `UploadIntent`.
- A migration seeds exactly one project quota row with id `preview`.
- `lib/media/preview-upload-quota.ts` implements atomic reserve and finalize operations.
- Tests use disposable PostgreSQL 16 in GitHub Actions. They do not connect to Neon, Preview, Production or any user database.

## Test coverage

- Exact configured constants.
- Atomic reservation counters.
- Three simultaneous requests with only two successful active reservations.
- Ten-intent UTC monthly cap.
- Exactly 20 GiB monthly intake cap.
- Exactly 50 GiB live-source cap across multiple calendar months.
- Completion adjusts expected bytes to actual and preserves live bytes.
- Failure counts transferred bytes but releases live capacity.
- Duplicate finalization is rejected.
- 5 GiB per-source maximum and zero-byte rejection.
- UTC month-boundary behavior.

## Verification evidence

- PR: https://github.com/Prakash7920/movieshub/pull/27
- Quota GitHub Actions run: https://github.com/Prakash7920/movieshub/actions/runs/47754571334 — all 11 tests passed; Prisma validate/generate, isolated PostgreSQL migration deploy and TypeScript typecheck passed.
- Streaming regression run: https://github.com/Prakash7920/movieshub/actions/runs/47754571349 — all 10 tests passed and TypeScript typecheck passed.
- Vercel Preview status: SUCCESS.
- Verified implementation commit: `6f67ccb90d61bfbdb201c7c28f3e035a86cc5e67`.

## Explicitly out of scope

- No route, client, or UI currently calls these service functions.
- No upload transfer, GCS object, signed URL, Mux asset, or Mux ingest URL.
- No GCP bucket/service-account provisioning.
- No Neon migration or any connected database mutation.
- No Production or Vercel deployment change.
- No media deletion/takedown implementation. Any future source-deletion feature must decrement the live-source ledger transactionally.
- No legal/rights review is waived or marked complete by this technical checkpoint.

## Important integration constraints

Before a future Preview intake route can use this ledger, it must:
1. Authenticate the user and validate their account state.
2. Create the UploadIntent through `reservePreviewUploadIntent` before accepting body bytes.
3. Enforce the 5 GiB streamed byte guard from Phase 4.9.8.6 during transfer.
4. Finalize the intent with actual transferred byte count for every success, failure, cancellation or expiry path.
5. Ensure abandoned active intents expire and release active/live reservations using an audited cleanup path.
6. Ensure permanent source deletion decrements live-source bytes exactly once.
7. Keep the independent legal/rights and provider configuration gates in force.

## Acceptance criteria

- [x] Prisma schema validates and client generates.
- [x] Migration deploys to isolated PostgreSQL 16 only.
- [x] Concurrent reservation test proves at most two active intents.
- [x] Monthly intent and byte limits pass boundary tests.
- [x] Live source cap passes cross-month boundary test.
- [x] Finalization and release accounting tests pass.
- [x] Typecheck passes.
- [x] No Neon/Preview/Production DB, cloud resource, media upload or Production change. Only isolated PostgreSQL CI and PR Preview validation ran.
