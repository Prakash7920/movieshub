# Phase 4.9.8.9 — Expired UploadIntent recovery

## Status

**PASS — implementation and isolated CI verified on 2026-12-07; independent review required.** This checkpoint adds a recoverable lease and a database-backed expiry service. It does not add a public upload route, provider adapter, scheduled cloud job, or enable real-media intake.

## Lease and progress model

- New ACTIVE UploadIntents start with a 15-minute inactivity lease.
- As source chunks are consumed, the provider-agnostic intake wrapper persists monotonic progress checkpoints. It writes the first checkpoint immediately and then checkpoints after at least 1 MiB of additional data or 30 seconds of elapsed stream activity.
- Each accepted checkpoint extends the lease by 15 minutes.
- Final stream progress is checkpointed before completion/failure finalization.
- An intent whose lease has elapsed cannot be renewed.
- Recovery selects only ACTIVE intents whose lease deadline is at or before the supplied time, with a bounded batch size of at most 100.

The existing `transferredBytes` field now doubles as a durable progress high-water mark while the intent is ACTIVE. If the process crashes between checkpoints, the month ledger retains the last persisted checkpoint, not an estimate of uncheckpointed bytes. The exact amount may therefore be conservative by up to one checkpoint interval/window.

## Concurrency and ledger safety

Every state transition locks `PreviewUploadQuota` first, followed by the UploadIntent row(s), then monthly ledger rows in sorted UTC-month order. Recovery releases one active slot and the full live-byte reservation for each expired intent. Monthly intake is corrected from expected bytes to the last durable transferred-byte checkpoint. Monthly intent count is not refunded.

The recovery operation is bounded and retry-safe. It updates only rows still ACTIVE and still past lease expiry; concurrent/repeated runs cannot release the same reservation twice. A later invocation drains further expired rows after the batch limit.

## Scope boundaries

No periodic scheduler is wired in this checkpoint. The recovery function is a server-side service primitive for a separately authorized Preview job to invoke. No Neon Preview/Production database, GCS, Mux, cloud scheduler, real media, or public endpoint is touched. Existing upload-route, provider provisioning and per-work rights decisions remain separate gates.

## Verification

`npm run test:media-expiry` ran against the isolated PostgreSQL 16 CI service and passed all 6 tests. It covers lease creation, monotonic checkpoints, lease renewal, the expiry boundary, durable progress accounting, concurrent retry, bounded batch draining, and invalid limits. Existing quota tests passed 11/11; intake tests passed 11/11; streaming regression tests passed 10/10. Prisma validation and Client generation, all migrations on disposable PostgreSQL 16, TypeScript and the Vercel build all passed.

## Verification evidence

- PR #29: https://github.com/Prakash7920/movieshub/pull/29
- Verified head before this documentation-only evidence update: `9b18df7d69d20d153cdb3fcb00afe375edb4222a`.
- Preview quota + intake + expiry validation: https://github.com/Prakash7920/movieshub/actions/runs/47759896004 — SUCCESS.
- Streaming regression validation: https://github.com/Prakash7920/movieshub/actions/runs/47759895994 — SUCCESS.
- Vercel build validation: https://github.com/Prakash7920/movieshub/actions/runs/47759895981 — SUCCESS; Vercel commit status SUCCESS.
- Branch-push quota + intake + expiry validation: https://github.com/Prakash7920/movieshub/actions/runs/47759889739 — SUCCESS.

## Acceptance criteria

- [x] New reservations receive a 15-minute lease.
- [x] Stream activity persists monotonic progress checkpoints and renews the lease.
- [x] Expired leases cannot be renewed.
- [x] Recovery expires only ACTIVE intents whose lease is due.
- [x] Recovery releases active slots and live reservations exactly once.
- [x] Monthly intake retains only durable transferred-byte checkpoints; intent count remains charged.
- [x] Concurrent and repeated recovery invocations are idempotent.
- [x] Recovery batch size is bounded to 100.
- [x] Isolated PostgreSQL migration, quota/intake/expiry tests, Prisma validation/generation, TypeScript and Vercel build pass.
- [x] No scheduler, public upload route, cloud resource, connected database or Production change is made.

**Checkpoint result: TECHNICAL PASS — INDEPENDENT REVIEW REQUIRED. The recovery service is not scheduled yet; scheduler integration remains a separate Preview-only checkpoint.**
