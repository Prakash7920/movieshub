# NexaFilm — Phase 3.4 Database Readiness

**Review date:** 2026-12-01 (Asia/Kolkata)  
**Checkpoint:** Phase 3.4 infrastructure readiness  
**Result:** **Phase 3.4.1 PASS; Phase 3.4.2 persistence schema/migration PASS; Phase 3.4.3 metadata-only UploadIntent creation PASS; Phase 3.4.4 owner-scoped status/cancellation/expiry settlement PASS; Phase 3.4.5 Preview readiness inspection PASS; Phase 3.4.6 Preview-only database connection PASS**  
**Scope:** Fresh isolated Neon project and approved baseline; Phase 3.4.2 persistence schema/migration were applied and read-back verified; Phase 3.4.3 and 3.4.4 implement owner-bound metadata-only UploadIntent creation, status, cancellation and expiry settlement with PostgreSQL CI, TypeScript, production-build and Preview verification. No storage provider, upload capability, byte transfer, Production environment change or legacy database modification; Phase 3.4.6 adds only branch-specific Preview database wiring.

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
- During baseline migration, no Vercel `DATABASE_URL` / `DIRECT_URL` variable was edited, deleted or added. Phase 3.4.6 later added two branch-specific Preview-only variables; Production variables remain untouched.
- No local `.env` value or repository secret was edited.
- No storage provider, bucket, webhook, worker, upload route or media-processing service was configured.
- No Production database, app deployment target, DNS, PR merge state or old OTT/E2E/restore database was changed.

The initial baseline has now been applied and verified on `main / nexafilm`. At the end of initial baseline/migration work, the Vercel Preview app was not connected to this database. Phase 3.4.6 below records the later, separately approved branch-specific Preview connection.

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

**Phase 3.4.2 exit: PASS — exact migration applied to the approved main/nexafilm database and read-back verified. Phase 3.4.3 implementation and verification are recorded in Section 8 below.
  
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
- [x] Phase 3.4.3 metadata-only UploadIntent creation service/API implemented and verified; evidence recorded in Section 8.
- [x] Phase 3.4.4 owner-scoped status/cancellation/expiry service and API implemented; atomic quota/usage release, audit, outbox and race tests passed; evidence recorded in Section 9.
- [x] Phase 3.4.6 branch-specific Preview-only `DATABASE_URL` and restricted `DIRECT_URL` configured and verified; Production unchanged.

**Phase 3.4.1 exit: PASS — baseline migration applied and verified on the new dedicated creator-platform database.**

**Phase 3.4.2 exit: PASS — exact migration applied and verified on the approved main/nexafilm database.**

## 8. Phase 3.4.3 — Metadata-only UploadIntent creation: PASS

**Branch commit:** `25783f216d650f3e25637404376bac372a1a7c38`  
**GitHub Actions:** [Run #46298496640 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/46298496640)  
**Vercel Preview:** [READY](https://movieshub-ata74zlcx-nexa-cead.vercel.app) — deployment `dpl_5NNYN4tuQg8CfwXxaFVUaytFPW8S`; Vercel commit check SUCCESS.

**Implemented scope:**
- Added `POST /api/studio/uploads` in the Node.js runtime. Requests require an authenticated session, same-origin request, JSON body under 16 KiB, valid `Idempotency-Key`, strict metadata schema and per-user/per-network rate limits.
- The service re-reads the user row and requires verified/non-banned status. It resolves the ACTIVE channel from the session actor's `ownerUserId`, then loads the video by compound `id + channelId` and requires `DRAFT` + `PRIVATE`.
- The idempotency key is HMAC-hashed with a server secret; raw keys are never persisted. A canonical metadata/policy fingerprint distinguishes safe replay from changed-payload conflict.
- A serializable database transaction creates the UploadIntent with a server-generated quarantine object key, contiguous exact-size immutable part-plan rows, the quota-window reservation, active-intent usage increment and audit event. Conditional updates and bounded serialization/race retries protect the counters.
- The response is a safe no-store projection. It omits storage object key, provider upload ID, HMAC/hash material and all upload capabilities.
- No OutboxEvent is emitted at creation: no asynchronous work is dispatched by metadata reservation alone.

**Provisional quota policy disclosed for this checkpoint:** 4 GiB maximum per intent, 64 MiB target part size, three unfinished intents, 24-hour intent expiry. Daily byte quota is provisionally 12 GiB (three times the 4 GiB per-intent ceiling); this is an implementation default for testable admission control, not a separately finalized product/billing policy. Revisit before open beta.

**Verification evidence:**
- Fresh disposable PostgreSQL 16 CI service: Prisma schema validation PASS; Prisma Client generation PASS; fresh `prisma migrate deploy` PASS; `prisma migrate status` confirms up to date.
- Full `npm test` PASS, including the new UploadIntent database tests: creation with exact part plan/reservation/usage/audit; same-key replay; changed-fingerprint conflict; concurrent same-key convergence; cross-owner/video mismatch; unverified/banned/inactive channel denial; exact quota boundary and over-limit rollback; concurrent distinct-key admission capped at three; safe API response and anonymous/cross-origin rejection.
- TypeScript `tsc --noEmit` PASS.
- Vercel production build/typecheck PASS; route table includes `/api/studio/uploads`; deployment READY for the exact branch commit above.
- The new PostgreSQL tests run against a throwaway GitHub Actions database and fixtures are cleaned after each test. No data was added to the dedicated Neon `main/nexafilm` database by these tests.
- Change scope compared with the previous roadmap commit: only `.github/workflows/video-platform-ci.yml`, `app/api/studio/uploads/route.ts`, `lib/uploads/*`, `lib/validations/upload-intent.ts`, `package.json`, and `tests/upload-intent-create.test.ts` changed. No Prisma schema or migration changed.

**Explicit exclusions preserved:** no signed URL/capability, storage provider/bucket/secret, browser byte transfer, upload worker, outbox dispatcher, media processing, public playback, Preview/Production database environment wiring, Production change, or PR merge. PR #20 remains open/unmerged; legacy E2E/restore and previous OTT databases remain untouched. Browser transfer remains NO-GO until provider-edge hard byte-cap proof or an approved trusted streaming gateway is completed.

**Phase 3.4.3 exit: PASS — metadata-only create transaction and endpoint verified.**

**Phase 3.4.4 exit: PASS — owner-scoped status and exactly-once cancellation/expiry settlement verified in Section 9 below.

## 9. Phase 3.4.4 — Owner-scoped status, cancellation and expiry settlement: PASS

**Branch commit:** `3fe22a2a3a27902f574e6c498e06d48a49575361`  
**GitHub Actions:** [Run #46544124353 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/46544124353)  
**Vercel Preview:** [READY](https://movieshub-n8mar0kt2-nexa-cead.vercel.app) — deployment `dpl_7LqL7iYXwqoQGCAhBUwncimeBi68`; Vercel commit status SUCCESS.

**Implemented scope:**
- Added owner-scoped `GET /api/studio/uploads/[id]` and `DELETE /api/studio/uploads/[id]` handlers.
- Every request re-reads the session actor, requires an existing verified/non-banned user and the actor's ACTIVE channel, then selects the intent using the server actor ID, route intent ID and channel binding. Cross-owner or unknown IDs return the same safe 404.
- GET returns only a private/no-store status projection. It omits channel ID, storage object key, provider upload ID, checksums, object version and capability expiry.
- DELETE enforces same-origin protection and per-user/per-network rate limits. It cancels only unexpired RESERVED/ISSUED intents. An already expired RESERVED/ISSUED/RECEIVED intent is settled as EXPIRED instead; terminal/repeated calls do not repeat the release.
- GET opportunistically transitions expired RESERVED/ISSUED/RECEIVED intents to EXPIRED. This is request-triggered expiry settlement only; no scheduled expiry sweeper was introduced.
- State change uses a conditional compare-and-set inside a serializable transaction. The same transaction changes the reservation from RESERVED to RELEASED exactly once, subtracts its byte reservation from the reservation's original quota-window row (including after the UTC day has rolled over), decrements activeIntentCount only when positive, creates one deduplicated `UPLOAD_INTENT_CLEANUP_REQUESTED` outbox event and writes an audit event.
- A compare-and-set/serialization loser retries against the newly persisted state. Counter mismatch or missing/non-RESERVED ledger evidence aborts the transaction; no partial state, reservation, counter, audit or outbox writes are committed.
- No cleanup/outbox dispatcher or storage provider call is included. The outbox event is durable future cleanup intent only.

**Verification evidence:**
- Disposable PostgreSQL 16 CI: Prisma validate, Prisma Client generation, fresh migration deploy and migration-status check PASS.
- Full `npm test`: **63 passed, 0 failed**. Lifecycle DB coverage verifies cancellation release and replay idempotency; expiry for RESERVED, ISSUED and RECEIVED; release from the original quota window after that window is shifted to the prior UTC day; cross-owner 404; unexpired RECEIVED cancellation denial; concurrent status-expiry/DELETE one-time settlement; and banned/unverified actor denial. API tests verify safe projection, private/no-store headers, repeated DELETE response, authentication and same-origin enforcement.
- TypeScript `tsc --noEmit` PASS.
- Next.js production build PASS. Preview route table confirms both `/api/studio/uploads` and `/api/studio/uploads/[id]`.
- The integration tests use only the throwaway GitHub Actions PostgreSQL database. They did not write to the dedicated Neon `main/nexafilm` database.
- No Prisma schema or migration changed; no new migration approval was needed.

**Explicit exclusions preserved:** no signed URL/capability, storage provider/bucket/secret, browser byte transfer, upload worker, outbox dispatcher, media processing, playback/publication, Preview/Production DB environment wiring, Production change, PR merge or legacy OTT/E2E/restore database change. PR #20 remains open/unmerged. Browser transfer remains NO-GO until provider-edge hard-byte-cap proof or an approved trusted streaming gateway is completed.

**Phase 3.4.4 exit: PASS — owner-scoped status and exactly-once cancellation/expiry settlement implemented and verified.**

**Next single checkpoint:** Phase 3.4.8 — Preview migration-owner workflow and schema-drift verification (rehearsal only). Compare the exact deployed Prisma schema/migrations with the isolated Preview branch using the owner credential only in an ephemeral operator environment; prove the runtime role cannot perform DDL or access migration history. Do not apply a migration or change Production.


## 10. Phase 3.4.5 — Preview-only creator-platform database connection readiness: PASS (inspection only)

**Review date:** 2026-12-01 (Asia/Kolkata)

- Confirmed the intended code target is rebuild/youtube-style-video-platform, not the retired OTT implementation.
- Confirmed canonical database target nexafilm-creator-platform / main / nexafilm contains the creator-platform schema and both approved migrations.
- Confirmed the existing rehearsal branch was not the right deployment target for the new Preview connection, and the Vercel project had no branch-specific Preview database variables for the creator-platform branch.
- Confirmed existing general Preview DB variables were not suitable to silently reuse for this new creator-platform connection.
- No configuration or database changes were made during the Phase 3.4.5 inspection itself.
- Production remained untouched.

**Phase 3.4.5 exit: PASS — connection requirements and missing Preview wiring were identified without modifying resources.**

## 11. Phase 3.4.6 — Preview-only creator-platform database connection: PASS

**Approved scope:** one new isolated child branch, one least-privilege runtime role, two branch-scoped Vercel Preview variables, one Preview redeployment and a live database health check. No Production changes.

### Isolated Neon Preview branch

| Setting | Verified value |
|---|---|
| Project | nexafilm-creator-platform |
| Project ID | curly-bread-04068700 |
| Parent branch | main (br-frosty-band-bi0p30lr) |
| Preview branch | phase-3-4-6-preview-connection |
| Preview branch ID | br-curly-flower-binbod1t |
| Database | nexafilm |
| PostgreSQL | 17 |
| Branch state | ready |
| Compute endpoint | ep-muddy-pond-bik160np |
| Pooler | Disabled; direct endpoint used |

- Branch created from the canonical main snapshot. It is a non-default child branch.
- Read-only catalog checks confirmed 26 public tables, including _prisma_migrations, and no legacy Movie table.
- Migration-history read-back showed 20261129010000_video_platform_init and 20261129120000_upload_intent_persistence both finished, with no rollback marker.
- The account rejected a custom compute suspend interval. The branch was therefore created using the account's default compute policy; no account or plan setting was changed.
- The branch is not protected. The plan's protected-branch limit remains an operational limitation; the branch-scoped credential and isolated endpoint are the controls used for this checkpoint.

### Least-privilege Preview role

- Created nexafilm_app_preview on branch br-curly-flower-binbod1t, scoped to database nexafilm and schema public, with read_write access.
- Role connection test returned current_user = nexafilm_app_preview on nexafilm.
- Privilege audit across the 25 application tables: 25/25 SELECT, 25/25 INSERT, 25/25 UPDATE and 25/25 DELETE. The app role has no SELECT, INSERT, UPDATE or DELETE privilege on public._prisma_migrations.
- Privilege audit confirmed 0/25 TRUNCATE privileges, no privileges on public._prisma_migrations, and public schema CREATE privilege is false. The role is not an owner/admin role and cannot perform schema DDL.
- No test rows or application records were written during this role audit.

### Vercel Preview-only configuration

- Vercel project: movieshub (prj_fzYKrmWIPPwkzQIr1APBvSU9gnlV).
- Added secret DATABASE_URL for target preview, branch rebuild/youtube-style-video-platform, using nexafilm_app_preview and the new Preview branch's direct endpoint.
- Added secret DIRECT_URL for the same exact Preview target and branch using the same least-privilege role. This deliberately overrides any generic Preview DIRECT_URL inherited from older configuration without exposing owner credentials.
- DIRECT_URL is intentionally non-privileged: it is not a schema-migration owner connection. Vercel's configured build command is prisma generate && next build and does not run migrations. Schema migrations remain under the separately approved, controlled owner workflow.
- Both variables are branch-specific Preview secrets; neither targets Production. No generic Preview variable was edited, no Production variable was read/decrypted or changed, and no legacy project variable was modified.
- Environment variable IDs: 0KCHbdNz8qVurwaT (DATABASE_URL) and 2NwTPI560TCd6fKt (DIRECT_URL). Secret values are intentionally not recorded.

### Preview deployment and live database verification

- Deployment: dpl_HvCp7ePiPqT85CCHnV5BeUf8DV8g
- Preview URL: https://movieshub-msa8bbne3-nexa-cead.vercel.app
- Git branch: rebuild/youtube-style-video-platform
- Commit: 17091271f1dba5683cc17f50df1e368df0426385
- Vercel state: READY
- Build evidence: Prisma Client v5.22.0 generated; Next.js 15.5.28 compiled successfully; type/lint validation step completed; static generation completed 25/25; build output deployed successfully.
- Live test: GET /api/health returned HTTP 200 with {"status":"ok","database":"ok"}. This endpoint executes Prisma SELECT 1, proving the deployed Preview runtime can reach the new Neon Preview branch using the branch-specific credentials.
- No upload bytes, storage capability, playback, publication, user fixture, media provider, worker or payment configuration was enabled.

**Phase 3.4.6 exit: PASS — branch-scoped Preview DB credentials, least-privilege access and live deployed Prisma connectivity verified. Production remains untouched.**


## 12. Phase 3.4.7 — Preview Prisma runtime CRUD and branch-isolation verification: PASS

**Review date:** 2026-12-01 (Asia/Kolkata)

**Target and source**
- Git repository: Prakash7920/movieshub
- Branch: rebuild/youtube-style-video-platform
- Exact source commit used for the Prisma harness: 523dad226c77d2cb4aad73fc5d9ae392d22dd0c8
- Neon project: curly-bread-04068700 (nexafilm-creator-platform)
- Isolated Preview branch: phase-3-4-6-preview-connection / br-curly-flower-binbod1t
- Parent canonical branch: main / br-frosty-band-bi0p30lr
- Database: nexafilm
- Runtime database role: nexafilm_app_preview

**Method**
- Started a disposable Vercel Sandbox in Singapore, cloned the exact GitHub commit, installed dependencies without running package install scripts, generated Prisma Client v5.22.0, and supplied only the branch-scoped Preview DATABASE_URL to the temporary session.
- Executed a Prisma Client interactive transaction against the isolated Preview branch. This was an operator-side Prisma runtime harness, not a temporary public application endpoint and not a Production request.
- Used only clearly labelled synthetic records with the stable fixture marker phase347-crud-20261201@nexafilm.invalid.

**CRUD and relation evidence**
- CREATE: inserted one synthetic User, its Profile, one owned Channel and one PRIVATE/DRAFT Video.
- READ: loaded the User with its related Profile, Channel and Video and verified the relationships.
- UPDATE: updated the User name, Profile display name, Channel name and Video title; re-read and verified every new value.
- DELETE: deleted the synthetic User. Database cascade behaviour removed its Profile, Channel and Video.
- Every assertion passed within the Prisma transaction. The transaction committed only after the full lifecycle had completed and the cascade-cleanup assertions returned zero rows.

**Post-test cleanup and branch isolation**
- Preview branch read-back: 0 matching User rows, 0 matching Profile rows, 0 matching Channel rows and 0 matching Video rows.
- Canonical main read-back: the same four fixture counts are all zero.
- The Preview branch remains a non-default child of canonical main; no branch reset, migration, rebase or merge was performed.
- Canonical main migration-history read-back is unchanged: the two approved migrations retain their original SHA-256 checksums, finished timestamps and no rollback markers.
- Preview branch migration-history read-back contains the same two finished migration records and checksums.
- The restricted Preview role remains unable to read, insert, update or delete public._prisma_migrations; it also has no schema CREATE or table TRUNCATE permissions. It retains CRUD only on the 25 application tables.
- The deployed branch-HEAD Preview endpoint returned HTTP 200 from /api/health with {"status":"ok","database":"ok"} after the role hardening.

**Deployment evidence**
- Vercel deployment: dpl_6HGzs3aNiMHPMmcsUugQ59MXn8MP
- Preview URL: https://movieshub-5lu7ltue8-nexa-cead.vercel.app
- Commit: 523dad226c77d2cb4aad73fc5d9ae392d22dd0c8
- State: READY
- Prisma Client generation, Next.js build, type/lint validation step and static page generation all completed successfully.
- The disposable sandbox was stopped after the test; no persistent sandbox, public test route or fixture remained.

**Scope exclusions**
- No canonical main or Production data was written.
- No migration was applied; no schema was changed.
- No generic or Production environment variable was modified.
- No upload bytes, object storage, signed capability, playback, publication, payments, provider resources or worker was enabled.
- Legacy OTT/E2E/restore projects and databases remain untouched.
- During temporary dependency installation, npm reported 3 dependency audit advisories (1 moderate and 2 high). No automatic dependency upgrade or unrelated remediation was performed in this checkpoint.

**Phase 3.4.7 exit: PASS — Prisma CREATE/READ/UPDATE/DELETE and cascading cleanup verified on the isolated Preview branch; matching fixture counts are zero on Preview and canonical main remains unchanged.**

## 13. Phase 3.4.8 — Preview migration-owner and schema-drift rehearsal: PASS (database-side, read-only)

**Review date:** 2026-12-01 (Asia/Kolkata)

**Target and source**
- Git repository: Prakash7920/movieshub
- Rebuild branch: rebuild/youtube-style-video-platform
- Branch HEAD reviewed: 3836331656b9d634fb287824bd44bdfbe7155a18
- Neon project: curly-bread-04068700 (nexafilm-creator-platform)
- Preview branch: phase-3-4-6-preview-connection / br-curly-flower-binbod1t
- Parent/default branch: main / br-frosty-band-bi0p30lr
- Database: nexafilm
- Both branches were READY; Preview remained a non-default child of main. Preview branch metadata reported written_data_bytes = 0 at inspection.

**Migration history and source integrity**
- Read-only inspection of public._prisma_migrations returned exactly two records on both Preview and main.
- Both migrations are finished, have no rolled_back_at timestamp, and have identical names/checksums across branches:
  - 20261129010000_video_platform_init — 462dbe76745af4c44ab9bb4f1ae87046779c0cef06c238690dac504b9f7eb826
  - 20261129120000_upload_intent_persistence — 690628eef32d1cf2b92c8437aa307d5de03cb88fd10932019410d96b4db53b9d
- SHA-256 was recomputed from the two migration.sql files fetched from the exact rebuild branch. Both calculated hashes exactly matched the database records and the expected source checksums.

**Schema drift comparison**
- Neon branch-to-parent schema comparison was run for the Preview database against its parent main branch.
- Both branches expose 26 public base tables and zero views. The catalog tree contains the same table and index names on both branches.
- The comparison diff contains only the intended ACL/default-privilege entries for nexafilm_app_preview: public schema USAGE, CRUD grants on the 25 application tables, and owner-scoped default grants for application tables/sequences.
- No table, column, index, constraint, enum or other structural DDL difference was reported between Preview and main. The Preview-only grants are permission differences, not schema drift.

**Migration-owner and runtime-role boundary**
- nexafilm_app_preview: SUPERUSER, CREATEROLE, CREATEDB, REPLICATION and BYPASSRLS are all false. It has public schema USAGE but no schema CREATE. It has no SELECT, INSERT, UPDATE or DELETE privilege on public._prisma_migrations.
- nexafilm_owner owns all 26 public tables, has public schema USAGE/CREATE, and can read and modify migration metadata. This confirms the database-side owner boundary needed for controlled migrations.
- Security note: nexafilm_owner also has CREATEROLE, CREATEDB, REPLICATION and BYPASSRLS attributes (SUPERUSER is false). This is broader than a typical narrowly scoped migration principal. Keep it strictly out of application runtime configuration and use it only for separately approved, controlled operator work. No role attributes were changed in this checkpoint.

**Executor limitation**
- A temporary Vercel Sandbox request for the CLI rehearsal was rejected by the Vercel API with HTTP 403 (not authorized). The local execution environment had no Vercel, Prisma or PostgreSQL CLI and no outbound DNS/network access. Therefore, Prisma CLI commands such as prisma migrate status and prisma migrate diff were NOT run, and this record does not claim a CLI pass.
- The database-side equivalent checks were completed using read-only Neon catalog/schema comparisons and exact source-file checksum verification. No owner connection string was added to a Vercel project environment; no sandbox session was created.

**Scope exclusions**
- All SQL statements in this checkpoint were SELECT/catalog inspections. No migration was applied, no schema/data/role change was made, and no branch reset or merge was performed.
- Canonical main was queried read-only. No Production deployment setting or environment variable was changed.
- No uploads, object storage, playback, publication, payments, media provider or worker capability was enabled.
- Latest documentation HEAD deployment: dpl_GP5WKHhR7a1uDd7Q3p13K8uhcoSA — READY at https://movieshub-k1hlueepq-nexa-cead.vercel.app.

**Phase 3.4.8 exit: PASS (read-only database-side migration-owner boundary and Preview-to-main schema-drift verification). Limitation retained: Prisma CLI status/diff was not executable in the available authorized runner. The elevated owner-role attributes are carried forward as a security-hardening item; no migration execution is authorized by this checkpoint.**

## Preview migration-role hardening — BLOCKED (no database change)

**Review date:** 2026-12-01 (Asia/Kolkata)

**Target**
- Neon project: curly-bread-04068700
- Preview branch only: phase-3-4-6-preview-connection / br-curly-flower-binbod1t
- Database: nexafilm
- The canonical main branch was inspected read-only; no mutation was attempted there.

**Finding**
- The Preview database owner `nexafilm_owner` is a member of `neon_superuser`; the membership is granted by `cloud_admin`, has INHERIT and SET enabled, and does not grant ADMIN OPTION to `nexafilm_owner`.
- The same role also has ADMIN OPTION over `nexafilm_app_preview`.
- `nexafilm_app_preview` itself remains least-privileged: no CREATEROLE, CREATEDB, REPLICATION or BYPASSRLS; no CREATE on schema public; no privileges on `public._prisma_migrations`.
- Neon documents that Console/API-created roles receive `neon_superuser` membership, while roles created using SQL do not automatically receive it. See [Neon role management](https://neon.com/docs/manage/roles) and [Neon database object ownership transfer](https://neon.com/docs/manage/databases#transfer-database-table-ownership-between-roles).

**Attempt and result**
- A single transaction was attempted on the Preview branch to revoke the unnecessary app-role membership, revoke `neon_superuser`, and remove the owner role's CREATEROLE/CREATEDB/REPLICATION/BYPASSRLS attributes.
- Neon rejected the `REVOKE neon_superuser FROM nexafilm_owner` statement: permission denied; only roles with ADMIN OPTION on `neon_superuser` may revoke that membership.
- The transaction failed atomically and rolled back. A subsequent read-back confirmed that no membership or role-attribute change was applied.
- Preview migration history still contains the same two finished migrations and checksums. Canonical main retains the same role memberships and migration history as before.

**Disposition**
- Hardening is BLOCKED; it is not marked PASS. Changing only the direct role attributes would be cosmetic because the inherited `neon_superuser` membership still provides an administrative path through SET ROLE.
- The safe route is a separately provisioned SQL-created migration login plus a NOLOGIN ownership group, following Neon’s documented group-role ownership-transfer method. That requires transferring the relevant table/type ownership and default privileges, then wiring only the Preview migration connection. It was not attempted in this task.
- No Production setting, environment variable, role, migration, schema, or data was changed. No application role privileges were changed.

## Preview migration-principal separation — database PASS; Preview deployment wiring BLOCKED

**Review date:** 2026-12-01 (Asia/Kolkata)

**Scope**
- Neon project: curly-bread-04068700
- Isolated Preview branch only: phase-3-4-6-preview-connection / br-curly-flower-binbod1t
- Database: nexafilm
- Canonical main remains read-only and was not changed.

**Least-privilege migration principal**
- Created SQL role `nexafilm_migration_owner` as `NOLOGIN`, with SUPERUSER, CREATEROLE, CREATEDB, REPLICATION and BYPASSRLS all false.
- Created separate Preview login `nexafilm_migrator`. All five administrative flags are false; it is not a member of `neon_superuser`.
- The migration login has only a non-admin membership in `nexafilm_migration_owner` with INHERIT false and SET true. Migration execution must explicitly enter the ownership role using PostgreSQL startup option `options=-c role=nexafilm_migration_owner`.
- Removed all direct table and sequence privileges from the migration login, including access to application tables and `_prisma_migrations`; it also has no direct CREATE on schema public.
- The login was created on the isolated Preview branch with Neon’s database-scoped read-write method so it could receive a password without joining `neon_superuser`. Direct table grants were subsequently revoked. The credential was not written into repository files or exposed in this record.

**Ownership transfer and effective migration check**
- Used Neon’s documented shared-group ownership-transfer method and `REASSIGN OWNED BY nexafilm_owner TO nexafilm_migration_owner`.
- The non-login group is now the Preview database owner and owns all 26 public tables and all 18 public enum types. The former owner owns zero public tables/enums.
- The group has schema USAGE/CREATE and owns `_prisma_migrations`, so it has migration metadata read/write capability.
- Default privileges for objects created by the group grant `nexafilm_app_preview` SELECT/INSERT/UPDATE/DELETE on tables and SELECT/USAGE on sequences.
- Authenticated as `nexafilm_migrator`, explicitly executed `SET ROLE nexafilm_migration_owner`, and successfully created then dropped a disposable probe table. Read-back confirmed the probe was absent. This is a controlled DDL permission probe, not an application migration.
- The migration login itself, without SET ROLE, has no direct SELECT/INSERT/UPDATE/DELETE on `User` or `_prisma_migrations`, no schema CREATE, and no admin attributes.

**Application runtime and canonical-main isolation**
- `nexafilm_app_preview` still has SELECT/INSERT/UPDATE/DELETE on all 25 application tables.
- It has public schema USAGE but no CREATE and no SELECT/INSERT/UPDATE/DELETE on `_prisma_migrations`.
- A direct `SELECT 1` using `nexafilm_app_preview` succeeded after the ownership transfer.
- Canonical main still has database owner `nexafilm_owner`, all 26 tables owned by that role, and the same two finished migration records/checksums. Preview and main retain identical migration history; no migration was applied.
- The original `nexafilm_owner` remains a Neon-managed administrative principal with its existing `neon_superuser` membership granted by `cloud_admin`; this membership cannot be revoked by the available role. It is no longer the Preview database/object owner and is not the application runtime login. No privilege change was attempted on main.

**Preview environment wiring blocker**
- The new migration login connection URI was prepared internally with the required startup option `options=-c%20role%3Dnexafilm_migration_owner`.
- Updating the existing branch-scoped Vercel Preview `DIRECT_URL` environment variable was rejected by Vercel with HTTP 403 (not authorized). The environment variable was not changed; no connection URI/password was exposed in Git or documentation.
- Therefore Preview deployment migration wiring is **BLOCKED**, and Prisma CLI migration status/deploy was not run. Do not run `prisma migrate deploy` until the Preview-only `DIRECT_URL` is updated to the new migration login connection and verified. `DATABASE_URL` must remain the existing least-privilege `nexafilm_app_preview` connection.
- No local/Production/Development environment variable was changed, no Production setting was touched, and no sandbox/CLI fallback was available because the Vercel sandbox API is also unauthorized.

**Disposition**
- Database-side migration-principal separation: **PASS**.
- Preview application runtime privilege boundary: **PASS**.
- Vercel Preview `DIRECT_URL` wiring: **BLOCKED by Vercel authorization (HTTP 403)**.
- No schema migration, user data change, upload, object storage, playback, publication, payment or provider capability was enabled.



## Latest update — Preview runtime health and migration URL status (2026-12-01)

- User confirmed that the branch-scoped Vercel `DIRECT_URL` entry was saved with target Environment `Preview` and Git branch `rebuild/youtube-style-video-platform`. The Vercel UI screenshot showed the correct variable/target; the value itself remains write-only and was not exposed.
- User redeployed and supplied the Preview `/api/health` response `{"status":"ok","database":"ok"}`. This verifies the app's live runtime database connection via `DATABASE_URL`; it does not prove Prisma CLI is using the migration login in `DIRECT_URL`.
- Current application runtime role remains `nexafilm_app_preview`, restricted to application-table CRUD. Neon independently verifies that `nexafilm_migrator` can explicitly `SET ROLE nexafilm_migration_owner`, and that the owner role has schema-create and migration-history rights.
- Vercel environment metadata/deployment API reads continued to return HTTP 403, so no independent secret-value readback or Vercel-side CLI execution was available. Prisma CLI `migrate status` through the configured Preview `DIRECT_URL` has not been run. Keep migration execution blocked until that read-only check succeeds.
- No Prisma migration, data write, role/privilege change, Production environment change, or canonical-main mutation was performed during this latest verification. Existing migration history remains the same two finished migrations with no rollback.

## Latest implementation verification — metadata-only Draft Video API (2026-12-01)

**Repository:** `Prakash7920/movieshub`  
**Branch:** `rebuild/youtube-style-video-platform`  
**Commit:** `1381236ddfc71e325af8380ed2ee4c05fcb68343`  
**GitHub Actions:** [Run #46687151517 — SUCCESS](https://github.com/Prakash7920/movieshub/actions/runs/46687151517)  
**Vercel status:** SUCCESS ([deployment](https://vercel.com/nexa-cead/movieshub/AtsSE4TZEcVggeChCg12LjH8RCvS))

- Added `POST /api/studio/videos` for metadata-only creator draft creation. Session identity selects the owner; the service rechecks verified/non-banned account status and resolves the creator's ACTIVE channel inside a database transaction.
- The transaction creates only `PRIVATE` + `DRAFT` Video rows with `publishedAt = null`, and writes `VIDEO_DRAFT_CREATED` audit evidence atomically.
- Strict Zod validation supports title, description, format, language, category and tags; client attempts to supply owner/channel IDs, state, visibility or publication time are rejected.
- The handler requires same-origin JSON, enforces a 16 KiB request bound and user/network rate limits, and returns a private/no-store safe projection without owner/channel IDs or storage/provider references.
- Verification on the exact commit: Prisma validation/generation PASS; fresh migration and `prisma migrate status` PASS against disposable CI PostgreSQL only; **70 tests passed, 0 failed** including PostgreSQL authorization/state/audit checks; TypeScript PASS; Next.js production build PASS; Vercel commit status SUCCESS.
- CI-only synthetic fixtures were cleaned up. No draft row was created in Neon Preview or main. No schema change/migration, upload byte transfer, signed capability, storage provider, worker, playback, publication, payment, or Production change was enabled.

**Disposition:** Metadata-only Draft Video API implementation and automated verification: **PASS**. The Preview migration-owner `DIRECT_URL` CLI status limitation above remains separate and unresolved.
