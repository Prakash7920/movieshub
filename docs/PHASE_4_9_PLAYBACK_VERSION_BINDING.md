# NexaFilm Phase 4.9 — Version-Bound Playback Authorization

**Status:** Subtasks 4.9.1, 4.9.2 and 4.9.3 PASS — verified 2026-12-07 (Asia/Kolkata)
**Branch:** `rebuild/youtube-style-video-platform`
**Latest verified commit:** `37634d3b659d59cbc76166cdc51e9154821f50c8`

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

## 4. Subtask 4.9.3 — Server-only authorization-to-grant orchestration

Added `lib/playback/playback-grant-service.ts` with `createPlaybackGrantService({ resolveContext, delivery })`. The service is server-only orchestration and is not wired to an HTTP route.

Execution order:

1. Validate the playback request inputs. A supplied unlisted secret must be a 256-bit lowercase-hex value and must be accompanied by a server-derived rate-limit identity.
2. Call the trusted resolver; map identity, rate-limit, unknown-resource and dependency errors into safe service failures.
3. Convert the successful resolver response through `toPlaybackVersionBinding`.
4. Fail with `VERSION_BINDING_INVALID` if the resolver lacks an exact matching asset/source version, source object key/version/digest or required source byte-size/MIME snapshot, or if no rendition is available.
5. Run `authorizePlayback` with the trusted policy context and exact immutable version binding. Policy or grant-contract failure prevents adapter invocation.
6. Invoke only the injected delivery adapter after every prior gate passes.
7. Return only the opaque server-side adapter receipt, expiry and adapter-kind marker. The service result does not contain source/rendition IDs, storage keys, object versions, hashes or the share secret.

The service does not configure a production adapter. The existing adapter used by CI remains test-only and returns only a fake opaque reference.

### Tests and verification

Added `tests/playback-grant-service.test.ts` with six cases covering invalid input short-circuit, resolver failure/rate limiting, policy denial, missing/changed/incomplete immutable version snapshots, exact source/latest rendition forwarding, and delivery-failure sanitization. The lineage snapshot tests assert that no delivery call occurs on failure.

Verified commit `37634d3b659d59cbc76166cdc51e9154821f50c8`:

- GitHub Actions push [#47696625532](https://github.com/Prakash7920/movieshub/actions/runs/47696625532): **SUCCESS**.
- GitHub Actions pull request [#47696630057](https://github.com/Prakash7920/movieshub/actions/runs/47696630057): **SUCCESS**.
- Prisma schema validation and Prisma Client generation: **PASS**.
- Fresh disposable PostgreSQL migration deploy and migration status: **PASS**.
- Full suite: **171 passed, 0 failed, 0 cancelled, 0 skipped**.
- TypeScript and Next.js production build: **PASS**.
- Vercel Preview status: **SUCCESS** — [deployment](https://vercel.com/nexa-cead/movieshub/2SRTPpJagnXfoVA1A977kstmYFqX).

All database integration tests ran only against the disposable PostgreSQL service created and destroyed by GitHub Actions. The PR remains open and unmerged.
## 5. Explicit security boundary

- The adapter contract is fake-only. No real provider, provider account, signed URL, playback cookie, bearer token, HLS manifest/playlist/segment/subtitle, source URL or media bytes have been created or served.
- Source/rendition IDs, object keys, object versions, digests and share credential identifiers remain server-only and must never be put into URLs, logs, analytics, React props or client DTOs.
- No provider selection, paid resource, billing setting, runtime secret, Preview database, Neon database or Production resource is changed.
- Real playback remains NO-GO until the complete server orchestration, playback route, provider implementation, per-child-resource authorization, cache isolation, revocation and end-to-end security tests are separately completed and verified.

## 6. Next single task

**Phase 4.9.4 review: PASS (2026-12-07).** The strongest technical fit for the existing exact-version data contract is AWS S3 (versioned private bucket) + MediaConvert (HLS/ABR renditions) + CloudFront (OAC and path-scoped signed cookies). This is a recommendation for a constrained PoC, not final procurement or permission to provision.

Key caveat: S3's VersionId exists natively, but the end-to-end CloudFront fetch/cache behavior for a specifically pinned VersionId has not yet been proven for every HLS child object. The PoC must also prove create-only rendition paths, signed-cookie coverage, cache isolation, direct S3 denial and single-grant revocation. A 2–5 minute cookie can bound exposure, but does not itself give immediate per-session revocation.

Cloudflare Stream, Mux and Bunny Stream are lower-operations managed alternatives with signed/token access and simpler public pricing, but their reviewed interfaces model playback around provider video UIDs/playback IDs and generated HLS rather than the independently versioned object tuple in Phase 4.8. Choosing one requires a provider-asset version adapter or a deliberate data-model change. Cloudflare R2's compatibility reference marks `GetBucketVersioning` unsupported; its conditional create-only writes are useful but are not equivalent to S3 VersionIds.

No account, bucket, CDN, transcoding job, paid subscription, billing setting, runtime secret or persistent database was touched. No real media URL or bytes were issued or served. AWS is the conditional technical recommendation only.

**Next single task after separate approval:** **Phase 4.9.5 — AWS exact-version HLS delivery proof-of-concept**, using isolated test objects only. No production resource or public playback until the exact-version, authorization, cache and revocation tests pass.

Phase 4.9.1, 4.9.2, 4.9.3 and the 4.9.4 provider review are PASS. Phase 4.9 overall remains IN PROGRESS; real playback remains NO-GO.