# NexaFilm — Creator Video Platform Roadmap

**This is the single canonical roadmap for the new product.** The former OTT roadmap is retired in this branch.

- Product: creator-driven video sharing platform
- Repository: `Prakash7920/movieshub`
- Rebuild branch: `rebuild/youtube-style-video-platform`
- Reviewed: 2026-11-29 (Asia/Kolkata)
- Status: **Phase 0 — reset and foundation**

## Product goal

Build a reliable video community where viewers discover content and creators own channels, upload videos, build audiences, and interact safely. The product is inspired by the category of YouTube-like creator platforms; it is not an OTT catalogue or movie-subscription service.

## Delivery rules

- Exactly one active task at a time.
- Define acceptance criteria before implementation.
- Do not start the next task until the current task has verified evidence.
- Record PASS/FAIL against the exact commit, environment, and test evidence.
- Do not repeat already-passed tasks unless a new change invalidates the evidence.
- No Production changes, paid provider resources, uploads, payments, public playback, or data migration without separate scoped approval.
- Demo data must be labelled; mock behavior must never be described as live functionality.

## Phase 0 — Retire OTT and establish the new product base
**Status: IN PROGRESS**

1. Replace movie/OTT product language and customer routes with video-platform concepts.
2. Remove movie catalogue, film licensing, OTT subscriptions, Razorpay checkout, Cloudflare Stream-specific code, and old playback/recommendation flows from the new branch.
3. Retain only reusable identity, account security, validation, audit, email, and developer tooling.
4. Replace OTT Prisma models and migrations with a clean video-platform data model and a new migration baseline.
5. Replace all old roadmap and README material with the new product specification.
6. Verify no OTT product routes, models, provider integrations, or user-facing copy remain in the new branch.
7. Keep prior Git history and old branches untouched for rollback/evidence; do not reuse the old OTT database.

**Exit criteria:** source-tree audit shows no movie/licensing/OTT subscription/Razorpay/Cloudflare Stream feature code; new schema validates; clean CI passes; legacy production/preview resources remain untouched.

## Phase 1 — Product design system and core viewer experience
**Status: NOT STARTED**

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

## Current single task

**Phase 0.1 — Produce the clean YouTube-style product tree.** Remove OTT-specific routes, models, services, provider integrations, seed data and documentation from the rebuild branch while retaining only the generic identity/security foundation. Add the new canonical README, architecture, product vision, roadmap, and a clearly-labelled preview feed shell.

No new database is provisioned, no old database is reused, and no external media provider is activated in Phase 0.1.
