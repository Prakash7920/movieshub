# NexaFilm — Phase 3.4 Database Readiness

**Review date:** 2026-11-29 (Asia/Kolkata)  
**Checkpoint:** Phase 3.4 infrastructure readiness  
**Result:** **DATABASE PROVISIONED — fresh creator-platform target verified; schema migration/use still requires separate approval**  
**Scope:** Fresh isolated Neon project created after explicit user approval; read-only validation of project, branch, database and table catalog. No schema migration, app secret update or Production change.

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
| Initial database schema | Empty — zero user tables |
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
- Queried the new database table catalog: **zero user tables**, confirming no legacy OTT schema was copied into it.
- Reclassified the former E2E/restore targets as retired/inactive for current NexaFilm creator-platform work.

## 4. What deliberately did not change

- No Prisma schema or migration was applied.
- No database connection string or password was retrieved for application configuration.
- No Vercel `DATABASE_URL` / `DIRECT_URL` variable was edited, deleted or added. In particular, Production variables remain untouched.
- No local `.env` value or repository secret was edited.
- No storage provider, bucket, webhook, worker, upload route or media-processing service was configured.
- No Production database, app deployment target, DNS, PR merge state or old OTT/E2E/restore database was changed.

The current Vercel Preview app is deliberately not connected to this empty database yet. Adding it before the creator-platform schema has been migrated and verified would risk breaking routes that expect database tables.

## 5. Required next gate — approve the initial schema migration

The new database is provisioned, but its schema is empty. Before Phase 3.4 API implementation can use it:

1. Prepare/review the fresh creator-platform Prisma baseline migration from the existing rebuild branch.
2. Verify that the target project ID, `main` branch ID and `nexafilm` database name match the values above.
3. Obtain explicit approval for the exact baseline migration against this exact database/branch.
4. Apply only that approved migration to `nexafilm-creator-platform / main / nexafilm` and verify the resulting schema.
5. Only after schema verification should the least-privilege application and direct migration connection values be added to the **rebuild-branch Preview environment**. Production and unrelated legacy branch variables must remain untouched.

Once this gate is passed, Phase 3.4 can implement metadata-only UploadIntent creation, idempotency, owner authorization, quota reservation, audit and transactional outbox. Browser byte transfer remains disabled until Phase 3.3's separate storage-edge byte-cap proof/gateway gate passes.

## 6. Approval and cost notes

- User approved creation of one fresh, isolated NexaFilm creator-platform project on 2026-11-29.
- The successful project create call returned zero recorded storage, transfer and compute usage at creation.
- This is not a claim that the project is free forever or that future compute/storage use cannot incur charges. Plan usage limits and current billing must be monitored.
- No paid plan upgrade, Neon plan change or additional provider purchase was made.

## 7. Acceptance record

- [x] Fresh project created after explicit approval.
- [x] Project, region, PostgreSQL version, default branch, database and owner role recorded.
- [x] Read-write endpoint identity and autoscaling range verified.
- [x] New database catalog verified empty; no old OTT schema copied.
- [x] Old E2E/restore databases retired from active setup documentation but retained untouched.
- [x] No connection strings or passwords retrieved.
- [x] No Vercel/local environment variables changed; Production untouched.
- [x] No schema migration, API implementation, upload or provider integration performed.
- [ ] Explicit approval for the exact fresh Prisma baseline migration.
- [ ] Apply migration and verify expected creator-platform tables.
- [ ] Add new connection details to rebuild-branch Preview only after schema verification.

**Database provision: PASS.**  
**Schema migration / Phase 3.4 implementation: BLOCKED pending separate approval.**
