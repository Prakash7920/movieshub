# NexaFilm Phase 4.9 — Version-Bound Playback Authorization

**Status:** Subtasks 4.9.1 and 4.9.2 PASS — verified 2026-12-06
**Branch:** `rebuild/youtube-style-video-platform`
**Latest verified contract commit:** `a76ec655663c9e3b15f62d7fc29934a5a9c44696`

## 1. Subtask 4.9.1 — Immutable playback-context binding

The Phase 4.5 context resolver previously checked a READY asset against a completed `UploadIntent`, but did not consume the immutable source/rendition records added by Phase 4.8. This was corrected:

1. Load the newest `VideoAssetSourceVersion` for the exact asset/video pair.
2. Verify it matches the current `VideoAsset` storage key, SHA-256, size and MIME type.
3. Verify the linked upload remains `COMPLETED` and matches the exact source object-version, digest, verified byte count, MIME type and verification/completion timestamps.
4. Load only renditions bound to that source-version ID, asset, video and source digest.
5. Select the newest immutable revision for each profile; historical revisions are not implicitly selected.
6. Fail closed with `ASSET_SOURCE_UNBOUND` or `RENDITION_NOT_BOUND` when lineage is missing or inconsistent.
7. Keep internal source/rendition references out of the policy context and client-facing DTO.

Verified commit: `e441d51e5495e75970ff124699b7f5ee1bc2dd48`. GitHub Actions push #47684568651 passed 164 tests; Prisma validation/generation, disposable PostgreSQL migration deploy/status, TypeScript and Next.js build all passed. Vercel Preview status SUCCESS.

## 2. Subtask 4.9.2 — Exact-version provider-grant contract

Added a provider-neutral, fake-only version binding contract:

- `PlaybackSourceVersionBinding`: immutable source-version ID, storage object key, object-version identifier and SHA-256.
- `PlaybackRenditionVersionBinding`: immutable rendition ID, exact source-version ID, profile, revision, object key, object version, SHA-256, canonical string byte count and MIME type.
- `PlaybackGrantRequest` now carries those source/rendition bindings alongside the video/asset identity, audience, HLS resource scopes and bounded expiry.
- `toPlaybackVersionBinding(resolution)` converts only a successful trusted resolver result into the server-only grant binding. It returns `null` when source or rendition identity is incomplete or inconsistent with the authorized asset digest.
- `authorizePlayback(context, delivery, versionBinding)` validates the full binding before calling the delivery adapter. Invalid/missing bindings fail closed with `VERSION_BINDING_INVALID` and the adapter receives no call.
- Duplicate rendition IDs/profiles, renditions from another source version, invalid digests, empty lists, malformed object identities, invalid byte counts and unsafe revision numbers are rejected.
- The test adapter deep-copies the nested source/rendition bindings. Its result remains `adapterKind: "fake"`; no real provider adapter is available or configured.

### Test coverage

The playback authorization tests cover the missing binding, empty renditions, source digest mismatch, cross-source rendition, duplicate profiles and successful exact binding propagation. The resolver PostgreSQL fixture contains revisions 1 and 2 for the same profile and verifies the resolver carries only revision 2 into the grant binding.

## 3. Verification evidence

On verified contract commit `a76ec655663c9e3b15f62d7fc29934a5a9c44696`:

- GitHub Actions push [#47685432899](https://github.com/Prakash7920/movieshub/actions/runs/47685432899): **SUCCESS**.
- GitHub Actions pull request [#47685437713](https://github.com/Prakash7920/movieshub/actions/runs/47685437713): **SUCCESS**.
- Prisma schema validation and Prisma Client generation: **PASS**.
- Fresh disposable PostgreSQL migration deploy and migration status: **PASS**.
- Full test suite: **165 passed, 0 failed, 0 skipped**.
- TypeScript: **PASS**.
- Next.js production build: **PASS**.
- Vercel Preview status: **SUCCESS** — [deployment](https://vercel.com/nexa-cead/movieshub/BfzPp6sLLTBsdjuBGiTRGQFGyAbX).

All database tests ran only against the fresh disposable PostgreSQL service created and destroyed by GitHub Actions. No persistent database migration or mutation was performed. PR #20 remains open and unmerged.

## 4. Explicit security boundary

- The adapter contract is fake-only. No real provider, provider account, signed URL, playback cookie, bearer token, HLS manifest/playlist/segment/subtitle, source URL or media bytes have been created or served.
- Source/rendition IDs, object keys, object versions, digests and share credential identifiers remain server-only and must never be put into URLs, logs, analytics, React props or client DTOs.
- No provider selection, paid resource, billing setting, runtime secret, Preview database, Neon database or Production resource is changed.
- Real playback remains NO-GO until the complete server orchestration, playback route, provider implementation, per-child-resource authorization, cache isolation, revocation and end-to-end security tests are separately completed and verified.

## 5. Next single task

After separate approval: **Phase 4.9.3 — server-only authorization-to-grant orchestration**, joining the trusted Prisma resolver, `toPlaybackVersionBinding`, policy evaluation and fake delivery adapter in one tested service. Keep this subtask free of HTTP routes, real providers, signed URLs and media delivery.

Phase 4.9.1 and 4.9.2 are PASS. Phase 4.9 overall remains IN PROGRESS; real playback remains NO-GO.
