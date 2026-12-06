# NexaFilm Phase 4.2 — Provider-Independent Playback Authorization

**Completed:** 2026-12-06 (Asia/Kolkata)  
**Checkpoint:** Phase 4.2 — policy service + fake delivery adapter + denial-matrix tests  
**Status:** IMPLEMENTATION + CI PASS  
**Branch:** `rebuild/youtube-style-video-platform`  
**Verified commit:** `857eb1c2faff8ccdad220959be3fe94b97649c69`

## 1. Implementation delivered

- `lib/playback/playback-authorization.ts` provides a pure `evaluatePlaybackAuthorization` policy function and an `authorizePlayback` coordinator. It has no database, Next.js route, storage, provider, network or media-byte dependency.
- `lib/playback/playback-delivery-adapter.ts` defines a narrow delivery request contract. The request contains only the video ID, asset ID, SHA-256, a fixed playback audience, the allowed HLS resource scopes and a five-minute maximum expiry.
- `tests/helpers/fake-playback-delivery-adapter.ts` is a test-only adapter. It issues only an opaque fake reference; it cannot create a URL, cookie, bearer token or media bytes.
- `tests/playback-authorization.test.ts` adds **19 top-level tests** for positive paths and fail-closed denial cases.
- `package.json` includes the playback test file in `npm test`.

## 2. Enforced policy

The policy uses server-resolved input facts and denies unless all mandatory checks pass:

- Video state is exactly `READY`; visibility is exactly `PUBLIC`, `UNLISTED` or `PRIVATE`.
- A matching asset exists, is `READY`, belongs to this video, has a non-empty asset ID and has a valid 64-hex SHA-256.
- The channel ID and owner relationship match the video and the channel is `ACTIVE`.
- The owner account exists, is email-verified and is not banned.
- A signed-in viewer must have a valid session and be email-verified and not banned.
- Both moderation and copyright have separate, complete `ALLOW` decisions, with a policy version, decision actor, an upstream-resolved authorized-reviewer flag and a non-future decision timestamp.
- Public and unlisted videos must have a publication timestamp no later than the authorization time.
- Private videos are owner-only. Owner preview does not require publication.
- Unlisted videos require an upstream-validated share credential for non-owners; video ID secrecy is not accepted as authorization.
- The delivery adapter is never called when policy denies.

The fake grant is scoped to one video/asset pair and the resource classes `manifest`, `variant-playlist`, `segment` and `subtitle`. The grant reference must be opaque and URL-shaped values are rejected. The expiry cannot exceed five minutes or be already expired.

## 3. Test coverage

The 19 top-level playback tests cover:
- Public anonymous and eligible signed-in viewer success.
- Unlisted valid-share and owner paths; missing-share denial.
- Private owner preview; anonymous and unrelated-viewer denial.
- Missing video and malformed visibility values.
- Every non-READY video state and every non-READY asset state.
- Missing/mismatched asset and invalid SHA-256.
- Unpublished and future-publication-time denial.
- Missing, mismatched, suspended and closed channel denial.
- Missing, mismatched, banned and unverified owner denial.
- Invalid, banned and unverified signed-in viewer denial.
- Missing, HOLD, REMOVE, incomplete, unauthorized-reviewer and future-dated moderation/copyright release denial.
- Invalid authorization clock.
- No adapter call on denial.
- Fake grant audience/scope/asset binding/opaque reference/five-minute expiry.
- Delivery exception, blank/URL-shaped reference and unsafe expiry denial.

## 4. Verification evidence

GitHub Actions [run #47670672024](https://github.com/Prakash7920/movieshub/actions/runs/47670672024) — **SUCCESS** on the verified branch commit. Steps passed:
- dependency installation;
- Prisma schema validation and Client generation;
- fresh migrations and migration status against the disposable CI PostgreSQL database;
- full unit-test command, including the new playback tests;
- TypeScript check;
- Next.js production build.

Vercel commit status: **SUCCESS** for the same branch commit.

## 5. Important limitations — not a playable feature

This checkpoint implements the authorization decision engine only. It does not create a real delivery grant and does not enable playback.

- There is no playback API route, player integration, provider adapter implementation, HLS manifest/segment delivery or source-media URL.
- The fake adapter is under `tests/helpers` only. The delivery contract is not wired into a production route.
- The policy accepts server-resolved records; it does not load Prisma records itself. A future context loader must derive the viewer from the existing validated session, reload current video/asset/channel/owner state, and obtain trusted moderation/copyright release decisions.
- The current Prisma schema does not persist the required explicit playback-release decision contract or unlisted share credential. The `reviewerAuthorized` input must be computed by a trusted server-side resolver, not accepted from a browser request.
- Unlisted secret creation, hash storage, verification, rotation and revocation are not implemented. The `unlistedShareCredentialValid` value is a server-side assertion expected from that future verifier, never a client boolean.
- No Prisma schema, migration, database, secrets, provider account, billing setting, upload capability, media bytes or Production resource was changed.

**Playback remains NO-GO** until a trusted context loader and the missing release/share-credential sources exist, the route/provider adapter is separately reviewed, and end-to-end authorization for every HLS child resource and cache path is proven.

## 6. Next single task

Design the trusted playback-context resolver and its data dependencies, especially the machine-readable moderation/copyright release decision and unlisted-share credential verification lifecycle. Keep this as a design-only checkpoint: no schema migration, real token, API route, provider or media delivery until separately approved.
