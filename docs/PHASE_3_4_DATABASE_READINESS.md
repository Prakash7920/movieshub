# NexaFilm — Phase 3.4 Database Readiness

**Review date:** 2026-11-29 (Asia/Kolkata)  
**Checkpoint:** Phase 3.4 infrastructure readiness  
**Result:** **Phase 3.4.1 PASS — fresh creator-platform baseline migration applied and verified on the approved isolated database**  
**Scope:** Fresh isolated Neon project provisioned, followed by one approved baseline migration on the exact new project/main/database target. No API implementation, Preview/Production environment change, provider setup or legacy database modification.

## 1. Active canonical NexaFilm database

The previous candidate databases are retired from the active NexaFilm creator-platform setup. The following newly provisioned project is now the sole target for future creator-platform schema work.

| Setting | Verified value |
|---|---|
| Neon project name | `nexafilm-creator-platform` |
| Neon project ID | `curly-bread-04068700` |
| Region | `aws-ap-southeast-1` — AWS Asia Pacific (Singapore) |
| PostgreSQL major version | 17 |
| Default branch | `main` |
| Branch ID | `br-frosty-band-bi0p30lr` |
| Database name | `nexafilm` |
| Database owner role | `nexafilm_owner` |
| Compute endpoint ID | `ep-mute-fog-biynjhjt` |
| Compute type/state | Read-write / active |
| Compute autoscaling | 0.25–1 CU |
| Initial database schema | Empty at provisioning; now initialized with the verified creator-platform baseline |
| Initial logical size limit reported by Neon | 1 GiB |

The Singapore region is the closest available Neon AWS region for an India-oriented deployment among the regions documented for the platform; it also supports Postgres and the currently documented Object Storage/Functions offerings. The project region is fixed after creation. See the official [Neon regions documentation](https://neon.com/docs/introduction/regions).

The first create request was rejected because the account does not permit setting a custom suspend interval. The successful create request retained the account's default suspend policy. A later attempt to protect the default `main` branch was rejected because the current plan has reached its protected-branch limit. No plan upgrade was attempted; `main` is currently unprotected and this limitation must be addressed before relying on branch protection as a safety control.

## 2. Legacy database targets — retired, retained untouched

These are historical E2E/restore/legacy candidates only. They are not active targets for the creator-video platform and must never receive the new schema migration.

| Legacy project | Branch / database | Catalog result | Active setup status |
|---|---|---|---|
| `nexafilm-e2e-isolated` | `test / movieshub_test` | Legacy OTT schema, including Movie, Subscription, Payment, Advertisement, WatchHistory and a legacy UploadIntent table | Retired from active NexaFilm setup |
| `nexafilm-e2e-isolated` | `test / restore_validation` | Empty database | Retired; restore-validation only |
| `nexafilm-e2e-isolated` | backup branches | Legacy OTT database/schema family | Retained as historical backup |
| `nexafilm-restore-pg17` | `restore-validation / restore_validation` | Restored legacy OTT schema | Retained as restore-validation only |

**No legacy project, database, branch, table, record or backup was deleted or modified.** Their details are retained in this readiness history only so they cannot be mistaken for the new active target.

## 3. What changed

- Created a fresh Neon project named `nexafilm-creator-platform` in `aws-ap-southeast-1`.
- Created default branch `main`, database `nexafilm`, and owner role `nexafilm_owner`.
- Created a read-write compute with 0.25–1 CU autoscaling.
- Verified the project, branch, endpoint and database identity via Neon read-only metadata queries.
- Queried the new database table catalog before migration: **zero user tables**, confirming no legacy OTT schema was copied into it.
- Applied exactly one migration from the active rebuild branch: `prisma/migrations/20261129010000_video_platform_init/migration.sql`.
- The migration contained 111 schema statements. Those statements and the corresponding `_prisma_migrations` history record were committed together in one database transaction to `curly-bread-04068700 / br-frosty-band-bi0p30lr / nexafilm`.
- The recorded SHA-256 checksum is `462dbe76745af4c44ab9bb4f1ae87046779c0cef06c238690dac504b9f7eb826`; migration name is `20261129010000_video_platform_init`; `finished_at` is set, `rolled_back_at` is null and `applied_steps_count=1`.
- Schema verification: 19 application tables exactly match the 19 Prisma models; 14 enums; 28 foreign keys; 69 application indexes plus the Prisma migration-history primary-key index (70 total); zero legacy OTT tables.
- A separate temporary raw-SQL rehearsal branch was used for Prisma schema drift comparison. Prisma CLI `migrate diff --from-url ... --to-schema-datamodel ...` returned an empty migration (zero schema drift). A second fresh rehearsal branch validated the migration-history table/record shape. The raw rehearsal branch created by Neon's prepare workflow was discarded and cleaned up.
- Reclassified the former E2E/restore targets as retired/inactive for current NexaFilm creator-platform work.

## 4. What deliberately did not change

- No Prisma schema file was changed; only the existing approved baseline SQL was applied.
- The Neon migration SQL was applied in one transaction and its standard Prisma migration-history record was inserted in the same transaction. The Prisma CLI `migrate deploy` command itself was **not** run; the schema was instead checked with Prisma CLI drift comparison on a temporary branch and the migration-history entry was verified directly.
- A temporary rehearsal branch connection was used only for the read-only Prisma drift comparison inside the sandbox; it was not added to application configuration or saved as a project environment variable.
- No target-main connection string/password was added to application configuration.
- No Vercel `DATABASE_URL` / `DIRECT_URL` variable was edited, deleted or added. In particular, Production variables remain untouched.
- No local `.env` value or repository secret was edited.
- No storage provider, bucket, webhook, worker, upload route or media-processing service was configured.
- No Production database, app deployment target, DNS, PR merge state or old OTT/E2E/restore database was changed.

The initial baseline has now been applied and verified on `main / nexafilm`. The Vercel Preview app is still deliberately not connected to this database; no Vercel environment variable has been changed.

## 5. Phase 3.4.1 — Initial creator-platform baseline migration: PASS

**Approved target only:** Neon project `curly-bread-04068700` / branch `br-frosty-band-bi0p30lr` (`main`) / database `nexafilm`.

**Migration:** `prisma/migrations/20261129010000_video_platform_init/migration.sql`.

The migration was applied with the Prisma migration-history record in the same atomic Neon SQL transaction. The record's checksum matches the exact migration file. Prisma CLI drift comparison on an isolated rehearsal branch returned an empty migration, and the target schema inventory matches the current Prisma model names and counts.

**Important distinction:** `prisma migrate deploy` was not executed from the sandbox. The SQL and the standard `_prisma_migrations` record were applied atomically through the Neon transaction workflow; schema drift was independently checked with Prisma CLI against a separate rehearsal branch. Do not describe this as a `prisma migrate deploy` run.

**Still unchanged:** Vercel Preview and Production variables, local environment files, production database, provider accounts, storage buckets, webhooks, upload routes, workers and publication/playback capabilities.

## 6. Next gate — Phase 3.4.2

Add the logical UploadIntent, immutable part-plan, quota reservation/window/account-usage and outbox persistence models as a separate checkpoint. Prepare a new migration against the current creator-platform baseline, review the exact SQL, and obtain separate approval before applying it to `curly-bread-04068700 / br-frosty-band-bi0p30lr / nexafilm`.

Only after that persistence checkpoint passes should metadata-only intent creation, idempotency, owner authorization, quota settlement, audit and outbox dispatch be implemented. Browser byte transfer remains disabled until Phase 3.3's separate storage-edge byte-cap proof/gateway gate passes.

## 6. Approval and cost notes

- User approved creation of one fresh, isolated NexaFilm creator-platform project on 2026-11-29.
- The successful project create call returned zero recorded storage, transfer and compute usage at creation.
- This is not a claim that the project is free forever or that future compute/storage use cannot incur charges. Plan usage limits and current billing must be monitored.
- No paid plan upgrade, Neon plan change or additional provider purchase was made.

## 7. Acceptance record

- [x] Fresh project created after explicit approval.
- [x] Project, region, PostgreSQL version, default branch, database and owner role recorded.
- [x] Read-write endpoint identity and autoscaling range verified.
- [x] New database catalog verified empty at creation; no old OTT schema copied.
- [x] Phase 3.4.1 fresh creator-platform baseline applied to the approved main/nexafilm target.
- [x] Prisma migration-history record verified against the exact migration name and checksum.
- [x] Actual 19 application table names exactly match all 19 Prisma models; 14 enums and 28 foreign keys verified.
- [x] Legacy OTT table count remains zero.
- [x] Prisma CLI schema drift comparison on a temporary branch returned an empty migration.
- [x] Old E2E/restore databases retired from active setup documentation but retained untouched.
- [x] No target-main connection string/password added to application configuration; temporary rehearsal connection used only inside the sandbox for schema drift comparison.
- [x] No Vercel/local environment variables changed; Production untouched.
- [x] No UploadIntent API, upload route, storage provider, worker, Vercel env edit or Production change performed.
- [x] No old E2E/restore project or database changed.
- [ ] Phase 3.4.2 UploadIntent/quota/outbox persistence schema and migration: not started.
- [ ] Preview database environment wiring: separate future checkpoint and approval.

**Phase 3.4.1 exit: PASS — baseline migration applied and verified on the new dedicated creator-platform database.**
