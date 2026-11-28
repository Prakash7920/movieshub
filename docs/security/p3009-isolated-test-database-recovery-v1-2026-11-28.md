# P3009 Recovery Report — Isolated Neon Test Database

- Date: 2026-11-28
- Recovery workflow: PASS — run 46171485758
- Repository: Prakash7920/movieshub
- Branch: phase-5/consolidated-security-ops
- PR: #15 — OPEN / UNMERGED

## Target boundary

The workflow secret resolved to Neon project nexafilm-e2e-isolated (project ID autumn-surf-26965712), branch test (branch ID br-delicate-breeze-b3s9x6pu), database movieshub_test. This is separate from the movieshub project and its Production and Preview branches.

## Before-recovery inspection

Read-only inspection showed 20 migration-ledger rows: 19 completed historical migrations and one failed row for 20261128130000_media_technical_review. The failed row had checksum c1c810a2303cdb2a2eb042c94e251bd49535bec469ab659772965de5bb67fe26 and applied_steps_count 0. No C3-I5 table, enum, guard functions, triggers or indexes existed, so no partial DDL was present.

All 19 historical migration names and checksums matched the baseline read from the target database. No historical checksum needed repair.

## Backup

Before the recovery operation, created branch backup-before-p3009-recovery-2026-11-28 (br-cool-pond-b3pxhwj7) from the exact target branch. The snapshot reached READY state. It was created without a compute endpoint and was retained after recovery.

## Recovery procedure

The guarded GitHub Actions workflow verified both database URLs resolved to the exact approved endpoint and movieshub_test database. It then re-checked all 19 historical checksums, the single failed migration row, its zero applied-step count and absence of all objects from the incomplete migration.

The workflow used the Prisma CLI to mark only the known failed C3-I5 attempt as rolled back. It then used Prisma migrate deploy to apply the corrected repository migration. No direct SQL was used to modify the migration ledger. No database reset, schema drop or manual DDL repair was performed.

The failed first attempt remains in the ledger as a rolled-back historical row. The corrected attempt has its own successful row.

## Final verification

- Migration rows: 21
- Successfully applied migrations: 20
- Rolled-back historical attempts: 1
- Unresolved migration rows: 0
- Historical migration checksums changed: 0
- Corrected C3-I5 migration checksum: 8ce98734dba6f48850914224ade813c1b25e08f3890cb667a6d876e5115d8e65
- Prisma migrate status: database schema up to date
- Technical-review table: present; 0 rows
- Technical-review enum: present
- Technical-review guard functions: 3
- Technical-review triggers: 3
- Technical-review indexes: 4

Recovery workflow [46171485758](https://github.com/Prakash7920/movieshub/actions/runs/46171485758) completed successfully. A separate fresh PostgreSQL validation and PR build also passed after the recovery tooling was added: runs 46171490508 and 46171490503.

## Explicit scope exclusions

No movieshub Production or Preview database was changed. No PR was merged. No provider, secret, upload capability, billing, payment, actual media transfer, real rights approval, publication or playback was enabled. No real record was inserted into MediaTechnicalReview.
