# NexaFilm Phase 4.7 — Owner-Only Unlisted Share-Credential Services

**Completed:** 2026-12-06 (Asia/Kolkata)  
**Status:** IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + PUSH/PR CI + VERCEL PASS  
**Branch:** `rebuild/youtube-style-video-platform`  
**Verified implementation commit:** `264d74bfd580592508391b41b19b5007eded5a5e`  
**Pull request:** [#20 — open and unmerged](https://github.com/Prakash7920/movieshub/pull/20)

## 1. Scope

Implemented server-side owner-only create, rotate and revoke services for UNLISTED video share credentials. A raw 256-bit secret is revealed only in the successful create or rotate response. The database and audit trail do not store the raw secret.

No HTTP route, share-link UI, playback API, player, provider adapter, playback grant, HLS manifest/segment delivery or media bytes were added. No Prisma schema or SQL migration was needed.

## 2. Services

Added `lib/playback/share-credential-services.ts`:

- `createShareCredential(input)`
- `rotateShareCredential(input)`
- `revokeShareCredential(input)`
- `createShareCredentialServices({ database, now?, generateSecret? })` for isolated tests.

The default exported functions use the application Prisma client, but no route or UI calls them in this checkpoint.

### Owner and video authorization

For every operation, the service re-reads the actor and video inside PostgreSQL. The actor must be the exact video-channel owner, email-verified and not banned. The video visibility must be exactly `UNLISTED`. Non-owners and PRIVATE/PUBLIC videos are rejected. The service does not trust a caller-supplied owner relation.

### Create and one-time reveal

- The service generates 32 cryptographically random bytes and encodes them as 64 lowercase hexadecimal characters.
- Only `hashShareSecret(secret)` (SHA-256) is stored in `VideoShareCredential.tokenHash`.
- A first create is allowed only when the video has no credential history; an existing or previously revoked chain returns a conflict.
- The successful response contains `credentialId`, the raw `secret` and expiry. The raw secret is not stored in another column, audit record or log.
- There is no service method to fetch or reveal the secret again. The owner must retain the one-time returned value.

### Rotate

- Rotation requires `expectedCredentialId` to equal the current chain head; a stale request conflicts.
- If the head is active, it is revoked and the new credential is appended as a child in the same transaction.
- If the head was already revoked, a new child may be appended without changing or reviving any prior credential.
- Omitted expiry preserves the current head expiry. A supplied expiry is validated; explicit `null` means no expiry.
- The new raw secret is returned only in that successful rotation response.

### Revoke

- Only the current active chain head can be revoked by the channel owner.
- Revocation is a conditional one-way update; repeated or stale calls conflict.
- No new secret is revealed by revoke.

## 3. Credential-chain, locking and audit integrity

- The service validates one root, no forks or cycles, full chain reachability, same-video/current-owner identity, at most one unrevoked row, and that any unrevoked row is the current head.
- Transaction-scoped PostgreSQL advisory locks serialize create/rotate/revoke operations for one video.
- Existing PostgreSQL constraints and triggers continue to enforce UNLISTED-only creation, current owner binding, unique hash, one root, one active credential, same-video rotation, immutable credential identity/hash and revoke-only history.
- Each successful create, rotate or revoke writes a corresponding `AdminAuditLog` event inside the same Prisma transaction. Audit metadata contains only non-sensitive IDs/expiry; it excludes both raw secret and token hash. Audit failure rolls the mutation back.

Audit actions:
- `VIDEO_SHARE_CREDENTIAL_CREATED`
- `VIDEO_SHARE_CREDENTIAL_ROTATED`
- `VIDEO_SHARE_CREDENTIAL_REVOKED`

## 4. Isolated PostgreSQL tests

Added `tests/share-credential-services.test.ts`, gated by `NEXAFILM_SHARE_CREDENTIAL_DB_TESTS=true`. CI enables this flag only while GitHub Actions provisions a fresh PostgreSQL 16 service, applies all migrations, runs the tests and destroys the service.

Eight nested tests cover:
1. Owner-only initial UNLISTED credential create; one-time secret response; SHA-256 hash-only persistence; no secret/hash in audit; duplicate create conflict.
2. Non-owner, banned, unverified and non-UNLISTED authorization denials without writes.
3. Past expiry and malformed IDs rejected; future expiry persisted.
4. Atomic rotation; prior credential revoked; new child hash-only; raw values absent from DB/audit; stale expected ID rejected.
5. Rotation after a previously revoked head without reviving an old credential.
6. Owner-only one-time revocation, audit event and repeated-call conflict.
7. Concurrent first-time creates converge to exactly one row and one successful reveal.
8. Concurrent rotations using the same expected head allow exactly one replacement.

## 5. Verification evidence

Verified on implementation commit `264d74bfd580592508391b41b19b5007eded5a5e`:

- GitHub Actions push [run #47677816234](https://github.com/Prakash7920/movieshub/actions/runs/47677816234): **SUCCESS**.
- GitHub Actions pull-request [run #47677820766](https://github.com/Prakash7920/movieshub/actions/runs/47677820766): **SUCCESS**.
- Each passed dependency installation, Prisma validation, Prisma Client generation, fresh disposable PostgreSQL migration deploy/status, full tests (**153 passed, 0 failed**), TypeScript and Next.js production build.
- Phase 4.7 PostgreSQL suite: **8 nested subtests passed**.
- Vercel commit status: **SUCCESS** — [Preview deployment details](https://vercel.com/nexa-cead/movieshub/G5LRpepNroG3mcd4NTQ3tmaoXUoP).

## 6. Explicit NO-GO boundaries

- No HTTP route, API endpoint, share-link UI, playback API or player integration was added.
- No raw secret is stored or retrievable after the create/rotate response; the persisted representation is a SHA-256 hash only.
- No provider, playback grant, signed URL, HLS manifest/segment, media delivery or media bytes were created.
- No immutable derived-rendition version is stored yet; source-object version lineage alone is insufficient for a future provider grant.
- No Prisma schema or SQL migration was added in Phase 4.7.
- No Preview/Production/Neon database was changed or migrated. Tests used disposable GitHub Actions PostgreSQL only.
- PR #20 remains open and unmerged.

**Playback remains NO-GO.** The new services manage bearer credentials securely but do not make videos playable or authorize media delivery.

## 7. Next single checkpoint

After separate approval: **Phase 4.8 — design and implement immutable source-to-rendition version binding, with isolated PostgreSQL tests only.** Do not add playback HTTP routes, provider integration, grant delivery, HLS/media serving or public playback.