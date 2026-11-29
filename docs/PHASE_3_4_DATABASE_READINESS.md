# NexaFilm — Phase 3.4 Database Readiness

**Review date:** 2026-11-30 (Asia/Kolkata)  
**Checkpoint:** Phase 3.4 infrastructure readiness  
**Result:** **Phase 3.4.1 PASS; Phase 3.4.2 persistence schema and migration applied to the approved main/nexafilm database and verified — PASS**  
**Scope:** Fresh isolated Neon project and approved baseline; Phase 3.4.2 persistence schema and exact migration were prepared, rehearsed on a disposable branch, explicitly approved, applied atomically to main with Prisma migration history, and read-back verified. No API implementation, Preview/Production environment change, provider setup or legacy database modification.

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

## 6. Phase 3.4.2 — UploadIntent persistence schema and main migration: PASS

**Exact migration:** `prisma/migrations/20261129120000_upload_intent_persistence/migration.sql`  
**GitHub migration blob SHA:** `b647b3724768fb15082846d20197d92898396b67`  
**SHA-256:** `690628eef32d1cf2b92c8437aa307d5de03cb88fd10932019410d96b4db53b9d`  
**Applied target:** Neon project `curly-bread-04068700` / default branch `br-frosty-band-bi0p30lr` (`main`) / database `nexafilm`.

The Prisma schema defines six persistence models: `UploadIntent`, `UploadPartPlan`, `UploadQuotaReservation`, `UploadQuotaWindow`, `UploadAccountUsage` and `OutboxEvent`, plus four lifecycle enums. The migration includes 20 database CHECK constraints for positive/non-negative sizes and counters, valid quota windows and quota bounds, reservation terminal-state timestamps, observed part-size requirements, and outbox lease/publish consistency.

Composite foreign keys enforce that the intent's channel belongs to its owner, the video belongs to that channel, and a reservation's intent and quota window both belong to the same owner. User/channel/video and quota evidence deletion is restricted; part-plan children cascade with their intent.

**Preparation and validation evidence:**
- Prisma schema validation and Prisma Client generation PASS.
- `npm test`: 45/45 PASS; TypeScript PASS; Next.js production build PASS; `git diff --check` PASS.
- The exact migration was rehearsed on a disposable Neon child branch before approval; 42 migration SQL statements executed successfully.
- Rehearsal catalog: 26 tables including `_prisma_migrations`, 18 enums, 37 foreign keys, 99 indexes, 20 CHECK constraints and zero legacy OTT tables.
- Read-only catalog inspection confirmed the composite ownership foreign keys and all 20 CHECK constraints. Prisma CLI `migrate diff --from-url … --to-schema-datamodel … --script` returned an empty migration (zero schema drift).
- The disposable rehearsal branch was discarded and deleted before the main apply.

**Approved main apply and read-back:**
- User separately approved this exact migration and exact project/branch/database target.
- The 42 SQL statements from the committed migration and its matching `_prisma_migrations` row were applied in one Neon SQL transaction (43 transaction statements total). The transaction completed successfully.
- Migration history read-back: name `20261129120000_upload_intent_persistence`; checksum matches the SHA-256 above; `finished_at` is populated; `rolled_back_at` is null; `applied_steps_count=1`.
- Main catalog read-back: **26 total tables** (25 application tables + `_prisma_migrations`), **18 enums**, **37 foreign keys**, **99 indexes**, **20 CHECK constraints**, and **zero legacy OTT tables**.
- All six new persistence tables exist with the expected columns, indexes and constraints. All six have **zero rows**; no upload intent or outbox work was created.
- Prisma migration tracking is present and verified. **The Prisma CLI `migrate deploy` command itself was not run**; the exact migration SQL and standard Prisma history row were applied atomically through Neon's SQL transaction workflow.

**Still not performed:** Preview or Production `DATABASE_URL`/`DIRECT_URL` changes; API routes; storage account/provider/bucket/secret; upload capability; worker; media transfer or playback; Production changes; PR merge. No old OTT/E2E/restore database was changed. Browser byte transfer remains disabled pending the separate storage-edge hard-byte-cap proof or approved trusted-gateway design.

**Phase 3.4.2 exit: PASS — exact migration applied to the approved main/nexafilm target and independently read-back verified.**

**Next single checkpoint:** Phase 3.4.3 — metadata-only UploadIntent creation. Scope it to the authenticated server-side create transaction and API endpoint: verified/non-banned account check, active owned-channel and same-channel private draft binding, owner-scoped idempotency/fingerprint, atomic quota-window reservation and account usage counters, immutable part-plan persistence, and an audit record. No signed URL, storage provider call, browser byte transfer, upload worker, outbox dispatcher, playback, Preview DB environment wiring or Production change in this checkpoint.
  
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
- [x] Phase 3.4.2 persistence models and exact migration authored, validated and rehearsed on a disposable branch; schema drift = zero.
- [x] Temporary Phase 3.4.2 rehearsal branch discarded/deleted before main apply.
- [x] Exact Phase 3.4.2 migration separately approved and applied to project `curly-bread-04068700` / `br-frosty-band-bi0p30lr` (`main`) / `nexafilm` in one transaction with its Prisma migration-history row.
- [x] Main read-back verified: 26 total tables, 18 enums, 37 foreign keys, 99 indexes, 20 CHECK constraints, zero legacy OTT tables; six new tables are empty.
- [ ] Phase 3.4.3 metadata-only UploadIntent creation service/API: next checkpoint, not started.
- [ ] Preview database environment wiring: separate future checkpoint and approval.

**Phase 3.4.1 exit: PASS — baseline migration applied and verified on the new dedicated creator-platform database.**

**Phase 3.4.2 exit: PASS — exact migration applied and verified on the approved main/nexafilm database.**
