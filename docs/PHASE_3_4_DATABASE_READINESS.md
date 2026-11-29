# NexaFilm — Phase 3.4 Database Readiness Gate

**Review date:** 2026-11-29 (Asia/Kolkata)  
**Checkpoint:** Phase 3.4 preflight  
**Result:** **BLOCKED — no compatible, approved dedicated creator-platform database identified**  
**Scope:** Read-only Neon project, branch, database and table-catalog inspection. No database writes, migrations, provisioning, credential retrieval or application environment changes.

## 1. Why this gate exists

Phase 3.4 implements metadata-only UploadIntent creation, idempotency, owner authorization, atomic quota reservation and transactional outbox. Its acceptance requires an isolated NexaFilm creator-video database with a known schema baseline and separate approval for database use/migration.

An existing project name containing "NexaFilm" is not proof that its database is the new creator-video platform database. Do not point the new code at an old OTT database, a restore-validation database, or a test/backup branch.

## 2. Read-only inventory result

| Neon project label | Branch / database | Catalog result | Decision |
|---|---|---|---|
| `nexafilm-e2e-isolated` | `test` / `movieshub_test` | Legacy OTT schema includes `Movie`, `Subscription`, `Payment`, `Advertisement`, `WatchHistory`, `Watchlist`, `CreatorSubmission`, plus a legacy `UploadIntent` table | **DO NOT USE** |
| `nexafilm-e2e-isolated` | `test` / `restore_validation` | No user tables found | **NOT INITIALIZED / DO NOT USE** |
| `nexafilm-e2e-isolated` | backup branches created before recovery | Retain the same old OTT database names and schema family | **BACKUP ONLY / DO NOT USE** |
| `nexafilm-restore-pg17` | `restore-validation` / `restore_validation` | Restored legacy OTT schema includes `Movie`, `Subscription`, `Payment`, `WatchHistory` and related legacy models | **RESTORE VALIDATION ONLY / DO NOT USE** |

Inspection was limited to project/branch/database metadata and public-schema table names. No application rows, credentials, connection strings or secret values were fetched. No old OTT database or backup branch was modified.

## 3. Gate decision

**Phase 3.4 implementation cannot start safely yet.**

- No suitable, dedicated database containing the fresh NexaFilm creator-video schema was verified.
- The existing E2E/restore databases are old OTT or empty restore-validation targets.
- The new `User`, `Channel`, `Video`, `VideoAsset` schema baseline must not be applied to those old OTT databases.
- Creating a fresh isolated project/database is an infrastructure write and may incur usage. The current "start Phase 3.4" approval does not silently authorize that separate provisioning operation.
- No code endpoint, Prisma model, migration, Vercel environment variable, provider secret or database resource was changed during this preflight.

## 4. Exact prerequisite before resuming Phase 3.4

Obtain explicit approval to provision a **new, isolated NexaFilm creator-platform database/project** (not the E2E, restore, backup or legacy MoviesHub/OTT project), then:
1. Record the exact project, region, branch and database selected.
2. Establish that its target branch is isolated and has the correct fresh creator-platform schema baseline.
3. Obtain separate approval for the exact Prisma migration set and target branch.
4. Apply and verify schema migration only on that approved isolated target.
5. Configure only the required Preview database environment after the target has passed verification; never alter Production implicitly.

After the database gate passes, Phase 3.4 scope remains metadata-only intent creation, owner-bound authorization, idempotency, atomic quotas, audit and transactional outbox. Browser byte transfer remains disabled; the S3 multipart byte-cap proof from Phase 3.3 is a separate later gate.

## 5. Phase 3.4 preflight acceptance record

- [x] Searched Neon inventory for NexaFilm-labelled projects.
- [x] Inspected branch/database metadata for candidate projects.
- [x] Checked candidate database table catalogs read-only.
- [x] Identified legacy OTT schemas and empty restore-validation database; excluded them from NexaFilm creator-platform use.
- [x] No database, branch, table, migration, credential, secret or app configuration was changed.
- [ ] A fresh dedicated creator-platform database is provisioned with explicit approval.
- [ ] Exact migration target and migration set separately approved.

**Phase 3.4 preflight: BLOCKED.** This is a readiness result, not a failure of the Phase 3.3 design and not permission to modify existing databases.
