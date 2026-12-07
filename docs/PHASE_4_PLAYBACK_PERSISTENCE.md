# NexaFilm Phase 4.4 — Playback-release and unlisted-share persistence

**Completed:** 2026-12-06 (Asia/Kolkata)  
**Checkpoint:** Phase 4.4 — typed release-decision persistence + hash-only share credentials + isolated PostgreSQL tests  
**Status:** IMPLEMENTATION + DATABASE TESTS + CI PASS  
**Branch:** \`rebuild/youtube-style-video-platform\`  
**Implementation commit:** \`dc6efd24434ed588fbf3a13a3e7eecbdd34f510a\`

## 1. Scope

This checkpoint adds only the persistence foundation required by the future trusted playback-context resolver. It does not create an authorization resolver, an API route, a playback route, a player, a provider adapter, a real grant, a share-link UI, or a media-delivery path.

## 2. Typed playback-release decisions

Added \`VideoPlaybackReleaseDecision\` with:
- independent \`MODERATION\` and \`COPYRIGHT\` gate types;
- \`ALLOW\`, \`HOLD\` and \`REMOVE\` decision values;
- per-video/per-gate sequence, policy version, stable reason code and decision timestamp;
- actor ID plus recorded reviewer capability and authority-policy version;
- optional source ModerationCase or CopyrightClaim and evidence reference/hash;
- optional superseded-decision link.

Database integrity:
- one chain root per video/gate;
- one successor per prior decision;
- unique sequence per video/gate;
- insertion trigger requires sequence 1 for a root and exactly parent sequence + 1 for a successor;
- a successor must stay on the same video and gate;
- source case/claim, when supplied, must belong to the same video;
- the gate and recorded capability string must match (\`video.moderation.release\` or \`video.copyright.clearance\`);
- UPDATE and DELETE are rejected by a database trigger; corrections and new holds/removals are appended as successors;
- video, actor, case/claim and parent relations use delete-restrict behavior.

The database checks the integrity and recorded capability contract. It does **not** prove that the actor was actually granted that capability at decision time. The future decision-writing/resolver layer must validate current authority, account status, reviewer assignment and separation-of-duty policy, and must not infer authority from \`ADMIN\` or \`SUPERADMIN\`.

## 3. Hash-only unlisted-share credentials

Added \`VideoShareCredential\` containing:
- credential ID and target video ID;
- creator user ID;
- unique \`tokenHash\` stored as 64-character lowercase SHA-256 hex;
- optional rotation-parent credential ID;
- creation, optional expiry and optional revocation timestamps.

Database integrity:
- no plaintext secret/token field exists;
- hash format is checked in PostgreSQL;
- a credential may be created only for an existing \`UNLISTED\` video;
- its creator must be the video's current channel owner at insertion;
- the rotation parent must belong to the same video;
- a single root and one successor per credential maintain one rotation chain;
- a partial unique index permits only one **unrevoked** credential per video;
- hash and identity fields are immutable; a credential may transition once from unrevoked to revoked; reactivation and DELETE are rejected;
- expiry must be later than creation time.

Expiry does not automatically update \`revokedAt\`. A replacement requires the current unrevoked credential to be explicitly revoked first. Future resolver logic must independently check the expiry timestamp, revocation state and current video visibility/account/asset/release conditions on every request.

The raw 256-bit test secret is generated only in process memory by the integration test; the database receives its SHA-256 digest. Production issuance, reveal-once behavior, lookup/verification, rate limiting, link transport and rotation service are **not** implemented in this checkpoint.

## 4. Migration and test verification

- Additive migration: \`prisma/migrations/20261206180000_playback_release_persistence/migration.sql\`.
- Prisma schema updated with both models, enums and relations.
- \`tests/playback-persistence.test.ts\` exercises independent gates, root/successor sequence integrity, same-video source binding, capability-string consistency, append-only enforcement, hash-only storage, video visibility/owner guards, expiry, revocation, rotation and mutation rejection.
- The integration suite runs under \`NEXAFILM_PLAYBACK_DB_TESTS=true\`; the workflow sets this flag only for its newly started disposable PostgreSQL service. The suite retains immutable event rows, so it must not be pointed at Production or a shared persistent database.
- \`npm test\` includes the new test file.

### GitHub Actions and Preview evidence

All results below are for implementation commit \`dc6efd24434ed588fbf3a13a3e7eecbdd34f510a\`:
- Push CI [run #47672947608](https://github.com/Prakash7920/movieshub/actions/runs/47672947608): **SUCCESS**.
- Pull-request CI [run #47672952310](https://github.com/Prakash7920/movieshub/actions/runs/47672952310): **SUCCESS**.
- Both workflows passed dependency install, Prisma schema validation, Prisma Client generation, fresh migration deployment to disposable PostgreSQL, migration status, full unit tests (including playback persistence DB tests), TypeScript and Next.js production build.
- Vercel commit status: **SUCCESS**.

## 5. Explicitly out of scope / still NO-GO

- No trusted playback-context resolver or decision-writing service.
- No actual role/capability assignment, reviewer authorization or separation-of-duty enforcement.
- No share-secret issuance/reveal/verification service, API, UI or link delivery.
- No immutable rendition-version binding to VideoAsset; source SHA-256 alone remains insufficient to identify a transcoded rendition set.
- No playback API/route, player, HLS manifest/segment path, provider adapter, real grant, source URL or media bytes.
- No Neon or Production DB migration, schema change, data access or mutation.
- No provider resources, secrets, billing or upload settings changed.
- PR #20 remains open and unmerged.

**Playback remains NO-GO.** Persistence being present does not make any video playable and does not authorize a request by itself.

## 6. Next single checkpoint

After separate approval: **Phase 4.5 — trusted playback-context resolver implementation**, with server-resolved session, current database state, two independently authorized release gates, and hash-only share-secret verification plus unit/isolated PostgreSQL tests. Do not include a playback route, provider adapter, grant delivery or media serving in that checkpoint.
