# NexaFilm Phase 4.6 — Trusted Playback Write Services

**Completed:** 2026-12-06 (Asia/Kolkata)  
**Status:** IMPLEMENTATION + ISOLATED POSTGRESQL TESTS + PUSH/PR CI + VERCEL PASS  
**Branch:** `rebuild/youtube-style-video-platform`  
**Verified implementation commit:** `41b971e284e9073a1a60dcebd57039121ea57b99`  
**Pull request:** [#20 — open and unmerged](https://github.com/Prakash7920/movieshub/pull/20)

## 1. Scope

Implemented trusted server-side write services for reviewer-capability grant/revocation and append-only moderation/copyright playback-release decisions. All privileged writes and their audit events share one Prisma transaction.

This checkpoint does not add an HTTP route, playback API, UI, player, media provider, provider grant, source URL, HLS manifest/segment delivery, share-link creation UI or media bytes. It does not add share-secret issuance/rotation/revocation; that is the next separate checkpoint.

## 2. Services

Added `lib/playback/playback-write-services.ts`:

- `grantPlaybackReviewerCapability(input)`
- `revokePlaybackReviewerCapability(input)`
- `appendPlaybackReleaseDecision(input)`

The module also exports `createPlaybackWriteServices({ database, now? })` for isolated tests. The default exports use the application Prisma client but are not wired to any route or client caller.

### Reviewer assignment grant

- The grantor must be a different active, email-verified ADMIN or SUPERADMIN.
- The reviewer must be active and email-verified.
- The assignment must be scoped to exactly one moderation case or copyright claim.
- Moderation reviewer must be the case's current assignee and cannot be the video owner.
- Copyright reviewer must be the claim's current reviewer and cannot be the video owner or claimant.
- The authority-policy version is required; expiry must be in the future if supplied.
- An existing active assignment for the same case/claim conflicts.
- PostgreSQL insert triggers and partial unique indexes remain in force as final integrity guards.

ADMIN/SUPERADMIN status authorizes assignment issuance only; it does not by itself authorize a release decision.

### Reviewer assignment revocation

- Only an active, verified ADMIN/SUPERADMIN can revoke.
- A conditional `updateMany` requires the assignment to remain unrevoked; a second revocation returns a conflict.
- The existing PostgreSQL trigger preserves immutable assignment identity and prevents deletion or a second state transition.

### Append-only release decisions

- The actor must be an active, verified reviewer and cannot own the video.
- The input must select exactly one gate/source pair: MODERATION + a same-video closed ACTIONED/DISMISSED case, or COPYRIGHT + a same-video RESOLVED/DISMISSED claim.
- The source must still be assigned to/reviewed by the actor. Copyright claimant self-review is denied.
- Another open/reviewing moderation case or open/needs-information/reviewing copyright claim for the same video blocks a release write.
- The actor must have a current, non-revoked, non-expired reviewer assignment matching reviewer ID, exact source, capability and authority-policy version.
- Existing chain history is checked for contiguous sequence and parent identity. The service appends the next sequence and supersedes only the current head.
- Previous decision records are never updated or deleted. Existing PostgreSQL triggers enforce same-video/source-gate scope, exact sequence extension and append-only behavior.

Decision values remain the existing `ALLOW`, `HOLD` and `REMOVE`; the service does not interpret them as a media-delivery grant.

## 3. Audit and transaction safety

Each privileged mutation writes an `AdminAuditLog` event through the existing `writeAdminAuditEvent(tx, ...)` helper in the same transaction:

- `PLAYBACK_REVIEWER_CAPABILITY_GRANTED`
- `PLAYBACK_REVIEWER_CAPABILITY_REVOKED`
- `PLAYBACK_RELEASE_DECISION_RECORDED`

The audit metadata contains identifiers, capability/gate, reason/policy version, and expiry or evidence hash where relevant. It excludes bearer secrets and media/provider locations. Audit write failure aborts the mutation transaction.

Transaction-scoped PostgreSQL advisory locks serialize writes to a reviewer scope and a video/gate decision chain. The service uses bounded `ReadCommitted` transactions so a writer that waits for the lock reads the prior writer's committed head in the following statement. Existing unique constraints and triggers remain the final persistence guards. Serialization/unique conflicts are returned as safe conflict results.

## 4. PostgreSQL tests

Added `tests/playback-write-services.test.ts`, enabled with `NEXAFILM_PLAYBACK_WRITE_DB_TESTS=true`. The flag is set only in `.github/workflows/video-platform-ci.yml`, where GitHub Actions provisions a fresh PostgreSQL 16 service, applies the repository migrations, executes tests and destroys the service.

Six nested tests cover:

1. Non-admin grant denial; scoped moderation grant; audit row and actor; duplicate active grant conflict.
2. Copyright reviewer grant; one-time administrative revocation; audit row; repeat and unauthorized revocation denial.
3. Separate moderation and copyright release chains; current scoped assignments; sequential HOLD supersession; append-only UPDATE/DELETE rejection; decision audit.
4. Non-reviewer/source mismatch, video-owner self-review and a subsequently revoked assignment cannot write a release.
5. Concurrent writes to one video/gate serialize to exactly one sequence 1 and one sequence 2 with an unbroken parent link.
6. Expired grant requests and malformed evidence SHA-256 are rejected before writes.

## 5. Verification evidence

Verified on commit `41b971e284e9073a1a60dcebd57039121ea57b99`:

- GitHub Actions push [run #47676619079](https://github.com/Prakash7920/movieshub/actions/runs/47676619079): **SUCCESS**.
- GitHub Actions pull-request [run #47676625732](https://github.com/Prakash7920/movieshub/actions/runs/47676625732): **SUCCESS**.
- Both passed dependency installation, Prisma schema validation, Prisma Client generation, fresh disposable PostgreSQL migration deploy/status, full test suite (**144 passed, 0 failed**), TypeScript and Next.js production build.
- Phase 4.6 PostgreSQL test group: **6 nested subtests passed**.
- Vercel commit status: **SUCCESS** — [Preview deployment details](https://vercel.com/nexa-cead/movieshub/7dLK9ooC8g4qc7rwKBpt7jUxW7g2).

## 6. Explicit NO-GO boundaries

- No HTTP route, playback API, player or UI was added.
- No provider adapter, real playback grant, signed source URL, manifest or media bytes were issued or served.
- No owner-only share-secret create/rotate/revoke or one-time reveal service exists yet.
- No immutable derived-rendition version is stored; source object-version binding alone is insufficient for a future provider grant.
- No Prisma schema migration or SQL migration was added in Phase 4.6.
- No Preview/Production/Neon database was changed or migrated. Tests used disposable GitHub Actions PostgreSQL only.
- PR #20 remains open and unmerged.

**Playback remains NO-GO.** These trusted write services provide an audited persistence path for reviewer decisions; they do not issue playback grants or make videos playable.

## 7. Next single checkpoint

After separate approval: **Phase 4.7 — owner-only unlisted share-credential create/rotate/revoke services with one-time secret reveal and isolated PostgreSQL tests only.** Do not add HTTP routes, share-link UI, playback API, provider integration, grant delivery or media serving.
