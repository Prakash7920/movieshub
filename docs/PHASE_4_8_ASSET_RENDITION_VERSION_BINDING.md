# NexaFilm Phase 4.8 — Immutable Source-to-Rendition Version Binding

**Completed:** 2026-12-06 (Asia/Kolkata)  
**Status:** IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + CI PASS  
**Branch:** \`rebuild/youtube-style-video-platform\`  
**Verified implementation commit:** \`ca312f8e9a49686ca2b085938aa644ebdf08391b\`  
**GitHub Actions:** [push run #47679888296 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/47679888296)  
**Vercel Preview:** [commit deployment — SUCCESS](https://vercel.com/nexa-cead/movieshub/EmMLCzN383bfmNFHRFUF5GpmQn25)

## 1. Scope

Added immutable persistence and server-side append services that bind a derived rendition to one exact verified source version. This closes the asset-lineage data requirement that remained after Phase 4.7.

This checkpoint is persistence and isolated test work only. It does not add a playback endpoint, player, provider adapter, playback grant, HLS manifest/segment delivery, media serving, public playback, or an upload activation path.

## 2. Immutable source versions

Added Prisma model \`VideoAssetSourceVersion\` and its additive migration:

\`prisma/migrations/20261207000000_phase_4_8_asset_rendition_version_binding/migration.sql\`

Each source-version row stores:
- the exact \`VideoAsset\`, video and completed \`UploadIntent\` identities;
- a sequential source version number;
- source object key and provider object-version identifier;
- source SHA-256, verified byte count and MIME type;
- source media metadata copied from the current \`VideoAsset\` snapshot.

PostgreSQL insertion guards require the UploadIntent to be \`COMPLETED\`, with verified bytes equal to declared bytes and non-null source hash, object version, verification timestamp and completion timestamp. The source snapshot must exactly match the UploadIntent and current VideoAsset facts. A unique UploadIntent binding prevents one upload receipt from being reused for multiple source versions.

Source version numbers are contiguous per asset. A transaction-scoped PostgreSQL advisory lock serializes appends. Database triggers reject UPDATE, DELETE and TRUNCATE, so historical source identity and digest cannot be rewritten or removed through ordinary SQL operations.

## 3. Exact rendition-to-source binding

Added Prisma model \`VideoRenditionVersion\`. Every rendition row stores:
- its source-version ID, asset ID and video ID;
- the source SHA-256 copied from that exact source version;
- a normalized rendition profile key and sequential revision;
- rendition object key and object-version identifier;
- rendition SHA-256, byte count, MIME type and optional technical metadata.

A composite foreign key binds \`sourceVersionId + assetId + videoId + sourceSha256\` to the exact source-version row. The separate asset/video foreign key and database insert trigger independently reject a cross-asset, cross-video or mismatched-source-digest rendition.

Revision numbers are contiguous for each source-version/profile pair. A transaction-scoped advisory lock serializes concurrent writes to the same pair. Rendition rows are append-only; UPDATE, DELETE and TRUNCATE are rejected by PostgreSQL triggers.

## 4. Server-side write services

Added \`lib/playback/asset-rendition-version-services.ts\`:
- \`appendSourceVersion({ assetId, uploadIntentId })\` reads verified source facts from PostgreSQL; callers cannot supply or override the source digest, object version, byte count or MIME type.
- \`appendRenditionVersion(...)\` reads source identity from the selected immutable source-version row; callers cannot override its asset, video or source digest.

The service validates metadata and uses the same per-asset and per-source/profile locks as the database triggers. It creates persistence records only. It is not wired to an HTTP route, upload worker, media provider or playback request.

## 5. Isolated PostgreSQL tests

Added \`tests/asset-rendition-version-binding.test.ts\`, enabled only when \`NEXAFILM_ASSET_LINEAGE_DB_TESTS=true\`. GitHub Actions sets this flag only for its fresh PostgreSQL 16 service, applies all migrations, runs the test suite and destroys the service at job completion.

Nine nested PostgreSQL cases verify:
1. Exact completed UploadIntent source snapshot and duplicate-binding conflict.
2. Incomplete/unverified source denial and asset/source mismatch denial.
3. Database rejection of a skipped source-version number, even when bypassing the service.
4. Exact source ID, asset, video and SHA-256 rendition binding, including sequential revisions and independent profiles.
5. A second source upload creates a new source version without retargeting earlier renditions.
6. Service and direct-database rejection of cross-asset and mismatched-source-digest rendition references, plus malformed metadata.
7. Concurrent rendition writes serialize to unique contiguous revisions.
8. Concurrent duplicate source binding results in one successful version and one conflict.
9. UPDATE, DELETE and TRUNCATE attempts are rejected for both immutable version tables.

## 6. Verification evidence

Verified on implementation commit \`ca312f8e9a49686ca2b085938aa644ebdf08391b\`:

- GitHub Actions push [run #47679888296](https://github.com/Prakash7920/movieshub/actions/runs/47679888296): **SUCCESS**.
- Prisma schema validation and Prisma Client generation: **PASS**.
- Fresh disposable PostgreSQL migration deploy and migration status: **PASS**.
- Full test suite: **163 passed, 0 failed, 0 skipped**; all nine Phase 4.8 PostgreSQL subtests passed.
- TypeScript check: **PASS**.
- Next.js production build: **PASS**.
- Vercel Preview commit status: **SUCCESS** — [deployment](https://vercel.com/nexa-cead/movieshub/EmMLCzN383bfmNFHRFUF5GpmQn25).

## 7. Explicit boundaries and remaining NO-GO

- No production, Neon or persistent Preview database was migrated or mutated. The new migration ran only against the disposable GitHub Actions PostgreSQL service.
- No pre-existing source/rendition rows were backfilled. A source version can be appended only when a matching verified completed UploadIntent and current VideoAsset snapshot are available.
- No HTTP endpoint, upload activation, transcode worker, media provider integration, provider grant, signed URL, playback route, HLS manifest/segment, media bytes or public playback was added.
- No billing settings, provider resources or runtime secrets were changed.
- The Preview deployment is a build/status verification only; it does not authorize playback or production rollout.
- PR #20 remains open and unmerged.

**Real playback remains NO-GO.** Any later playback checkpoint must select a specific immutable source version and rendition version and bind any authorization/grant to those exact version identities. Playback routes, provider work and media delivery require a separate checkpoint and approval.

**Phase 4.8 exit: PASS (immutable source snapshot + exact composite rendition binding + append-only PostgreSQL guards + isolated integration tests + CI + Preview build).**
