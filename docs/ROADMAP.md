# NexaFilm — Creator Video Platform Roadmap

**This is the single canonical roadmap and source of truth for NexaFilm.**

- Product: creator-driven video sharing platform
- Repository: `Prakash7920/movieshub`
- Rebuild branch: `rebuild/youtube-style-video-platform`
- Reviewed: 2026-11-29 (Asia/Kolkata)
- Status: **Phase 1.1 complete — responsive/accessibility QA PASS; Phase 1.2 not started**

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
**Status: IN PROGRESS — Phase 1.1 PASS; Phase 1.2 not started**

- Premium but original video-platform visual identity.
- Mobile-first application shell: top search, responsive sidebar/bottom navigation, creator action, profile menu.
- Home feed with editorial discovery, creator/channel context, watch metadata and meaningful skeleton/empty/error states.
- Search results, category/topic filters and channel pages.
- Video detail/watch experience with a truthful unavailable/processing state until the secure media plane is ready.
- English/Tamil localization and accessibility acceptance.

**Acceptance:** responsive screenshots at 390px, 768px, 1024px and 1440px; keyboard/screen-reader checks; no dead links; UI test coverage; strong visual consistency.

## Phase 2 — Identity and channel ownership
**Status: PARTIAL — reusable account foundation retained; channel product not implemented**

- Verified account lifecycle, password recovery/change, session revocation and rate limits.
- One channel per owner at first; unique handle, profile image, banner, description and public channel page.
- Channel creation/editing and owner-only settings.
- Authorization tests for owner, another user, admin and banned account.

**Acceptance:** channel ownership and handle uniqueness enforced in service and database; account settings remain isolated; audit events cover privileged actions.

## Phase 3 — Creator Studio and safe upload lifecycle
**Status: NOT STARTED**

- Creator Studio dashboard and upload form.
- Server-created upload intents with size/type/duration limits, expiry and idempotency.
- Resumable upload to private storage; no browser-visible storage credentials.
- Quarantine, checksum, media probing, malware scan and transcoding pipeline.
- Asset versioning, retries, cancellation, deletion and retention rules.
- Processing progress and clear creator-facing state.

**Acceptance:** invalid, oversized, malformed, replayed, expired and unauthorized uploads denied; private objects never publicly reachable; upload state transitions tested.

## Phase 4 — Secure playback and viewer engagement
**Status: NOT STARTED**

- Short-lived playback grants and private HLS delivery.
- Authorization rechecked for public, unlisted and private videos.
- Views, watch progress, likes, comments, channel subscriptions, playlists and Watch Later.
- Comment controls, blocking/muting and creator moderation tools.
- Privacy settings and user data export/deletion workflows.

**Acceptance:** no direct source-media URLs; unauthorized grants fail closed; engagement ownership and uniqueness tests pass; deletion rules tested.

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
**Status: IN PROGRESS — read-only route/data audit PASS; implementation not started.**

Scope: refine the current `/videos/[videoId]` experience so it clearly communicates sample, unavailable and processing states without implying that real media playback is available. Public playback remains blocked until the secure media plane is separately implemented and approved.

**Read-only gap audit: PASS — reviewed on branch commit `881fd6b272846c931ab5e3296ec1fad1354673e2`.**

- `app/videos/[videoId]/page.tsx` resolves the route ID against `demoVideos`; unknown IDs call Next.js `notFound()`.
- The current sample detail page displays a 16:9 static placeholder, says playback is not connected and no video is streaming, and shows title, creator, sample views, publication label, description and a sample-only notice.
- `DemoVideo` already contains category, duration, creator handle and initials for all six sample entries. It contains no media URL or upload/playback reference.
- Gaps for the next implementation: creator is plain text rather than a channel link; category and duration are omitted; the decorative Play icon may be mistaken for an active playback control; no route-focused tests exist in the current test suite.
- This was a source/data audit only. It did not enable playback, connect media storage or change Production.

**Next implementation task — acceptance criteria:**

1. Preserve sample-only behavior and 404 handling for unknown IDs.
2. Replace the misleading play affordance with a clear, non-interactive playback-unavailable/sample status.
3. Show the video title, category, duration, creator/channel link, sample views, publication label and description.
4. Use a clear heading hierarchy and accessible status/link names; keep keyboard focus visible.
5. Add route/data tests for valid sample IDs and unknown IDs.
6. Verify the completed page at 390px, 768px, 1024px and 1440px, with no horizontal overflow and zero Axe violations.
7. Do not implement uploads, public playback, media-provider integration, payments or Production changes.

**Current single task:** implement the accessible, sample-only video detail/watch state UI and its focused tests.

A new video-platform database is not yet provisioned. Do not connect this branch to an existing database; provision a separate empty database in a future, separately scoped checkpoint.
