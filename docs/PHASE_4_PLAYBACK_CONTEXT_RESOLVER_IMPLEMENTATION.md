# NexaFilm Phase 4.5 — Trusted Playback Context Resolver Implementation

**Completed:** 2026-12-06 (Asia/Kolkata)  
**Status:** IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + CI PASS  
**Branch:** `rebuild/youtube-style-video-platform`  
**Verified implementation commit:** `9cd6ab60ef2ff0e91c3ff7347410c6450b8d44ff`

## 1. Scope

Implemented the server-only playback-context resolver that assembles trusted current database facts for the Phase 4.2 policy evaluator. Added the explicit case-scoped reviewer-authority source required to validate persisted release decisions.

This is not a playback endpoint. The checkpoint does not add an API route, player, grant issuer, provider adapter, HLS manifest/segment delivery, media bytes or share-link UI.

## 2. Explicit reviewer authority

Added Prisma enum `PlaybackReviewerCapability`:
- `MODERATION_RELEASE`
- `COPYRIGHT_CLEARANCE`

Added `PlaybackReviewerCapabilityAssignment`, scoped to exactly one `ModerationCase` or `CopyrightClaim`, with reviewer ID, grantor ID, authority-policy version, assigned/expiry/revocation timestamps.

PostgreSQL enforces:
- only a different, active, verified ADMIN/SUPERADMIN account can issue an assignment; that grantor role is for assignment issuance only and does not grant playback-review authority;
- the reviewer must be an active verified account;
- moderation assignment must match the case's current assignee and the reviewer cannot be the video's owner;
- copyright assignment must match the claim's current reviewer and the reviewer cannot be the claimant or video owner;
- scope must match the capability; one unrevoked assignment per case or claim;
- assignment identity/scope is immutable; assignments cannot be deleted and may only transition once from active to revoked.

The resolver additionally requires the assignment's reviewer, case/claim, capability and authority-policy version to match the release decision. The assignment must have existed by the decision time, remain unrevoked and not be expired at the resolver's current time. A revoked or expired assignment invalidates a prior ALLOW for subsequent resolutions. User roles alone are never used as reviewer authorization.

## 3. Trusted resolver behavior

Implemented `createPlaybackContextResolver` and the default `resolvePlaybackContext` in `lib/playback/playback-context-resolver.ts`.

- Calls the existing server-side `getApiSession()`; a non-null session-shaped object with a missing/invalid subject is rejected rather than downgraded to anonymous. A session user is re-read from PostgreSQL. The viewer is `null` only for a genuinely anonymous session.
- Re-reads the current video, channel/owner, asset and viewer account. Banned/unverified viewer or owner state is represented in the context for the Phase 4.2 policy to deny; a missing signed-in account is unauthorized.
- Requires the READY asset to match exactly one completed `UploadIntent` for the same video, storage object key and SHA-256, with a non-null object version plus verification/completion timestamps. Missing or ambiguous source binding returns `ASSET_SOURCE_UNBOUND`.
- Loads the full sequence for each independent release gate, checks a single contiguous root-to-head chain and selects only its current head. A HOLD/REMOVE head denies. An ALLOW maps to `reviewerAuthorized: true` only after current actor eligibility, case/claim state, assignment, policy-version, assignment-time and conflict-of-interest checks succeed.
- A moderation source case must be closed (`ACTIONED` or `DISMISSED`), still assigned to the decision actor, and there must be no other OPEN/REVIEWING moderation case for the video.
- A copyright source claim must be RESOLVED/DISMISSED, still reviewed by the decision actor, and the actor must not match the claimant email. Any linked OPEN, NEEDS_INFORMATION or REVIEWING claim blocks the copyright release.
- Reusable unlisted share secrets must be exactly 64 lowercase hexadecimal characters. The resolver hashes the supplied secret and looks up only a matching hash bound to the requested video and current channel owner; revoked or expired credentials fail. PUBLIC/PRIVATE requests that supply a share secret are rejected. A non-owner UNLISTED viewer without a valid secret receives a context with the share-valid flag false, so the Phase 4.2 policy denies it.
- Share verification uses the existing HMAC-backed rate-limit store at 30 attempts per 15 minutes. The caller must pass a server-derived `rateLimitIdentifier`; it is not read from a request body or query parameter. Missing rate-limit identity or rate-limiter failure is fail-closed.
- Current video/asset/channel/owner/viewer/decision/claim/credential facts are read inside a bounded PostgreSQL `RepeatableRead` transaction (5-second timeout). The resolver does not cache positive authorization state.
- Raw share secrets, token hashes, storage object keys, provider references and other internal database identifiers are not included in the `PlaybackAuthorizationContext`. Internal source-version/decision/credential IDs are returned separately for server-side use only; they must not be serialized to the client or logged.

## 4. Tests

Added `tests/playback-context-resolver.test.ts`, enabled only by the disposable CI flag `NEXAFILM_PLAYBACK_CONTEXT_DB_TESTS=true`.

**17 PostgreSQL subtests** cover:
- public anonymous path with both currently authorized release gates and source-version binding;
- valid unlisted secret and missing-secret denial;
- signed-in viewer from server session, invalid session-shaped subject and current account state;
- ADMIN role without an explicit assignment;
- missing release and superseding HOLD;
- revoked/expired reviewer assignment and reviewer account ban;
- later open copyright claim after earlier ALLOW;
- claimant/video-owner self-review assignment rejection;
- wrong-video, malformed, expired and revoked share secrets;
- rejection of share secret on PUBLIC/PRIVATE video;
- PRIVATE owner-only behavior;
- READY asset without completed source-object-version binding;
- share rate-limit and fail-closed behavior;
- subsequent reads seeing visibility/revocation changes.

The test deliberately retains immutable assignment, release-decision and credential rows. It is enabled only against the fresh PostgreSQL service created and destroyed by GitHub Actions. Never run this database test flag against a shared or Production database.

## 5. Verification evidence

GitHub Actions on implementation commit `9cd6ab60ef2ff0e91c3ff7347410c6450b8d44ff`:
- Push CI [run #47674971179](https://github.com/Prakash7920/movieshub/actions/runs/47674971179): **SUCCESS**.
- Pull-request CI [run #47674977997](https://github.com/Prakash7920/movieshub/actions/runs/47674977997): **SUCCESS**.
- Both passed dependency installation, Prisma schema validation, Prisma Client generation, fresh disposable PostgreSQL migrations and migration status, the full unit/integration suite, TypeScript and Next.js production build.
- Full suite: **137 passed, 0 failed, 0 skipped**. The Phase 4.5 resolver test ran as test 57 and passed with 17 nested PostgreSQL subtests.
- Vercel commit status: **SUCCESS**.

## 6. Limitations and NO-GO boundary

- No decision-write service or reviewer-assignment management service exists yet. Assignment/decision records were seeded directly by the disposable integration tests; no HTTP endpoint was added.
- No owner-facing share-secret issuance, one-time reveal, rotate or revoke service exists yet. The resolver only verifies a supplied secret against hash-only persistence.
- The rate-limit identifier must be supplied by a future trusted server handler. No HTTP route exists in this checkpoint.
- The source object version is matched to a completed UploadIntent. `VideoAsset` still does not store an immutable derived-rendition version. A future provider grant must be bound to a verified rendition/version as well.
- No playback route, player, provider adapter, grant, HLS delivery, source URL or media bytes were created.
- No Preview/Production or Neon database migration/data change, secret, billing or provider resource change was made. Migrations ran only against disposable CI PostgreSQL.
- PR #20 remains open and unmerged.

**Playback remains NO-GO.** The resolver supplies a trusted context for policy evaluation; it does not make videos playable or authorize delivery by itself.

## 7. Next single checkpoint

After separate approval: **Phase 4.6 — trusted server-side write services for scoped reviewer assignment grant/revocation and append-only moderation/copyright release decisions, with audit and isolated PostgreSQL tests only.** Do not add HTTP routes, playback API, provider integration, grant delivery or media serving in that checkpoint.
