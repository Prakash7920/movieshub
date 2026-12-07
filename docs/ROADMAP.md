# NexaFilm — Creator Video Platform Roadmap

**This is the single canonical roadmap and source of truth for NexaFilm.**

- Product: creator-driven video sharing platform
- Repository: `Prakash7920/movieshub`
- Rebuild branch: `rebuild/youtube-style-video-platform`
- Reviewed: 2026-12-06 (Asia/Kolkata)
- Playback checkpoint status: Phase 4.1 design PASS; Phase 4.2 policy implementation/tests PASS; Phase 4.3 resolver design PASS; Phase 4.4 typed persistence PASS; Phase 4.5 trusted context resolver + reviewer authority + share verification PASS; Phase 4.6 trusted reviewer/release write services + audit + isolated PostgreSQL tests PASS; Phase 4.7 owner-only unlisted share credential create/rotate/revoke + one-time reveal + isolated PostgreSQL tests PASS; Phase 4.8 immutable source-to-rendition version binding + isolated PostgreSQL tests PASS; Phase 4.9 Subtasks 4.9.1 immutable playback-context binding PASS and 4.9.2 exact-version provider-grant contract PASS; remaining Phase 4.9 work IN PROGRESS. Actual playback remains NO-GO.
- Status: **Phase 3.1 PASS; Phase 3.2 PASS; Phase 3.3 DESIGN PASS; Phase 3.4.1–3.4.8 PASS; metadata-only Draft Video API PASS; Creator Studio channel setup + draft form + Preview interaction/persistence verification PASS; Creator Draft → UploadIntent handoff design + implementation + CI + live Preview reservation/reload/cancel/quota-release verification PASS; Phase 3 hard-byte-cap feasibility DESIGN + TEST PLAN PASS; local deterministic byte-cap harness implementation + CI PASS; local HTTP ingress/backpressure harness implementation + CI PASS; raw HTTP/1.1 security tests PASS; full npm test 99/99 PASS with PostgreSQL integration enabled on disposable local PostgreSQL 18; Prisma validate/generate/migrations/status and TypeScript PASS; Vercel Preview READY; AWS customer-verification support request user-reported as submitted and awaiting response; SCP restriction independently remains unresolved; non-AWS Cloudflare Workers + R2 gateway feasibility review PASS; local Worker + Miniflare R2 simulation fixture + TypeScript + 21 proof checks PASS on commit `c25ad4824e4cdffe1a8bc94d4258c11b0ccb474a`; remote Cloudflare edge/R2 proof NOT RUN; remote proof approval/cost/decommission plan PREPARED in `docs/PHASE_3_CLOUDFLARE_REMOTE_PROOF_APPROVAL.md` but NOT APPROVED for execution; Cloudflare Account ID identified from owner-provided screenshot; existing `movieshub` Worker has no active routes; R2 Paid subscription activation verified by Cloudflare Dashboard screenshot 2026-12-06 (row shows “R2 Paid”, renews Jan 6, 2027); R2 Overview screenshot shows zero current Class A/Class B operations, 0 B storage and $0.00 billable usage for displayed period; successful read-only R2 bucket inventory GET returned total_count 0; Workers Free remains Active; user deferred all further purchases (including Workers Paid at $5/month plus usage) until final consolidated cost review; Workers Free CPU feasibility JS baseline AT RISK in two earlier Workerd runs; native DigestStream local prototype + benchmark PASS in workflow #11 (28 listed checks); full NexaFilm CI #437 PASS; native digest p95 vs JS baseline improved 4.1×/4.4×/5.3× for 1/8/64 MiB; 5 MiB non-final multipart chunk-size benchmark local PASS in workflow #19 (30 named checks), completing 5 MiB part 1 + 1 MiB final part in all configurations; JS baseline 256 KiB hash p95 87.0 ms, local screen p95 97.10 ms; native DigestStream 64 KiB/256 KiB/1 MiB digest p95 6.55/5.00/4.55 ms, local screen p95 6.55/5.00/5.55 ms; 256 KiB best balanced local candidate (stream wall p95 74.55 ms); loopback HTTP bridge fragmented all client write sizes into 4 KiB Worker chunks, so this sender comparison was discarded; final controlled Worker-internal synthetic ReadableStream benchmark asserted exact chunk boundaries and completed true 2-part object; full NexaFilm CI #457 PASS; actual HTTP ingress/coalescing + remote Cloudflare CPU remain UNVERIFIED and Workers Free compatibility AT RISK; local timings include stream-writer scheduling/backpressure and are not Cloudflare CPU telemetry; upload capabilities and byte transfer remain NO-GO; Preview runtime database health PASS; migration-owner DIRECT_URL CLI verification remains unverified; Production untouched**

## Product goal

Build a reliable video community where viewers discover content and creators own channels, upload videos, build audiences, and interact safely. The product follows the creator-driven video-sharing model: channels, videos, community interaction, discovery and creator tools.

## Delivery rules

- Exactly one active task at a time.
- Define acceptance criteria before implementation.
- Do not start the next task until the current task has verified evidence.
- Record PASS/FAIL against the exact commit, environment, and test evidence.
- Do not repeat already-passed tasks unless a new change invalidates the evidence.
- No Production changes, paid provider resources, uploads, payments, public playback, or data migration without separate scoped approval.
- Demo data must be labelled; mock behavior must never be described as live functionality.

## Phase 0 — Repository reset and new product foundation
**Status: IMPLEMENTED — PR #20 approved; merge pending**

1. Replace the previous product surface with the new creator-video experience.
2. Remove obsolete application routes, data models, provider adapters, payment flows, seeds, tests and documentation from the rebuild branch.
3. Retain only reusable identity, account security, validation, audit, email and developer foundations.
4. Establish a clean video-platform Prisma schema and a fresh migration baseline.
5. Publish one canonical product vision, architecture and roadmap.
6. Verify that the rebuild source tree contains only current video-platform routes, models and reusable foundations.
7. Preserve repository history for rollback; use a new dedicated database for the video platform.

**Exit criteria:** source-tree audit passes; new schema validates and its fresh baseline applies in disposable CI; tests, TypeScript and build pass; existing databases and deployment resources remain untouched.

## Phase 1 — Product design system and core viewer experience
**Status: IN PROGRESS — Phase 1.1 PASS; Phase 1.2 PASS**

- Premium but original video-platform visual identity.
- Mobile-first application shell: top search, responsive sidebar/bottom navigation, creator action, profile menu.
- Home feed with editorial discovery, creator/channel context, watch metadata and meaningful skeleton/empty/error states.
- Search results, category/topic filters and channel pages.
- Video detail/watch experience with a truthful unavailable/processing state until the secure media plane is ready.
- English/Tamil localization and accessibility acceptance.

**Acceptance:** responsive screenshots at 390px, 768px, 1024px and 1440px; keyboard/screen-reader checks; no dead links; UI test coverage; strong visual consistency.

## Phase 2 — Identity and channel ownership
**Status: COMPLETE — Phase 2.2 channel creation PASS; Phase 2.3 public channel profile and owner-only update foundation PASS; Phase 2.4 owner-facing settings UI PASS**

- Verified account lifecycle, password recovery/change, session revocation and rate limits.
- One channel per owner at first; unique handle, profile image, banner, description and public channel page.
- Channel creation/editing and owner-only settings.
- Authorization tests for owner, another user, admin and banned account.

**Acceptance:** channel ownership and handle uniqueness enforced in service and database; account settings remain isolated; audit events cover privileged actions.

### Phase 2.2 — Authenticated channel creation foundation
**Status: PASS — verified account-only channel creation endpoint and transactional audit foundation implemented.**

- Added `POST /api/channels`; ownership is always derived from the authenticated server session, never from request data.
- The service re-reads the account inside the Prisma transaction and rejects missing, banned or unverified accounts. Verified USER, ADMIN and SUPERADMIN accounts may create one channel; elevated roles do not bypass account-safety checks.
- Handle policy trims and lowercases values, accepts 3–48 ASCII lowercase letters/digits with single hyphen separators, and rejects reserved application routes/names.
- Strict payload validation rejects `ownerUserId` and unknown properties. Names and descriptions are length-bounded and trimmed.
- The existing `Channel.ownerUserId` and `Channel.handle` unique database indexes enforce one channel per owner and global handle uniqueness. Prisma unique-race errors are converted to safe 409 owner/handle conflicts.
- `CHANNEL_CREATED` audit records are written through the existing audit helper inside the same transaction as channel creation.
- Added 12 channel creation tests; full suite: **32 passed, 0 failed**. TypeScript, Prisma schema validation and Next.js production build: **PASS**.
- Tests use an isolated fake Prisma transaction because the dedicated video-platform database is not yet provisioned and no local PostgreSQL runtime is available. Actual database concurrency/migration integration is therefore not claimed; correctness relies on the existing unique indexes and transaction rollback semantics.
- No migration, Production, existing database, upload, payment or playback changes were made.

**Phase 2.2 exit: PASS.**

### Phase 2.3 — Database-backed public channel profile and owner-only update
**Status: PASS — public profile read projection and owner-only profile update API foundation implemented.**

- The public `/channels/[handle]` route now reads active persisted channels first; explicitly labelled sample/demo channel routes remain as fallbacks when no persisted channel exists.
- Public channel data includes channel name, handle, description, subscriber count and at most 24 published videos. Video rows are filtered to `PUBLIC` + `READY` + non-null `publishedAt`; private storage keys, provider references and owner IDs are not selected or exposed.
- Added `GET /api/channels/[handle]` with a limited public projection and short shared-cache policy.
- Added `PATCH /api/channels/[handle]` for owner-only profile edits (name and description only). The server session supplies the actor; the service rechecks account existence, email verification and banned status, verifies channel ownership, and applies an owner-constrained update.
- ADMIN/SUPERADMIN roles do not grant permission to edit another creator's channel; an administrator may edit only their own channel.
- `CHANNEL_PROFILE_UPDATED` audit events are recorded in the same transaction as the profile update. Client attempts to set owner, handle, status or storage keys are rejected by strict validation.
- Added 13 channel-profile tests. Full suite: **45 passed, 0 failed**. TypeScript, Prisma schema validation, production build and `git diff --check`: **PASS**.
- Tests use isolated mocked Prisma delegates/transactions. No dedicated video-platform PostgreSQL database is provisioned, so real SQL execution, integration tests and concurrent DB mutation tests are not claimed.
- No schema migration, database provisioning, Production, upload, media-provider, payment or public-playback changes were made.

**Phase 2.3 exit: PASS.**

### Phase 2.4 — Owner-facing channel profile settings UI
**Status: PASS — owner-facing settings UI implemented and local build/security gates passed.**

- Replaced the `/studio` placeholder with a session-protected creator workspace. The server resolves a channel only by the authenticated session user's `ownerUserId`; no browser-supplied identity or public profile endpoint is used to discover ownership.
- Existing channel owners can edit the channel name (2–100 characters) and description (up to 2,000 characters, including clearing it). Handle is displayed read-only and links to the public channel page.
- The form uses the existing owner-only `PATCH /api/channels/[handle]` endpoint and displays saving, validation, API error, success and no-unsaved-changes states. It does not report success unless the API returns the updated channel.
- Added English and Tamil UI copy. If the signed-in user has no persisted channel, Studio explains that profile editing is unavailable until a channel exists; it does not fall back to demo/sample channels.
- Upload, avatar/banner, media storage, publication and playback controls are intentionally absent.
- Final verification: `npm run typecheck` **PASS**; `npm test` **45 passed, 0 failed**; `npx prisma validate` **PASS**; `npm run build` **PASS** (24/24 static pages generated, `/studio` listed as a dynamic route); `git diff --check` **PASS**.
- Auth gate smoke check against the local production server: signed-out `GET /studio` returns **307** to `/auth/login?callbackUrl=%2Fstudio`.
- The authenticated owner read/write interaction could not be exercised end-to-end because the dedicated NexaFilm database is not provisioned. Existing owner-only PATCH/service tests are mocked Prisma tests; no real SQL update is claimed.
- No schema migration, database provisioning, Production changes, media storage, uploads, publication or playback were performed.

**Phase 2.4 exit: PASS (local implementation and automated verification; live DB persistence remains an explicit environment limitation).**

## Phase 3 — Creator Studio and safe upload lifecycle

**Status: IN PROGRESS — Phase 3.1 architecture/threat model PASS; Phase 3.2 provider/policy evaluation PASS; Phase 3.3 logical data model/authorization contract DESIGN PASS; Phase 3.4.1–3.4.8 PASS; no storage provider or byte-transfer capability enabled.**

- Creator Studio dashboard and staged upload experience.
- Server-created upload intents with owner binding, idempotency, quotas, expiry and audit trail.
- Resumable transfer only to private quarantine storage; no browser-visible storage credentials.
- Independent object/version/checksum verification; durable outbox and idempotent job dispatch.
- Isolated quarantine, format validation, malware checks, media probing and transcoding.
- Asset versioning, retries, cancellation, deletion, reconciliation and retention rules.
- Processing progress and clear creator-facing state; upload readiness never means publication.

**Phase 3.1 — Upload intent architecture and threat model: PASS (design only).** See `docs/UPLOAD_INTENT_SECURITY_DESIGN.md` for trust boundaries, lifecycle/state models, logical data contract, idempotency, provider requirements, threat matrix and implementation gates. No upload capability or provider was enabled.

**Phase 3.2 — Storage and processing provider evaluation: PASS (provisional decision only).**

- Added `docs/UPLOAD_PROVIDER_EVALUATION.md` comparing Mux, Cloudflare Stream, Bunny Stream and AWS S3/MediaConvert against upload security, resumability, source retention, processing, delivery, pricing and operational complexity.
- Preferred candidate: private S3 source/quarantine (proposed ap-south-1) plus Mux Basic on-demand processing/delivery. S3 retains the exact creator source; Mux receives only a time-limited signed source URL after independent quarantine verification.
- The selection is conditional: S3 multipart whole-object byte enforcement and Mux S3-URL ingest at the proposed maximum size must be proven before implementation. Residency, contracting and measured cross-provider costs also require confirmation.
- Proposed beta values for review: 4 GiB source file, 120-minute duration, source up to 4K/60fps, 1080p initial playback ceiling, one active upload and three unfinished intents per account, 24-hour intent lifetime, 15-minute signed part URLs and a 30-day deletion recovery window. These are design proposals, not active restrictions.
- No provider account, paid plan, bucket, API key, secret, source integration, upload route, database/schema migration, provisioning or Production change was made.

**Phase 3.2 exit: PASS — research and provisional architecture selection only.** No provider has been activated and uploads remain disabled.

**Acceptance for implementation:** invalid, oversized, malformed, replayed, expired and unauthorized uploads denied; private objects never publicly reachable; multipart byte caps, state transitions, races, cleanup and worker isolation tested. Public upload remains gated on Trust & Safety/legal review.

**Phase 3.3 — UploadIntent data model, quota ledger, outbox and owner authorization: DESIGN PASS.** See `docs/UPLOAD_INTENT_DATA_MODEL.md` for the logical UploadIntent/part-plan/reservation/quota-window/account-usage/outbox contracts, transaction boundaries, owner-bound authorization matrix and design-level abuse test plan.

- UploadIntent ownership is immutable and resolved from the authenticated session; each action rechecks verified/non-banned account, active owned channel and video-to-channel binding. Admin roles do not bypass creator ownership.
- Idempotency uses owner-scoped key hashes + request fingerprints. Quota reservation/commit/release is exactly once, concurrent counters use atomic DB updates, and outbox events are written transactionally with state changes and processed idempotently.
- Fixed multipart part plans, exact per-part/final size verification and provider object version/checksum binding are specified. This does not prove pre-acceptance byte caps.
- **S3 browser multipart remains NO-GO** until a real browser/provider proof shows oversized part bodies are rejected before excess bytes are accepted. If not, use a trusted streaming gateway or another provider-native hard byte-range policy. No browser upload capability is issued while this gate is unresolved.
- No Prisma schema, migration, database provisioning, API route, storage provider, secret, upload, worker or Production change was made.
- Dedicated NexaFilm database and separately approved migration/use remain prerequisites for implementation.

**Phase 3.4.0 — Dedicated creator-platform database provision: PASS.**

- Project: `nexafilm-creator-platform` — ID `curly-bread-04068700`
- Region: `aws-ap-southeast-1` (Singapore); PostgreSQL 17
- Default branch: `main` — ID `br-frosty-band-bi0p30lr`
- Database: `nexafilm`; owner role: `nexafilm_owner`
- Read-write compute endpoint: `ep-mute-fog-biynjhjt`; autoscaling 0.25–1 CU

Old E2E/restore projects are retired from the active NexaFilm creator-platform configuration but preserved untouched as historical/rollback evidence. The new default branch could not be protected because the current plan has reached its protected-branch limit; no plan upgrade was attempted.

**Phase 3.4.1 — Fresh creator-platform baseline migration: PASS (2026-11-29).**

- Applied only `prisma/migrations/20261129010000_video_platform_init/migration.sql` to the new project/main/nexafilm target.
- The migration SQL and standard `_prisma_migrations` history row were applied together in one database transaction.
- Migration history: name `20261129010000_video_platform_init`; SHA-256 `462dbe76745af4c44ab9bb4f1ae87046779c0cef06c238690dac504b9f7eb826`; finished; not rolled back; applied steps = 1.
- Verified 19 application tables exactly match the 19 current Prisma models, plus `_prisma_migrations`; 14 enums; 28 foreign keys; 69 application indexes plus the migration-history index; zero legacy OTT tables.
- Prisma CLI `migrate diff` on an isolated rehearsal branch reported an empty migration (no schema drift). **The Prisma CLI `migrate deploy` command itself was not run**: SQL and the standard Prisma history row were applied atomically through Neon, then independently verified.
- One isolated `phase-3-4-1-prisma-rehearsal` branch remains as verification evidence; it is not default and is not connected to the app. The separate raw SQL rehearsal branch was discarded.
- No Vercel Preview or Production `DATABASE_URL` / `DIRECT_URL`, local environment file, API route, provider, upload capability, worker, playback or publication path was changed.

See `docs/PHASE_3_4_DATABASE_READINESS.md` for exact target details, migration evidence and limitations.

**Phase 3.4.2 — UploadIntent persistence schema and main migration: PASS (2026-11-30).**

- Added Prisma models for `UploadIntent`, `UploadPartPlan`, `UploadQuotaReservation`, `UploadQuotaWindow`, `UploadAccountUsage` and `OutboxEvent`, with four corresponding lifecycle enums.
- Database-level constraints enforce positive/non-negative sizes and counters, valid quota windows and quota bounds, reservation terminal-state timestamps, observed-part size presence and outbox lease/publish consistency.
- Composite foreign keys enforce channel-owner, video-channel, reservation-intent-owner and reservation-window-owner consistency. Parent ownership and quota evidence use restrictive deletion; part-plan rows cascade only with their upload intent.
- Exact migration: `prisma/migrations/20261129120000_upload_intent_persistence/migration.sql`; SHA-256 `690628eef32d1cf2b92c8437aa307d5de03cb88fd10932019410d96b4db53b9d`.
- Prisma schema validation and client generation PASS; `npm test` 45/45 PASS; TypeScript PASS; Next.js production build PASS; `git diff --check` PASS.
- The exact migration was first rehearsed on a disposable Neon branch. Prisma CLI schema drift comparison returned an empty migration. The rehearsal catalog showed 26 tables including `_prisma_migrations`, 18 enums, 37 foreign keys, 99 indexes, 20 CHECK constraints and zero legacy OTT tables. The rehearsal branch was discarded before main apply.
- After separate user approval of the exact migration and target, its 42 SQL statements and matching `_prisma_migrations` history row were applied atomically in one Neon transaction (43 statements total) to project `curly-bread-04068700` / branch `br-frosty-band-bi0p30lr` (`main`) / database `nexafilm`.
- Main read-back confirms 26 total tables (25 application tables + `_prisma_migrations`), 18 enums, 37 foreign keys, 99 indexes, 20 CHECK constraints and zero legacy OTT tables. All six new persistence tables exist and are empty.
- Migration history confirms the exact migration name/checksum, a finished timestamp, no rollback timestamp and `applied_steps_count=1`.
- **The Prisma CLI `migrate deploy` command itself was not run**; the exact migration SQL and standard Prisma history row were applied atomically through Neon's transaction workflow.
- No Preview or Production `DATABASE_URL` / `DIRECT_URL`, API route, provider, bucket, secret, upload capability, worker, playback, publication or Production resource was changed. PR #20 remains open and unmerged. Old E2E/restore databases remain untouched.
- Browser byte transfer remains disabled until the separate storage-edge hard-byte-cap proof or approved trusted-gateway gate passes.

**Phase 3.4.2 exit: PASS — exact migration applied to the approved main/nexafilm database and read-back verified.**

**Phase 3.4.3 — Metadata-only UploadIntent creation: PASS (2026-11-30).**

- Added authenticated `POST /api/studio/uploads`. Same-origin, bounded JSON, strict metadata schema, owner/network rate limits and a required idempotency header are enforced before the service runs.
- The service re-reads the session actor in PostgreSQL, requires verified/non-banned status, resolves only the actor's ACTIVE channel and binds the supplied video through a compound video-ID/channel-ID lookup requiring PRIVATE + DRAFT.
- Owner-scoped idempotency key is stored only as an HMAC digest. A canonical metadata/policy fingerprint returns the original intent for a same-payload retry and maps a changed payload to 409 without an additional reservation.
- A serializable transaction creates the server-generated intent/quarantine key, contiguous exact-size immutable part plan, original UTC quota-window reservation, atomic account active-intent increment and audit record. Bounded retries cover serialization and conditional-update races. No partial transaction is committed.
- The endpoint returns a safe `no-store` intent projection only; it does not return storage keys, provider references, hash material or an upload capability.
- Provisional admission values in this code: 4 GiB per intent, 64 MiB target part size, 3 unfinished intents, 24-hour intent expiry, and 12 GiB/day quota (provisional 3 × 4 GiB). The daily quota requires product/cost review before open beta.
- New PostgreSQL CI tests cover exact part/reservation/account/audit writes, idempotency replay and conflict, concurrent same-key creation, cross-owner/video mismatch, unverified/banned/inactive channel denials, quota boundary/rollback, three-intent concurrency ceiling and safe API output.
- Verification on branch commit `25783f216d650f3e25637404376bac372a1a7c38`: GitHub Actions [#46298496640](https://github.com/Prakash7920/movieshub/actions/runs/46298496640) **SUCCESS** — disposable PostgreSQL migration/status, full tests, TypeScript and Next.js build all PASS. Vercel Preview [READY](https://movieshub-ata74zlcx-nexa-cead.vercel.app); Vercel status SUCCESS.
- No Prisma schema/migration, dedicated Neon main data, Preview/Production database environment variables, provider, storage bucket/secret, signed URL, upload worker, outbox dispatcher, byte transfer, playback, Production resource or PR merge was changed. PR #20 remains open/unmerged; legacy OTT/E2E/restore databases stay untouched.

**Phase 3.4.3 exit: PASS — the metadata-only create transaction and API are implemented and verified.**

**Phase 3.4.4 — Owner-scoped UploadIntent status, cancellation and expiry settlement: PASS (2026-12-01).**

- Added authenticated `GET /api/studio/uploads/[id]` and same-origin-protected `DELETE /api/studio/uploads/[id]`.
- Server re-reads the session actor, requires verified/non-banned status and an ACTIVE actor-owned channel, and queries the intent by route ID + session owner + resolved channel. Cross-owner and missing IDs return safe 404.
- GET returns a private/no-store status projection only. Channel IDs, storage keys, provider IDs, checksums, object versions and capability expiry are never disclosed.
- DELETE cancels only eligible unexpired RESERVED/ISSUED intents. If RESERVED/ISSUED/RECEIVED is already expired, DELETE and GET settle it as EXPIRED. Repeated/terminal requests do not repeat quota effects.
- Compare-and-set and serializable transaction atomically transition state, release the RESERVED ledger row once, subtract bytes from the exact stored quota-window row, decrement active-intent count only if positive, write audit evidence and enqueue one deduplicated cleanup outbox event.
- Transaction conflicts retry against the latest persisted state. Any ledger/counter mismatch aborts the transaction instead of committing partial settlement. GET-triggered expiry is opportunistic; a scheduled expiry sweeper is not included.
- No outbox dispatcher/provider cleanup worker was created; the outbox record is a durable future cleanup request only.
- Verification on branch commit `3fe22a2a3a27902f574e6c498e06d48a49575361`: GitHub Actions [#46544124353](https://github.com/Prakash7920/movieshub/actions/runs/46544124353) **SUCCESS**. Disposable PostgreSQL migration/status, all **63 tests** (63 passed, 0 failed), TypeScript and Next.js production build PASS. Tests include owner isolation, cancel replay, expiry across RESERVED/ISSUED/RECEIVED, a prior-UTC-day quota-window release, and concurrent status-expiry/DELETE settlement.
- Vercel Preview [READY](https://movieshub-n8mar0kt2-nexa-cead.vercel.app); deployment `dpl_7LqL7iYXwqoQGCAhBUwncimeBi68`; Vercel check SUCCESS. Build route table lists both `/api/studio/uploads` and `/api/studio/uploads/[id]`.
- No Prisma schema/migration, dedicated Neon main data, Preview/Production DB environment variables, storage provider, bucket, secret, capability, byte transfer, worker, dispatcher, playback, Production resource or PR merge was changed. PR #20 remains open/unmerged; legacy OTT/E2E/restore databases remain untouched.

**Phase 3.4.4 exit: PASS — owner-scoped status and exactly-once cancellation/expiry settlement implemented and verified.**


**Phase 3.4.5 — Preview-only creator-platform database connection readiness: PASS (inspection only).** The intended creator-platform Git branch, canonical Neon target and missing Preview-specific wiring were confirmed without modifying configuration.

**Phase 3.4.6 — Preview-only creator-platform database connection: PASS.** Created isolated Neon child branch `phase-3-4-6-preview-connection`, provisioned `nexafilm_app_preview`, configured branch-specific Preview `DATABASE_URL` and restricted `DIRECT_URL`, deployed the creator-platform branch and verified the live Prisma health endpoint. The runtime role has CRUD on application tables only, no migration-history access, no schema CREATE and no TRUNCATE. Production remained untouched.

**Phase 3.4.7 — Preview Prisma runtime CRUD and branch-isolation verification: PASS.** Prisma Client generated from the exact creator-platform branch commit. Synthetic User/Profile/Channel/Video records passed create/read/update/delete and cascade cleanup in an isolated operator sandbox. All matching fixture counts are zero on both Preview and canonical main; main migration checksums remain unchanged. The disposable sandbox was stopped. No schema migration, storage, byte transfer, playback or publication was enabled. Full evidence: `docs/PHASE_3_4_DATABASE_READINESS.md`.

**Phase 3.4.8 — Preview migration-owner boundary and branch schema-drift verification: PASS (read-only database-side rehearsal).** Preview and parent main have the same two finished migration records and matching source-file SHA-256 checksums. Neon schema comparison reports 26 matching public tables, zero views and no structural DDL drift; the only branch diff is the intended Preview runtime-role ACL/default grants. The app role cannot create in public or read/write migration history; the owner role owns the 26 tables and can manage migration metadata. No migration or role change was made. Prisma CLI status/diff could not run because the Vercel Sandbox API returned HTTP 403 and no local CLI/network fallback was available; this limitation is recorded rather than claimed as a CLI pass. Full evidence: `docs/PHASE_3_4_DATABASE_READINESS.md`.

**Preview runtime database connectivity — PASS (2026-12-01; user-confirmed live response).** The user confirmed that Vercel `DIRECT_URL` was saved for Environment `Preview` and Git branch `rebuild/youtube-style-video-platform`, then redeployed. The latest Preview `/api/health` response supplied by the user was `{"status":"ok","database":"ok"}`, confirming that the deployed application can reach the isolated Preview database through its runtime connection (`DATABASE_URL`). The application-runtime role remains restricted to CRUD on application tables; the migration login and `SET ROLE nexafilm_migration_owner` boundary were separately verified on Neon.

**Remaining migration-specific limitation — Preview `DIRECT_URL` CLI status not independently verified.** The Vercel integration continues to return HTTP 403 for environment metadata and deployment reads, so the saved secret value could not be independently read back and Prisma CLI `migrate status` through Vercel's `DIRECT_URL` was not executed. The user's screenshot confirms the Preview target and branch but the secret is write-only. Do not run `prisma migrate deploy` until a read-only Prisma CLI status check using the migration login confirms the configured `DIRECT_URL`. Keep `DATABASE_URL` on `nexafilm_app_preview`. No schema migration, data change, or Production change was made. Full evidence and limitations: `docs/PHASE_3_4_DATABASE_READINESS.md`.

**Phase 3 — metadata-only Draft Video creation API: PASS (2026-12-01).** Added authenticated `POST /api/studio/videos`. It resolves the creator and ACTIVE channel only from the authenticated session, rechecks verified/non-banned account status inside a transaction, and creates only `PRIVATE` + `DRAFT` videos with `publishedAt = null`. Strict metadata validation rejects client-supplied owner/channel/state/visibility/publication fields; same-origin, bounded JSON and user/network rate limits run before the service. A `VIDEO_DRAFT_CREATED` audit record is written in the same transaction. The safe response omits channel/owner IDs and storage/provider references. No schema migration or media capability was added.

**Acceptance evidence — branch commit `1381236ddfc71e325af8380ed2ee4c05fcb68343`:** GitHub Actions [run #46687151517](https://github.com/Prakash7920/movieshub/actions/runs/46687151517) **SUCCESS** — disposable PostgreSQL fresh migration/status, all **70 tests** (70 passed, 0 failed), TypeScript and Next.js production build PASS. Vercel status for the same commit: **SUCCESS** ([deployment](https://vercel.com/nexa-cead/movieshub/AtsSE4TZEcVggeChCg12LjH8RCvS)). Tests use isolated CI PostgreSQL and clean their fixtures; no draft was created in the dedicated Neon Preview or main database.

**Creator Studio — channel setup prerequisite: PASS (implementation, CI and Preview interaction, 2026-12-02).** The original empty state linked to Account Settings even though that page only edits profile/password details. Added `CreateChannelForm` directly to the authenticated `/studio` no-channel state and removed the misleading link. The form collects channel name, unique lowercase handle and optional description, auto-suggests a handle from the name, supports English and Tamil, and submits only to the existing `POST /api/channels` endpoint. The server rechecks session identity, verified-email and non-banned status, enforces one channel per owner and unique handles, and writes the existing channel audit event. Successful creation refreshes Studio so the channel profile and draft composer become available. The header's “Sign In” label is static and is not a reliable indicator of session state.

**Acceptance evidence — branch commit `12a823bc7ec21328443a964bdf4f3333409ba68d`:** GitHub Actions [run #46718183697](https://github.com/Prakash7920/movieshub/actions/runs/46718183697) **SUCCESS** — Prisma validation/generation, disposable PostgreSQL migration/status, unit tests, TypeScript and Next.js production build all PASS. Vercel Preview status is **READY** for this commit: [branch Preview](https://movieshub-git-rebuild-youtube-style-video-platform-nexa-cead.vercel.app) ([deployment details](https://vercel.com/nexa-cead/movieshub/6jtMGAgpwhzNdYjwyr69XQFSrw3D)). No account/channel was created by CI; no database migration or Production change occurred.

**Creator Studio — metadata-only Draft Video form: PASS (implementation, CI and Preview persistence, 2026-12-02).** Added `StudioDraftVideos` to `/studio` with title, description, Standard/Short format, language, category and tags. It submits to the existing `POST /api/studio/videos` route, adds the returned draft to the list immediately, and shows recent server-loaded drafts scoped to the authenticated creator's channel where `status=DRAFT`, `visibility=PRIVATE` and `publishedAt=null`. English and Tamil strings are supplied. The UI explicitly says this saves metadata only: no video file upload, storage, processing, playback or publication is enabled.

**Acceptance evidence — branch commit `de1ff51430bf96f4e0ffebb1f7f770a1a7c70d17`:** GitHub Actions [run #46689174924](https://github.com/Prakash7920/movieshub/actions/runs/46689174924) **SUCCESS** — Prisma validation/generation, disposable PostgreSQL migration/status, tests, TypeScript and Next.js production build all PASS. The final channel-setup/docs commit `7cd85072c976728f4a76a98bb04e200a4d49e22d` also passed both GitHub push and PR CI runs [#46718713474](https://github.com/Prakash7920/movieshub/actions/runs/46718713474) and [#46718726669](https://github.com/Prakash7920/movieshub/actions/runs/46718726669); Vercel Preview is **READY** ([deployment](https://vercel.com/nexa-cead/movieshub/EyhBfiaGpNn6J2yseXfuArccgKqt)). No media capability or schema migration was added.

**Preview interaction/persistence evidence — user-confirmed 2026-12-02:** The user completed channel setup, created one draft, refreshed Studio, and confirmed the saved item remained. Uploaded Preview screenshot shows **1** item in “Your private drafts”: **Kanmani Song**, with **Draft** and **Private** labels and category **Entertainment**. This verifies the creator-channel prerequisite and metadata-only draft list round trip in the isolated Preview environment. This user test created the channel and draft records in Preview only; it did not create any records in Production or canonical main.

**Phase 3 Creator Studio checkpoint exit: PASS.** Next work must remain on the canonical Phase 3 roadmap and preserve the explicit NO-GO gates for media byte transfer, public storage, processing, playback and publication. The next bounded task is to design the creator-facing UploadIntent handoff from a private draft, without issuing upload credentials or accepting bytes until the storage/provider security gates are separately proven and approved. Production and canonical main remain untouched.

**Creator Draft → UploadIntent handoff — DESIGN PASS (2026-12-02).** Added `docs/CREATOR_UPLOAD_HANDOFF_DESIGN.md` defining the creator-facing flow from an existing PRIVATE/DRAFT video to the existing metadata-only `POST /api/studio/uploads` endpoint, with owner-scoped status and cancellation via `GET/DELETE /api/studio/uploads/[id]`. The design maps the current request/response contract, idempotency, reservation/expiry behavior, error mapping, mobile UI, server-side draft/intent hydration, and safe recovery. It explicitly requires metadata-only file selection (name/size/MIME declaration only), same-key retry behavior, and an owner/video-scoped single-active-intent guard before UI release.

The design identifies the current code accurately: create reserves quota and inserts a `RESERVED` intent but returns no storage key, provider reference or upload capability; status/cancel are owner-scoped; there is no intent collection endpoint, capability issuance, byte transfer, completion verifier, provider integration or worker/dispatcher. The current 4 GiB / 64 MiB / 3 active intents / 12 GiB daily / 24-hour values are admission defaults and remain provisional, not provider guarantees or approved open-beta policy.

**No implementation or infrastructure change in this checkpoint:** no code, Prisma schema/migration, database data, provider, bucket, secret, upload capability, bytes, worker, playback, publication, Production or PR merge was changed.

**Task outcome: PASS — completed below.** The metadata-only Creator Studio handoff and server-side one-active-intent-per-draft guard were implemented and verified with CI and live Preview reservation/reload/cancel/quota-release evidence. No upload capability or byte transfer was enabled.

**Phase 3 — Creator Draft → UploadIntent metadata-only handoff: implementation + CI PASS; live Preview interaction pending (2026-12-02).** The creator draft cards now expose a metadata-only reservation panel backed by the existing `POST /api/studio/uploads`, `GET /api/studio/uploads/[id]` and `DELETE /api/studio/uploads/[id]` routes. The panel reads only browser file name, size and reported MIME type, immediately clears the input and submits bounded JSON with an `Idempotency-Key`; it never sends a File object or file bytes. The server-rendered Studio page loads owner-scoped active reservation summaries using a safe projection that excludes internal storage/provider fields. Reload status uses the existing GET route; expiry settlement and cancellation use the already-tested lifecycle service.

The create service now checks for an existing non-terminal intent on the same owner/video after idempotent replay and before quota reservation, within the existing SERIALIZABLE transaction. Different idempotency keys for one active draft return HTTP 409. Bounded transaction retries re-check the guard after serialization conflicts. Account quota concurrency tests use distinct drafts so the one-active-per-video invariant is independently tested.

**Acceptance evidence — latest implementation commit `88caf9142733ea2774fa48ef8d653829746ea9d8`:** GitHub Actions push [#46725129313](https://github.com/Prakash7920/movieshub/actions/runs/46725129313) and PR [#46725145154](https://github.com/Prakash7920/movieshub/actions/runs/46725145154) **SUCCESS** — Prisma validation/generation, disposable PostgreSQL migration deploy/status, unit tests (including sequential and five-way concurrent different-key same-draft tests, plus a static no-file-bytes test), TypeScript and Next.js production build all PASS. A preceding PR test run [#46724608172](https://github.com/Prakash7920/movieshub/actions/runs/46724608172) exposed one losing concurrent request returning generic `capacity_race` after bounded Serializable retries. The final implementation now performs an owner/video active-intent read after retry exhaustion and returns the stable `video_intent_exists` 409 when the winning reservation exists. The same concurrency test and full CI pass on `88caf914`. Vercel Preview [READY](https://vercel.com/nexa-cead/movieshub/8g319ETWoUJWAVmobjCmVMSbTdb7); branch URL [movieshub rebuild Preview](https://movieshub-git-rebuild-youtube-style-video-platform-nexa-cead.vercel.app/studio).

**Live Preview acceptance — PASS (2026-12-02).** The user completed the metadata-only reservation and reload check in the isolated Preview Studio, then cancelled the reservation. Read-only Preview database verification independently confirms the complete lifecycle:

- The selected source metadata created one `RESERVED` UploadIntent for **2,159,922 declared bytes** (`video/mp4`). The same intent remained persisted for the user's post-reload check.
- Following the user's cancellation, that intent is `CANCELLED`; its `UploadQuotaReservation` is `RELEASED`; the associated `UploadQuotaWindow.reservedBytes` returned from **2,159,922 to 0**; and `UploadAccountUsage.activeIntentCount` is **0**.
- The lifecycle emitted exactly one `UPLOAD_INTENT_CANCELLED` audit row and exactly one `UPLOAD_INTENT_CLEANUP_REQUESTED` outbox event for this intent. The cancellation path's conditional state transition and reservation release prevent a second quota decrement.
- The source video still reads `DRAFT`, `PRIVATE`, and `publishedAt = null`. No media bytes were transferred or stored.

**Latest Preview reliability fix — PASS (commit `02185b2d19c7668a39e33fbabbdb737226c16614`).** Preview logs had identified a 5-second Prisma interactive-transaction timeout during reservation creation. The create transaction now explicitly uses `maxWait: 5,000 ms` and `timeout: 15,000 ms`; the route has a 30-second function duration and is configured for the Singapore region. No schema change or migration was needed for this fix.

**Acceptance evidence:** GitHub Actions push run [#46799021555](https://github.com/Prakash7920/movieshub/actions/runs/46799021555) and PR run [#46799029497](https://github.com/Prakash7920/movieshub/actions/runs/46799029497) both **SUCCESS** — Prisma validation/generation, fresh migrations and status against disposable CI PostgreSQL, unit tests (including the transaction-timeout regression), TypeScript and Next.js production build all PASS. Vercel Preview deployment `dpl_3xqwZ4KAeFFe5mwNxYux8vkTKYwC` is **READY** and the Vercel commit status is **SUCCESS**. PR #20 remains open and unmerged.

**Phase 3 — Creator Draft → UploadIntent metadata-only handoff exit: PASS.** The reservation/reload/cancel round trip and exactly-once quota release are verified. No schema migration, provider, bucket, secret, upload capability, byte-transfer route, worker, playback or publication was added. The isolated Preview contains the cancelled intent and its audit/outbox evidence; canonical main and Production remain untouched.

**Phase 3 — hard-byte-cap feasibility review and proof plan: DESIGN + TEST PLAN PASS (2026-12-02).** Added `docs/PHASE_3_HARD_BYTE_CAP_FEASIBILITY.md` after reviewing the current S3/Mux provisional decision, UploadIntent security contract and current official AWS/Vercel documentation.

- S3 browser POST policies support a `content-length-range` condition on uploaded content and can constrain the generated object key and expiry. This is a credible single-request exact-size candidate, but the reviewed docs do not prove that an over-limit browser body is terminated before all excess bytes cross the network. This path is not resumable.
- S3 multipart supports pause/resume and independent part uploads. AWS documents a required `Content-Length` for UploadPart, but the reviewed docs do not prove that the exact part length is cryptographically bound to each browser presigned URL and rejected before excess bytes are accepted. The generic 5 GiB part ceiling is not NexaFilm's planned 64 MiB limit; completion-time checks are too late.
- A separate trusted streaming gateway is the fallback if the signed per-part limit cannot be proven. It must count actual streamed bytes, enforce `min(declaredBytes, policyMaxBytes)`, apply backpressure and abort incomplete storage work on overflow, underrun, timeout or cancellation. It must not proxy through the current Vercel Function route.
- Current Vercel docs state a 4.5 MB default Function request-body limit and a 20 MiB Public Beta opt-in requiring 4 GB Performance memory on Pro/Enterprise. This is not a 4 GiB ingress gateway.
- No provider proof, account, paid plan, bucket, key, secret, integration, migration, capability, upload-byte transfer, worker, playback, Production resource or deployment environment change was made.

**Current decision:** browser multipart transfer remains **NO-GO**. Keep S3 + Mux as a conditional architecture. First proof, after separate approval, is an 8 MiB browser/raw-client UploadPart test with Content-Length in SigV4 signed headers, including one-byte-over, one-byte-under, missing/altered length, alternate framing, replay and abort. Also test an S3 POST policy boundary as a non-resumable alternative. If multipart enforcement fails, design the trusted gateway; do not weaken the cap.

**Checkpoint exit:** PASS for feasibility research and a reproducible proof plan only. Provider-edge enforcement is **NOT PROVEN**.

**Phase 3 — isolated AWS proof-environment deployment package: PREPARED; not deployed (2026-12-02).** Added `infra/aws/phase3-bytecap-proof.yaml` and `docs/PHASE_3_AWS_PROOF_ENVIRONMENT.md`. The CloudFormation template defines a private versioned bucket with Block Public Access, bucket-owner-enforced ownership, SSE-S3 encryption, TLS-only bucket policy, proof-prefix IAM role with one exact trusted principal and external ID, one-day incomplete multipart abort and three-day proof object/version expiry. It creates no upload capabilities, app secrets, endpoints, workers or byte transfers. YAML parsing passed locally; AWS CloudFormation validation and deployment have not run because no AWS infrastructure connector/credentials are available in this session. No AWS resources have been created.

**AWS deployment is deferred.** The connected personal AWS account currently has an explicit Organizations SCP denial, so no stack deployment or AWS resource creation is attempted. The approved sequence has been changed to an AWS-independent local test first.

**Current single task:** implement and run the deterministic local streaming byte-cap harness described in docs/PHASE_3_LOCAL_BYTE_CAP_HARNESS.md. Acceptance is limited to the in-process byte counter and test sink: exact-size acceptance, one-byte overflow, underrun, policy maximum, missing/mismatched Content-Length, cancellation, source disconnect and isolated concurrent sessions. Record the exact CI evidence before marking PASS.

A local PASS does not establish HTTP ingress termination, browser behavior, S3 presigned-part enforcement or provider-side persistence limits. Real network/provider proof remains a separate future checkpoint; no upload capability or byte-transfer endpoint may be enabled before that proof.


## Phase 3 — Local deterministic byte-cap harness (AWS-independent)

**Status: PASS — implementation and full GitHub CI verification completed for commit `6b2c64eb6324b15698ccd965561bb5f61cad83f4`.**

- Test-only in-process implementation lives under `tests/`; it is not imported by application routes or a production storage adapter.
- A synthetic AsyncIterable feeds an in-memory sink. It counts actual chunk bytes, bounds sink writes to the server-reserved amount, rejects underflow/overflow and aborts incomplete test state on cancellation or source failure.
- Tests cover exact boundary, one-byte overflow, underflow, policy ceiling, Content-Length mismatch/absence, matching header with an oversized body, cancellation, disconnect and isolated concurrent sessions.
- GitHub Actions run [#46924341933](https://github.com/Prakash7920/movieshub/actions/runs/46924341933): **SUCCESS**. Prisma validation, Prisma Client generation, disposable PostgreSQL migrations/status, full unit-test command, TypeScript and Next.js build all passed.
- Vercel Preview status: **SUCCESS** for commit `6b2c64eb6324b15698ccd965561bb5f61cad83f4`.
- PR #20 remains open and unmerged; canonical main and Production remain untouched.

**Interpretation gate:** this proves only the in-process byte-counter/sink contract. It does not prove network-level early termination, backpressure, browser framing or provider-edge enforcement. Upload capabilities and byte-transfer routes remain NO-GO.

## Phase 3 — Local HTTP ingress/backpressure harness (AWS-independent)

**Status: PASS — implementation and full GitHub CI verification completed for commit `a7a99f099ecb715a510c8eafcef6e3590cc3e3cd`.**

- Test-only server lives under `tests/helpers`; the test binds only to loopback `127.0.0.1` on an ephemeral port and exposes only `/__test_only/byte-cap`. It is not imported by application routes.
- Synthetic HTTP requests cover exact Content-Length, chunked transfer without Content-Length, one-byte overflow, underflow, larger/smaller declared Content-Length, policy ceiling, serial sink writes, client disconnect and concurrent session isolation.
- The in-memory sink records the maximum bytes accepted, committed bytes, abort count and overlapping writes; overflow/underflow/disconnect cannot commit incomplete sink state.
- GitHub Actions run [#46926002331](https://github.com/Prakash7920/movieshub/actions/runs/46926002331): **SUCCESS**. Prisma validation, Prisma Client generation, disposable PostgreSQL migration deploy/status, unit tests, TypeScript and Next.js production build all passed.
- Vercel Preview status: **SUCCESS**; deployment [5X8tepgT8vZyFF8kmi4ZLUm7WEs5](https://vercel.com/nexa-cead/movieshub/5X8tepgT8vZyFF8kmi4ZLUm7WEs5) completed.
- PR #20 remains open and unmerged; canonical main and Production remain untouched.

**Interpretation gate:** this proves local Node HTTP request-stream behavior and sink bounds only. It does not prove browser compatibility, reverse-proxy/load-balancer behavior, internet/kernel ingress termination, or storage-provider enforcement. Upload capabilities and byte-transfer routes remain NO-GO.

**Phase 3 — Raw HTTP/1.1 framing and early-rejection tests: PASS (full local repository test suite; 2026-12-02).**

- Added raw-socket coverage for invalid `Expect: 100-continue`, conflicting Content-Length + Transfer-Encoding, duplicate Content-Length fields, and truncated chunked requests. Ambiguous requests are rejected before request-session/sink resolution; truncated input cannot commit and aborts exactly once.
- Full repository `npm test` executed against the exact branch source commit `8ed6aae56119c2834aee86be9bafdab1cb58b3ad` in an isolated Vercel Sandbox: **99 passed, 0 failed, 0 skipped**. This includes the database-backed DraftVideo, UploadIntent creation and UploadIntent lifecycle suites, plus all 13 local HTTP harness scenarios.
- Test database: disposable local `nexafilm_video_test` PostgreSQL **18** instance inside the temporary sandbox. Both repository migrations were applied to this empty local database with `prisma migrate deploy`; `prisma migrate status` reported up to date. No Neon, Preview or Production database was used.
- `npm install` (including Prisma Client generation), `npx prisma validate`, migration deploy/status, `npm test` and `npm run typecheck`: **PASS**. Test run used Node.js v24.22.3, which satisfies the package engine requirement (Node >=20.10.0).
- Vercel Preview for the same commit: **READY** — [deployment](https://movieshub-7vyyjs0ov-nexa-cead.vercel.app). This build is separate from the test run. GitHub Actions did not provide a run record for this commit, so no GitHub CI success is claimed.
- No application upload route, AWS, external storage, provider secret, byte-transfer capability, worker, publication path, canonical main or Production resource was changed. The sandbox database and test fixtures were isolated from NexaFilm's actual databases.

**Phase 3 raw HTTP/1.1 checkpoint exit: PASS — local full test suite and type checking verified.**

**Phase 3 — AWS S3 provider-edge proof readiness: BLOCKED by an explicit Organizations SCP (read-only investigation, 2026-12-02).**

- STS identity verification succeeded for the connected personal AWS account (account suffix `0159`); the active assumed role is `AccountFullAccessRole`.
- `DescribeOrganization` confirms the account is in an AWS Organization with all features enabled.
- IAM inspection confirms the role has AWS-managed `AdministratorAccess`, no inline role policies and no permissions boundary. IAM policy simulation nevertheless returns **explicitDeny** for `cloudformation:CreateStack` and `s3:CreateBucket`.
- A direct CloudTrail denial response explicitly identifies an **explicit deny in a service control policy**, with policy ID `p-emxegzdk`, as the blocker for `cloudtrail:LookupEvents`. This establishes an Organizations SCP restriction, not a missing AdministratorAccess attachment.
- The connected role cannot inspect the policy or its attachment path: `organizations:ListParents` and `organizations:ListPoliciesForTarget` both return AccessDeniedException. The SCP document and whether the deny is inherited from an OU/root therefore remain unverified.
- Follow-up read-only identity check confirms the connected member account ends in `0159`, while the Organization management account ends in `0817`; the user is not connected as the management-account principal. A bounded administrator request has been prepared at [docs/PHASE_3_AWS_SCP_ADMIN_REQUEST.md](./PHASE_3_AWS_SCP_ADMIN_REQUEST.md).
- User confirmed access to the management account's registered contact mailbox. Read-only Gmail search found two AWS-origin messages dated 2026-12-02: `Welcome to AWS - Your Account with Free Plan is Ready` and `Customer verification failed`. Neither message includes account ID `0817` or Organization ID `o-zhp3sy84cu`, so their precise account association remains unconfirmed. AWS official India account guidance says a failed verification must be corrected in account settings and the selected name must exactly match the accepted document; AWS sign-in guidance documents root-user password reset through `Forgot password?` when the root email is accessible. See [AWS India account verification](https://docs.aws.amazon.com/accounts/latest/reference/managing-accounts-india.html) and [AWS sign-in troubleshooting](https://docs.aws.amazon.com/signin/latest/userguide/troubleshooting-sign-in-issues.html).
- **User-reported update (2026-12-05):** an AWS Support request has been submitted to resolve the incorrect customer-verification name shown as `Status Alcoholic` instead of the user's confirmed legal name. Ticket/reference number was not provided. Keep the customer-verification correction waiting on AWS Support; do not resubmit the incorrect name. This support request is separate from the Organizations SCP denial and does not by itself authorize stack or bucket creation.
- No resources were created; no IAM/SCP policy was changed; no stack/bucket was deployed; no paid resources, secrets, uploads or byte-transfer capabilities were enabled.

**Readiness decision: AWS proof deployment NO-GO.** The organization management-account administrator must inspect SCP `p-emxegzdk` and, if appropriate, provide a separately authorized isolated proof account or a narrowly scoped approved exception. Do not attempt to bypass the SCP or use a different principal to evade the organization control.

**Phase 3 — non-AWS local Worker + R2 simulation: PASS (2026-12-05).** The test-only fixture under `tests/fixtures/cloudflare-r2-local` passed TypeScript and 21 proof checks using `wrangler dev --local` with Miniflare's local R2 binding. Exact 64 MiB Content-Length and chunked requests, actual-byte counting, streaming SHA-256, exact manifest/ETag binding, 4 GiB/64-part plan and final remainder, owner/part/expiry/replay rules, concurrent same-part rejection, +1/−1 byte failures, disconnect abort and no whole-request buffering were verified. The local emulator's ETag is treated as opaque; this does not prove deployed R2 ETag format.

No remote R2 bucket, public Worker deployment, app upload route, database, Production resource or creator byte-transfer capability was created or enabled. The account owner subsequently activated the R2 Paid subscription (renewal shown as 2027-01-06); that billing subscription does not create a bucket or deploy a Worker. Local Wrangler/Workerd processes and `.wrangler/proof-state` were cleaned up. Remote public-edge and real R2 provider persistence remain unproven.

**Phase 3 — actual local HTTP Request.body bounded-coalescing benchmark: PASS (2026-12-06, local only).** Source commit 8a39753250e81d13d36a201e4bad4c0de166bc3a. Local Worker workflow [#23](https://github.com/Prakash7920/movieshub/actions/runs/47667536663) SUCCESS; full NexaFilm CI [run](https://github.com/Prakash7920/movieshub/actions/runs/47667542285) SUCCESS. On the actual loopback HTTP Request.body path, Workerd input was median 1,306 chunks × 4 KiB for each 5 MiB non-final part. Bounded aggregation produced 80 × 64 KiB, 20 × 256 KiB or 5 × 1 MiB output chunks; staging-buffer peaks stayed at or below 64 KiB / 256 KiB / 1 MiB. Local digest/screening p95 was 7.65 ms / 7.65 ms at 64 KiB, 5.00 ms / 5.55 ms at 256 KiB, and 4.55 ms / 5.00 ms at 1 MiB. Stream-wall p95 was 123.15 / 125.80 / 111.40 ms respectively. Every run completed the 5 MiB non-final + 1 MiB final multipart object, verified SHA-256/ETag/manifest and exact 6 MiB object size. Coalesced overflow, underflow and disconnect each aborted once. **256 KiB remains the balanced memory/CPU candidate; 1 MiB is the faster local latency alternative with 4× staging capacity.** These are local Workerd/Miniflare elapsed times, not Cloudflare CPU telemetry or remote edge evidence. Workers Free remains AT RISK / UNVERIFIED; remote Cloudflare resources, creator upload capabilities and Production remain NO-GO. No next checkpoint is started by this completion record.
**Phase 3 — Cloudflare read-only account inventory: PASS for Workers/subdomain/R2 bucket metadata; Billing Read remains BLOCKED (2026-12-06).** The Cloudflare connector returned the existing `movieshub` Worker with `routes: null`, confirmed a configured Workers subdomain, and successfully returned an empty R2 bucket inventory (`total_count: 0`). The subscriptions API returned HTTP 403 / error 10000 because the connector lacks the accepted `billing:read` scope; reconnect UI reported “Requested scopes are not allowed for connector.” Dashboard screenshot evidence records R2 Paid renewing 2027-01-06 and Workers Free Active, but API billing verification remains blocked. Do not request Billing Write. Cloudflare connector feedback was submitted (ID `4ae30087-6766-46e3-aa2e-ae38a0d8fd8b`).

No billing setting, subscription, Worker, route, bucket, binding, secret, application database, upload capability, media bytes or Production resource was created or changed during this read-only checkpoint. The remote 8 MiB provider proof and creator uploads remain **NO-GO**. See `docs/PHASE_3_CLOUDFLARE_REMOTE_PROOF_APPROVAL.md` Section 11 for the detailed evidence and scope limitations.

## Phase 4 — Secure playback and viewer engagement
**Status: Phase 4.1 design PASS; Phase 4.2 policy implementation + tests PASS; Phase 4.3 resolver design PASS; Phase 4.4 typed release/share persistence + isolated PostgreSQL tests PASS; Phase 4.5 trusted context resolver + authority verification + isolated PostgreSQL tests PASS; Phase 4.6 trusted reviewer/release write services + audit + isolated PostgreSQL tests PASS; Phase 4.7 owner-only unlisted share credential create/rotate/revoke + one-time reveal + isolated PostgreSQL tests PASS; Phase 4.8 immutable source-to-rendition version binding + isolated PostgreSQL tests PASS; Phase 4.9 version-bound playback API/provider-grant work IN PROGRESS; real playback remains NO-GO.**

- **Phase 4.1 DESIGN PASS (2026-12-06):** provider-neutral access-control design recorded in `docs/PHASE_4_PLAYBACK_AUTHORIZATION_DESIGN.md`.
- **Phase 4.2 IMPLEMENTATION + CI PASS (2026-12-06):** pure server-input authorization policy and fake-only delivery contract added in `lib/playback/`; test-only fake adapter in `tests/helpers/fake-playback-delivery-adapter.ts`; 19 focused denial/positive-path tests in `tests/playback-authorization.test.ts`. Implementation evidence: `docs/PHASE_4_PLAYBACK_AUTHORIZATION_IMPLEMENTATION.md`.
- The policy denies unless video and asset are READY, channel ACTIVE, owner and signed-in viewer are eligible, publication rules pass, and separate explicit ALLOW moderation and copyright decisions are present with an authorized reviewer assertion. PRIVATE is owner-only; UNLISTED requires a server-validated share credential for non-owners. Grant request scope is one video/asset, HLS manifest/variant/segment/subtitle classes and at most five minutes.
- **Phase 4.3 DESIGN PASS (2026-12-06):** server-side trusted context resolver design and data dependencies recorded in `docs/PHASE_4_PLAYBACK_CONTEXT_RESOLVER_DESIGN.md`.
- **Phase 4.4 IMPLEMENTATION + ISOLATED POSTGRESQL TESTS PASS (2026-12-06):** added `VideoPlaybackReleaseDecision` with independent `MODERATION`/`COPYRIGHT` gates, `ALLOW`/`HOLD`/`REMOVE`, versioned reason/authority evidence, same-video source-case references, sequential supersession history and append-only database protection. Added `VideoShareCredential` with SHA-256 hash-only storage, UNLISTED-video/owner checks, expiry, revocation and rotation constraints. Evidence: `docs/PHASE_4_PLAYBACK_PERSISTENCE.md`.
- **Phase 4.5 IMPLEMENTATION + ISOLATED POSTGRESQL TESTS PASS (2026-12-06):** implemented `createPlaybackContextResolver` and default server resolver in `lib/playback/playback-context-resolver.ts`; reusable share-secret hash/format helpers in `lib/security/share-secret.ts`; explicit case-scoped `PlaybackReviewerCapabilityAssignment` model and database migration. See `docs/PHASE_4_PLAYBACK_CONTEXT_RESOLVER_IMPLEMENTATION.md`.
- Reviewer authority is no longer inferred from role names: a release ALLOW must have a current, non-revoked, non-expired assignment matching the exact moderation case or copyright claim, reviewer ID, capability and authority-policy version. The database restricts assignment grants to a different active verified ADMIN/SUPERADMIN grantor; the reviewer must be an active verified account. Moderation reviewers must match the case assignee and cannot be the video owner. Copyright reviewers must match the claim reviewer and cannot be the claimant or video owner. ADMIN/SUPERADMIN status alone never grants release authority.
- The resolver uses the validated server session and reloads viewer, owner, video, channel, asset, decision history, case/claim and share-credential facts inside a short `RepeatableRead` transaction. A malformed session-shaped identity is denied rather than treated as anonymous. Only a contiguous decision chain's current head is considered; revoked/expired assignment, HOLD/REMOVE, an active moderation case or open/needs-information/reviewing copyright claim fails closed.
- Phase 4.9.1 strengthens the Phase 4.5 upload check: a READY asset must match the latest immutable source-version row and its exact completed upload receipt (object version, digest, verified bytes, MIME type and timestamps). At least one rendition tied to that exact source ID, asset, video and digest must exist. Only the newest revision per profile is selected; a missing rendition returns `RENDITION_NOT_BOUND`. These references remain server-internal.
- Unlisted verification hashes the supplied 256-bit bearer secret and performs an indexed lookup bound to the requested video and current owner, checking revocation and expiry. Raw secret and stored hash are absent from the returned context. Share verification attempts are rate-limited to **30 per 15-minute window**; the future server handler must supply a trusted server-derived `rateLimitIdentifier`. Supplying a share secret for PUBLIC or PRIVATE content is rejected.
- **Phase 4.5 verification:** GitHub Actions push [#47674971179](https://github.com/Prakash7920/movieshub/actions/runs/47674971179) SUCCESS and PR [#47674977997](https://github.com/Prakash7920/movieshub/actions/runs/47674977997) SUCCESS. Both passed Prisma schema validation/generation, fresh disposable PostgreSQL migrations/status, full unit/integration suite (**137 passed, 0 failed, 0 skipped**), TypeScript and Next.js build. The resolver PostgreSQL suite ran **17 subtests**, including session identity, both release gates, reviewer assignment/authority, source-version binding, unlisted secret validity/wrong-video/expiry/revocation, PRIVATE owner-only, open-claim blocking and rate-limit denial. Vercel commit status: SUCCESS.
- **Still NO-GO:** there is no playback HTTP/API route, player integration, real provider adapter/grant, HLS manifest/segment delivery or media path. Phase 4.8 now stores immutable source and rendition versions; Phase 4.9 must consume those exact records before any delivery authorization.
- **No Preview/Production database migration, Neon data mutation, provider resource, billing setting, runtime secret, upload activation, grant, source URL or media bytes were changed.** The new migrations were applied only to the disposable PostgreSQL instances created by GitHub Actions. PR #20 remains open and unmerged.

**Acceptance before real playback:** the route and provider grant must bind the exact immutable source-version and rendition-version IDs/object versions/digests. HLS child-resource authorization, cache isolation, revocation and end-to-end tests must pass before playback can be enabled.

**Phase 4.5 exit: PASS (resolver + reviewer authority checks + share-secret verification + source-version binding + isolated PostgreSQL tests + push/PR CI + Vercel).**

### Phase 4.6 — Trusted reviewer and release-decision write services
**Status: IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + PUSH/PR CI + VERCEL PASS (2026-12-06).**

- Added `lib/playback/playback-write-services.ts` with `grantPlaybackReviewerCapability`, `revokePlaybackReviewerCapability` and `appendPlaybackReleaseDecision` services. The services are server-only functions; no HTTP route or playback API calls them.
- Reviewer grants require a different active, email-verified ADMIN/SUPERADMIN grantor and an active, verified reviewer who is the exact current case assignee or copyright-claim reviewer. Reviewers cannot be the video owner; copyright reviewers cannot be the claimant. An existing active assignment conflicts. Scope and expiry are checked before a new immutable assignment row is written.
- Revocation is administrator-only, one-way and conditional on the assignment still being active. The database trigger remains the final guard against changing assignment identity/scope or deleting history.
- Release decisions require a non-owner active, verified reviewer with a current, unexpired, non-revoked assignment matching the exact source case/claim, capability and authority-policy version. The source must belong to the same video, be in a closed state and remain assigned to the actor. Other open moderation cases or active copyright claims for that video/gate block a decision.
- Decisions are appended to the existing per-video/per-gate sequence; the service validates the chain head and appends the next sequence with `supersedesDecisionId`. It never updates/deletes prior decision rows. Database constraints/triggers remain authoritative for sequence, source scope and append-only behavior.
- Each grant, revocation and release-decision write records a `AdminAuditLog` event with non-sensitive metadata inside the same Prisma transaction. A failed audit write rolls back the associated privileged mutation.
- Transaction-scoped PostgreSQL advisory locks serialize assignment-scope and release-chain writes. `ReadCommitted` isolation is used so a waiting writer reads the previous writer's committed chain head after acquiring the lock. Database constraints still protect uniqueness and append-only invariants.
- Added `tests/playback-write-services.test.ts` and enabled it only through `NEXAFILM_PLAYBACK_WRITE_DB_TESTS=true` in the GitHub Actions job, which applies all migrations to a fresh disposable PostgreSQL service. Six nested subtests cover grant authorization and atomic audit, one-time revoke and audit, both gate types and sequential supersession, revoked/non-reviewer/owner/source denials, concurrent sequence serialization, and expiry/evidence validation.
- No Prisma schema or SQL migration was needed; this checkpoint uses the existing Phase 4.4/4.5 tables, partial unique indexes and database guards. The test database is disposable CI PostgreSQL only.
- **Verification on commit `41b971e284e9073a1a60dcebd57039121ea57b99`:** GitHub Actions push [#47676619079](https://github.com/Prakash7920/movieshub/actions/runs/47676619079) **SUCCESS**; PR [#47676625732](https://github.com/Prakash7920/movieshub/actions/runs/47676625732) **SUCCESS**. Each run passed dependency install, Prisma schema validation/generation, fresh disposable PostgreSQL migration deploy/status, **144/144 tests**, TypeScript and Next.js production build. The new Phase 4.6 PostgreSQL suite passed all **6 nested subtests**. Vercel Preview status **SUCCESS**: [deployment](https://vercel.com/nexa-cead/movieshub/7dLK9ooC8g4qc7rwKBpt7jUxW7g2).
- **No Preview/Production/Neon database changes, migration, provider resource, upload, media grant, playback route, HLS delivery or media bytes were performed.** PR #20 remains open and unmerged.

**Phase 4.6 exit: PASS (trusted write services + same-transaction audit + isolated PostgreSQL tests + push/PR CI + Vercel).** See `docs/PHASE_4_PLAYBACK_WRITE_SERVICES_IMPLEMENTATION.md` for the checkpoint evidence and boundaries.

### Phase 4.7 — Owner-only unlisted share-credential services
**Status: IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + PUSH/PR CI + VERCEL PASS (2026-12-06).**

- Added `lib/playback/share-credential-services.ts` with `createShareCredential`, `rotateShareCredential` and `revokeShareCredential`. These are server-side functions only; no HTTP route, share-link UI or playback API is connected.
- Create and rotate generate a cryptographically random 32-byte (256-bit) bearer secret, return the raw secret only in that successful operation's response, and persist only its lowercase SHA-256 hash in `VideoShareCredential.tokenHash`. There is no read/reveal-again operation.
- All three operations re-read the actor and target video in PostgreSQL. The actor must be the exact channel owner, email-verified and not banned; the video must currently be `UNLISTED`. PRIVATE/PUBLIC videos and non-owners are denied.
- Initial creation is allowed only when the credential chain is empty. Rotation requires the owner-supplied `expectedCredentialId` to match the current chain head; stale concurrent rotations conflict. An active prior credential is revoked and the new child is inserted in the same transaction. Rotating a previously revoked head appends a fresh child without reviving any prior secret. Omitted expiry preserves the current head's expiry; an explicit expiry is validated.
- Revocation is owner-only, one-way and applies only to the current active chain head. Repeated or stale revocation conflicts. Existing database triggers and unique indexes remain final persistence guards.
- The service verifies one root, no forks/cycles, every row belongs to the same video/current owner, at most one unrevoked credential, and any unrevoked row is the head. Transaction-scoped PostgreSQL advisory locks serialize mutations per video.
- Create, rotate and revoke events are written to `AdminAuditLog` inside the same transaction as the credential mutation. Audit metadata contains no raw bearer secret or token hash; if the audit write fails, the credential mutation rolls back.
- Added `tests/share-credential-services.test.ts`; enabled only with `NEXAFILM_SHARE_CREDENTIAL_DB_TESTS=true` in GitHub Actions. Eight PostgreSQL subtests cover first creation and one-time reveal/hash-only storage, owner/verified/unbanned/UNLISTED gates, expiry validation, atomic rotation and stale retry, rotation after prior revocation, owner-only one-time revoke and audit, concurrent first-time create, and concurrent rotation with the same expected head.
- No Prisma schema or SQL migration was needed. Tests ran only against the fresh disposable PostgreSQL service created and destroyed by GitHub Actions.
- **Verification on commit `264d74bfd580592508391b41b19b5007eded5a5e`:** GitHub Actions push [#47677816234](https://github.com/Prakash7920/movieshub/actions/runs/47677816234) **SUCCESS**; PR [#47677820766](https://github.com/Prakash7920/movieshub/actions/runs/47677820766) **SUCCESS**. Each run passed dependency installation, Prisma validation/generation, fresh disposable PostgreSQL migration deploy/status, full test suite (**153 passed, 0 failed**), TypeScript and Next.js production build. The Phase 4.7 PostgreSQL suite passed all **8 nested subtests**. Vercel Preview status **SUCCESS**: [deployment](https://vercel.com/nexa-cead/movieshub/G5LRpepNroG3mcd4NTQ3tmaoXUoP).
- **No Preview/Production/Neon database changes or migrations, provider resources, share-link UI, playback route, media grant, HLS delivery or media bytes were created or changed.** PR #20 remains open and unmerged.

**Phase 4.7 exit: PASS (owner-only share credential create/rotate/revoke + one-time reveal + same-transaction audit + isolated PostgreSQL tests + push/PR CI + Vercel).** See `docs/PHASE_4_UNLISTED_SHARE_CREDENTIAL_IMPLEMENTATION.md` for checkpoint evidence and boundaries.

### Phase 4.8 — Immutable source-to-rendition version binding
**Status: IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + CI PASS (2026-12-06).**

- Added `VideoAssetSourceVersion` and `VideoRenditionVersion` with exact source identity, storage object-version identifiers, SHA-256 digests, byte counts and MIME metadata.
- Each immutable source version is bound to one completed, verified `UploadIntent` and the matching `VideoAsset` snapshot. PostgreSQL checks the upload state, source object version, checksum, verified byte count, timestamps, asset identity and sequential source version number.
- Each rendition is bound by a composite foreign key to the exact source-version ID, asset ID, video ID and source SHA-256. PostgreSQL independently checks this binding and sequential revision numbers for each source/profile chain.
- Added server-side append services in `lib/playback/asset-rendition-version-services.ts`. Source facts and rendition source identity are read from PostgreSQL, not accepted from caller-supplied values. Transaction-scoped advisory locks serialize source and rendition revisions.
- PostgreSQL rejects UPDATE, DELETE and TRUNCATE for both lineage tables. Historical renditions remain attached to their original source version when a newer source upload is appended.
- Added `tests/asset-rendition-version-binding.test.ts`, gated by `NEXAFILM_ASSET_LINEAGE_DB_TESTS=true`. Nine nested cases cover verified source binding, denial of incomplete/mismatched uploads, sequential version guards, exact rendition binding, source replacement without retargeting, cross-asset/hash denials, concurrent append serialization and append-only protection.
- **Verification on commit `ca312f8e9a49686ca2b085938aa644ebdf08391b`:** GitHub Actions [push run #47679888296](https://github.com/Prakash7920/movieshub/actions/runs/47679888296) **SUCCESS**; Prisma schema validation/generation, fresh disposable PostgreSQL migration deploy/status, full suite (**163 passed, 0 failed, 0 skipped**), TypeScript and Next.js production build all passed. Vercel Preview status **SUCCESS**: [deployment](https://vercel.com/nexa-cead/movieshub/EmMLCzN383bfmNFHRFUF5GpmQn25).
- Tests ran only on the fresh PostgreSQL 16 service created and destroyed by GitHub Actions. No Production, Neon or persistent Preview database was migrated or mutated. No prior source lineage was backfilled. PR #20 remains open and unmerged.
- **Still NO-GO:** no upload worker activation, HTTP route, player, provider integration, provider grant, signed URL, HLS manifest/segment delivery, media bytes or public playback was added. The Preview deployment is a build/status check only.

**Phase 4.8 exit: PASS (immutable source snapshot + exact composite rendition binding + append-only PostgreSQL guards + isolated integration tests + CI + Preview build).** See `docs/PHASE_4_8_ASSET_RENDITION_VERSION_BINDING.md` for full evidence.

### Phase 4.9 — Version-bound playback API and provider grant
**Status: IN PROGRESS — Subtasks 4.9.1, 4.9.2, 4.9.3 PASS; Subtask 4.9.4 provider/cost/security review PASS with AWS S3 + MediaConvert + CloudFront as the technically preferred architecture, conditional on a proof-of-concept and owner approval. Real provider delivery, HLS child-resource authorization, cache isolation and grant revocation remain NO-GO.**

- **Subtask 4.9.1 PASS on commit `e441d51e5495e75970ff124699b7f5ee1bc2dd48`:** a READY `VideoAsset` must match the latest immutable `VideoAssetSourceVersion` and its exact completed `UploadIntent` receipt. The resolver selects only the newest immutable `VideoRenditionVersion` revision per profile and rejects missing/unbound renditions. Isolated PostgreSQL resolver tests verify the lineage and missing-rendition denial. CI #47684568651 passed 164/164 tests; Prisma, migrations, TypeScript and Next build PASS; Vercel Preview SUCCESS.
- **Subtask 4.9.2 PASS on commit `a76ec655663c9e3b15f62d7fc29934a5a9c44696`:** `PlaybackGrantRequest` now carries exact source-version ID/key/object-version/SHA-256 and selected rendition ID/sourceVersionId/profile/revision/key/object-version/SHA-256/byte size/MIME. The resolver exposes a server-only `toPlaybackVersionBinding` helper. `authorizePlayback` rejects absent, malformed, mismatched, cross-source, duplicate-profile or empty rendition bindings with `VERSION_BINDING_INVALID` before it invokes the adapter. The adapter remains fake-only; no real provider was selected or enabled.
- Added contract tests for absent binding, empty rendition list, source digest mismatch, cross-source rendition and duplicate profile rejection; the successful fake-grant test asserts that exact immutable source and rendition references reach the adapter request. Resolver integration fixture now includes two HLS revisions and confirms only latest revision 2 is selected.
- **Verification:** GitHub Actions push [#47685432899](https://github.com/Prakash7920/movieshub/actions/runs/47685432899) **SUCCESS** and pull-request [#47685437713](https://github.com/Prakash7920/movieshub/actions/runs/47685437713) **SUCCESS**. Both passed Prisma schema validation/Client generation, fresh disposable PostgreSQL migration deploy/status, full test suite (**165 passed, 0 failed, 0 skipped**), TypeScript and Next.js production build. Vercel Preview [deployment status SUCCESS](https://vercel.com/nexa-cead/movieshub/BfzPp6sLLTBsdjuBGiTRGQFGyAbX).
- Internal source/rendition IDs, storage keys, object versions and hashes stay server-side. The grant response is still a fake opaque reference only; no signed URL, provider token, media manifest, playlist, segment, subtitle, source URL or media bytes are created or served.
- No Production/Neon/persistent Preview database, provider account, paid resource, billing setting or runtime secret was changed. CI migrations ran only against disposable PostgreSQL. PR #20 remains open and unmerged.

- **Subtask 4.9.3 PASS on commit `37634d3b659d59cbc76166cdc51e9154821f50c8`:** added server-only `createPlaybackGrantService`, joining the trusted resolver, `toPlaybackVersionBinding`, policy authorization and an injected delivery adapter. Invalid request/resolver states, policy denials and incomplete or mismatched immutable version snapshots fail closed without invoking delivery.
- The service validates required server-side input, forwards the optional unlisted secret only through the resolver’s protected input path, preserves rate-limit failures, and returns only an opaque server-side adapter receipt plus expiry and the `fake` adapter marker. Internal source/rendition IDs, object keys, object versions, hashes and the share secret are not copied into the service result.
- Strengthened `toPlaybackVersionBinding` so the internal asset ID must match the policy context’s exact asset, the source digest must match the authorized asset digest, and the source byte-count/MIME snapshot must be present. The adapter is invoked only after policy authorization and full version-binding validation.
- Added `tests/playback-grant-service.test.ts` with six focused cases: invalid input short-circuit, resolver errors/rate limiting, authorization denial, missing/changed/incomplete version snapshots, exact source/latest rendition propagation, and provider-adapter failure sanitization.
- **Verification on commit `37634d3b659d59cbc76166cdc51e9154821f50c8`:** GitHub Actions push [#47696625532](https://github.com/Prakash7920/movieshub/actions/runs/47696625532) **SUCCESS** and pull-request [#47696630057](https://github.com/Prakash7920/movieshub/actions/runs/47696630057) **SUCCESS**. Push CI passed Prisma validation/generation, fresh disposable PostgreSQL migration deploy/status, full test suite (**171 passed, 0 failed, 0 cancelled, 0 skipped**), TypeScript and Next.js production build. All six new grant-orchestration tests passed. Vercel Preview deployment status **SUCCESS**: [deployment details](https://vercel.com/nexa-cead/movieshub/2SRTPpJagnXfoVA1A977kstmYFqX).
- No HTTP route, player integration, real provider, provider account, paid resource, billing setting, runtime secret, signed URL, HLS resource, source URL or media bytes were created or served. No Production/Neon/persistent Preview database was changed or migrated. PR #20 remains open and unmerged.


- **Subtask 4.9.4 REVIEW PASS (2026-12-07):** compared AWS S3 + MediaConvert + CloudFront, Cloudflare Stream, Mux, Bunny Stream and Cloudflare R2 against NexaFilm's immutable `VideoAssetSourceVersion` / `VideoRenditionVersion` requirements, signed HLS delivery, per-grant revocation and cache isolation. AWS's component architecture is the closest fit because S3 has native immutable Version IDs, MediaConvert emits HLS/ABR objects, and CloudFront supports path-scoped signed cookies and private S3 origins through OAC.
- **Important unresolved AWS gate:** CloudFront's end-to-end use of an exact S3 `VersionId` on every HLS manifest/variant/segment/subtitle fetch, including cache-key separation, has not yet been proven. A PoC must test explicit `versionId` forwarding/cache behavior and/or unique create-only immutable rendition paths. A short-lived signed cookie does not provide immediate single-session revocation; the PoC must verify a deny/revocation strategy or explicitly accept the maximum cookie TTL as the revocation bound.
- **Alternatives:** Cloudflare Stream, Mux and Bunny Stream offer simpler managed HLS and signed/token access with simpler public price models, but their reviewed docs use provider video UIDs/playback IDs/tokens and do not expose the exact independently versioned rendition-object tuple currently stored by NexaFilm. They would require a documented provider-asset version adapter or a deliberate data-model change. Cloudflare R2 supports atomic `If-None-Match: *` create-only writes, but its S3 compatibility table marks `GetBucketVersioning` unsupported; it is not a drop-in replacement for S3 Version IDs.
- **Cost gate:** no single AWS total is stated. S3 stored-version storage, requests/retrieval, MediaConvert normalized output minutes, CloudFront regional egress/requests, logs and key/edge authorization all depend on workload and chosen region. Cloudflare Stream currently publishes $5 per 1,000 stored minutes/month and $1 per 1,000 delivered minutes, with ingress/encoding included. Mux currently publishes the first 100,000 delivery minutes/month free, then 720p base delivery from $0.0008/min and storage from $0.0024/min-month. Bunny Stream advertises encoding free, storage from $0.01/GB and CDN from $0.005/GB. These headline rates are not like-for-like and require a workload-based comparison before procurement.
- **Provider recommendation is conditional, not an activation:** AWS is the recommended technical candidate for a PoC only. No AWS account/resource, paid plan, billing setting, bucket, distribution, MediaConvert job, runtime secret, Preview/Neon/Production database or media bytes were created or changed. Provider selection is not final until the exact-version/CDN/revocation PoC and owner approval pass. Full evidence: `docs/PHASE_4_9_4_PROVIDER_SELECTION_REVIEW.md`.

**Next single task after separate approval:** **Phase 4.9.5 — AWS exact-version HLS delivery proof-of-concept**, isolated test objects only. Verify S3 VersionId pinning through CloudFront, signed-cookie coverage for every HLS child resource, cache-key isolation, direct-origin denial, individual grant revocation and cost telemetry. No production or public media until that PoC passes.
## Phase 5 — Trust, safety, copyright and moderation
**Status: NOT STARTED — design begins before open uploads**

- Community guidelines and prohibited-content policy.
- Video reporting with reason codes and escalation.
- Copyright complaint, counter-notice/appeal, claimant verification and takedown workflow.
- Human moderator queue, reviewer separation where appropriate, decision reasons and immutable audit log.
- Age-safety policy, repeat-infringer handling, account enforcement, privacy requests and transparency reporting.
- Abuse rate limits and anti-spam protections for comments, likes and subscriptions.

**Acceptance:** policy/legal review, documented response processes, appeal path, restricted evidence storage and independent audit verification before public uploads.

## Phase 6 — Discovery and recommendations
**Status: NOT STARTED**

- Search indexing and ranking.
- Topic/category taxonomy, creator/channel discovery.
- Home feed ranking with freshness, relevance and user controls.
- Shorts feed and session controls.
- Explainable recommendation signals, abuse resistance and privacy-preserving analytics.

**Acceptance:** relevance and latency baselines, no private/unlisted leakage, safe fallback when ranking services are unavailable.

## Phase 7 — Creator analytics and monetization
**Status: NOT STARTED — no payment provider selected**

- Creator analytics: views, watch time, returning viewers and channel growth.
- Eligibility and policy checks for monetization.
- Ad/sponsorship inventory and transparent reporting.
- Revenue ledger, tax/KYC requirements and payout workflow after legal/finance review.
- Fraud detection and dispute handling.

**Acceptance:** separate owner approval, provider comparison, financial reconciliation, tax/legal review, abuse testing; never enable from a code PASS alone.

## Phase 8 — Live streaming and expansion
**Status: NOT STARTED**

- Live stream scheduling, stream keys, ingest protection, moderation and replay.
- Captions, translations, creator collaboration and community posts.
- Native mobile clients and broader localization.
- Scaling, observability, disaster recovery and load testing.

**Acceptance:** separate architecture and cost review; safety controls and operational exercises before launch.

## Phase 0.1 — Repository reset and first video-community shell
**Implementation: PASS — PR #20 review approved; merge pending.**

- Replaced the application source tree with creator-video platform routes, a fresh Prisma schema and a new migration baseline.
- Retained generic account identity, authentication, email, rate limiting, audit, localization and backup-key foundations.
- Added an original dark/lime responsive discovery shell, sample-only feed, search/category controls, creator-studio/shorts/following placeholders, and a sample watch detail state.
- The sample feed is visual scaffolding only: no media is streamed and no real creator metrics are claimed.
- Validation on commit `e9ea4407fdb892fb60b1247899bac0a9bf361d58`: Prisma validate, Prisma generate, fresh migration deploy/status on disposable PostgreSQL, unit/security/email tests, TypeScript and Next.js build all PASS. GitHub Actions run [#46186358688](https://github.com/Prakash7920/movieshub/actions/runs/46186358688). Vercel Preview deployment READY at [movieshub-796fekenf-nexa-cead.vercel.app](https://movieshub-796fekenf-nexa-cead.vercel.app) for the same commit.
- No existing database was modified, no provider was selected, and no uploads, playback, payments or publication were enabled.

## Phase 1.1 — Responsive viewer discovery and channel experience
**Implementation + Preview responsive/accessibility QA: PASS — verified 2026-11-29 (Asia/Kolkata).**

- Refined the original dark/lime design system, focus states, mobile header/search, bottom navigation and channel-page visual surfaces.
- Search renders sample-only results and a clear empty state, with topic filters.
- Every sample creator card links to a dedicated channel page. All six sample channel routes return HTTP 200; an unknown channel returns HTTP 404.
- Shared navigation and viewer discovery copy support English and Tamil. The desktop navigation label now consistently says “Following”.
- Added automated tests for creator/channel mapping, exact handle lookup, search terms, and combined topic filtering.
- GitHub Actions run [#46186950652](https://github.com/Prakash7920/movieshub/actions/runs/46186950652) on application commit `f2bff63e0c969e06d5825ee9c44fe1b5ffd19b88`: Prisma validate/generate, disposable PostgreSQL migration deploy/status, unit tests, TypeScript and Next.js build all PASS.
- Vercel Preview deployment [READY](https://movieshub-cb3sf4u3m-nexa-cead.vercel.app) for that application commit (deployment `dpl_2m1bSfcX8gc8MNg8AF3vKjJpnGT6`). HTTP smoke checks: home 200, search 200, all six channel pages 200, unknown channel 404, and no-results search 200 with the expected empty state.
- No Production environment, existing database, media provider, upload, playback, payment or publication capability was activated.

**QA evidence — Preview commit `780a01a92ee314d53b535508ef2ff95dad78e738`:**

- Vercel Preview deployment [READY](https://movieshub-beace3ckn-nexa-cead.vercel.app) (`dpl_ADztzr1MhHXVqbxUcXRyHqLhL44m`) on branch `rebuild/youtube-style-video-platform`.
- Captured viewport screenshots at 390px, 768px, 1024px and 1440px. Each returned HTTP 200 and had `document.documentElement.scrollWidth === window.innerWidth`; no horizontal overflow.
- Axe accessibility scan: **0 violations at all four viewports**.
- At 390px, mobile search was visible (360×42 CSS px). Enter activated the Tamil filter; Space activated Technology. Tab and Shift+Tab moved forward and backward as expected; focused controls showed a visible 2px solid outline.
- Playwright ARIA snapshot exposed the page heading, named video discovery controls, sample video links and labelled mobile navigation. A manual NVDA/VoiceOver session was not performed; this is recorded as a limitation rather than claimed as a device-level test.
- GitHub Actions run [#46191480239](https://github.com/Prakash7920/movieshub/actions/runs/46191480239) on the same commit: Prisma schema validation, Prisma Client generation, disposable PostgreSQL migration deployment/status, unit tests, TypeScript and Next.js build all **PASS**.
- No Production changes were made. PR #20 remains open and unmerged.

**Phase 1.1 exit: PASS.**

## Phase 1.2 — Video detail and truthful watch states
**Status: PASS — accessible, sample-only video detail/watch-state task complete.**

Scope: `/videos/[videoId]` communicates sample/unavailable playback without implying live media. Public playback remains blocked until the secure media plane is separately implemented and approved.

The detail UI, status message, creator-channel link, category/duration metadata and English/Tamil copy were present in commits `2be6092` and `f051fc5`. The route resolves only known sample IDs; unknown IDs call Next.js `notFound()`.

**Defect fixed in this checkpoint:** the 215px mobile minimum height combined with the 16:9 aspect ratio forced a 382px player frame at 390px. The mobile rule now removes that minimum height while preserving the aspect ratio.

**Acceptance evidence — local app runtime of branch HEAD `f051fc5` plus the mobile CSS correction:**
- Valid `/videos/sample-02`: HTTP 200; title, category, duration, creator/channel link, sample views, publication label, description and sample-only notice all present.
- Truthful state says “Playback is not available yet” and “No video is being streamed”; no video/audio/iframe element or playback button is rendered.
- `/videos/not-a-video`: HTTP 404. Existing unit/data tests reject unknown and path-traversal IDs.
- `tests/discovery-ui.test.ts` covers known ID lookup, unknown IDs and required metadata across every sample.
- Detail route at 390px, 768px, 1024px and 1440px: HTTP 200, no horizontal overflow, required fields present, no media controls and zero Axe violations at each width.
- `npm test`: 20 passed, 0 failed. `npm run typecheck`: PASS. `npm run build`: PASS.
- Standalone `npm run lint` is unavailable because the branch has no ESLint 9 flat config (`eslint.config.js`, `.mjs` or `.cjs`). This is a tooling limitation, not a clean lint pass.
- Automated Axe/browser accessibility checks were run; manual TalkBack/NVDA/VoiceOver spoken-output testing was not performed.
- No uploads, public playback, provider integration, payments, Production or database changes. PR #20 remains open and unmerged.

**Phase 1.2 exit: PASS.**

A dedicated video-platform database is not yet provisioned. Do not connect this branch to an existing database; provision a separate empty database only in a future, separately scoped checkpoint.
