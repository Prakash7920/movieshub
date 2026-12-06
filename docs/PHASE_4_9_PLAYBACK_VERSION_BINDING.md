# NexaFilm Phase 4.9 — Version-Bound Playback Authorization

**Status:** PASS — Subtask 4.9.1 immutable playback-context binding verified 2026-12-06
**Branch:** `rebuild/youtube-style-video-platform`
**Verified commit:** `e441d51e5495e75970ff124699b7f5ee1bc2dd48`
**Scope:** consume Phase 4.8 immutable source/rendition lineage in the trusted playback context resolver.

## 1. Finding

The Phase 4.5 context resolver checked a READY asset against a completed `UploadIntent`, but it did not read the immutable `VideoAssetSourceVersion` and `VideoRenditionVersion` records added in Phase 4.8. A playback authorization path must not rely on the older mutable asset/upload snapshot check alone.

## 2. Subtask 4.9.1 implementation

The resolver now:

1. Loads the newest source version for the requested asset/video pair.
2. Verifies the source version against the current `VideoAsset` storage key, SHA-256, size and MIME type.
3. Verifies the linked upload receipt remains `COMPLETED`, belongs to the same video, and matches the exact source object version, digest, verified bytes, MIME type and verification/completion timestamps.
4. Loads renditions tied to that exact source-version ID, asset, video and source digest.
5. Selects only the highest immutable revision for each rendition profile; historical revisions remain stored but are not chosen implicitly.
6. Fails closed with `ASSET_SOURCE_UNBOUND` or `RENDITION_NOT_BOUND` when the source or rendition identity is missing or inconsistent.
7. Returns source/rendition references only under `internalVersionRefs`, not in the policy context or client-facing DTO.

The resolver continues to resolve current identity, account state, release decisions and unlisted credentials within its bounded PostgreSQL `RepeatableRead` transaction.

## 3. Isolated PostgreSQL test changes

The playback-context fixture now creates an immutable Phase 4.8 source-version row and an exact source-bound rendition row. The positive path asserts the internal source ID, profile, revision and object-version are resolved. A READY asset with no source-bound rendition must fail closed.

The existing `NEXAFILM_PLAYBACK_CONTEXT_DB_TESTS=true` gate runs only in the GitHub Actions disposable PostgreSQL service; no shared database is a valid target for this flag.

## 4. Security boundaries

- No HTTP route, player integration, actual provider adapter or real grant is enabled by this subtask.
- No source or rendition key, object version, digest, database ID, share secret or token hash may be included in client responses, page props, URLs or logs.
- No HLS manifest, playlist, segment, subtitle, media byte or source URL is served.
- No provider account, paid resource, billing setting, runtime secret, Preview database, Neon database or Production resource is changed.
- Real playback remains NO-GO until the remaining Phase 4.9 route, provider-grant, child-resource authorization, cache-isolation, revocation and end-to-end gates are implemented and separately verified.

## 5. Verification

GitHub Actions push [#47684568651](https://github.com/Prakash7920/movieshub/actions/runs/47684568651): **SUCCESS**. Prisma schema validation and Client generation, fresh disposable PostgreSQL migration deploy/status, full suite (**164 passed, 0 failed**), TypeScript and Next.js production build all PASS.

Vercel Preview status: **SUCCESS** — [deployment](https://vercel.com/nexa-cead/movieshub/CPyxWWeA4XHuUW9DGB1aUDAJ1pWa). PR #20 remains open and unmerged.

This PASS closes Subtask 4.9.1 only. Phase 4.9 overall remains IN PROGRESS; real playback remains NO-GO.
