# Exact Asset-Version Human Content Moderation and Classification — C3-I6

- **Checkpoint:** Phase 5.60 — C3-I6
- **Date:** 2026-11-28
- **Repository:** `Prakash7920/movieshub`
- **Branch:** `phase-5/consolidated-security-ops`
- **PR:** [#15 — OPEN / UNMERGED](https://github.com/Prakash7920/movieshub/pull/15)
- **Application-validation head before the documentation-only evidence commit:** `f0a03bf3ad06126229d068b23761622913ca0dbf`
- **Decision:** **IMPLEMENTATION + CLEAN-DATABASE CI PASS; isolated Neon operational recovery BLOCKED pending explicit authorization.**

## 1. Purpose and boundary

C3-I6 adds a separate human content-moderation and internal classification gate for one exact immutable `MediaAssetVersion`. It is independent of (and does not replace) creator rights clearance or the C3-I5 technical inspection gate.

An approved content decision moves only that asset version to `CONTENT_APPROVED`. It does not create a Movie, publish the title, enable catalogue visibility, provision a provider, create an upload URL, grant playback, or activate a playback feature flag.

## 2. Implemented workflow

- One-to-one `MediaContentReview` relation to the exact immutable asset version.
- Restricted inspection-evidence vault reference plus SHA-256; exact source checksum and server-derived revision metadata snapshot plus canonical metadata SHA-256.
- Internal proposed rating (`U`, `UA_7_PLUS`, `UA_13_PLUS`, `UA_16_PLUS`, `A`) and controlled descriptors such as violence, gore, horror, sexual content, nudity, strong language, substance use, self-harm, dangerous behaviour, discrimination, fear and thematic elements.
- Admin-only `GET/POST/PATCH /api/admin/media-content-reviews`; private no-store responses, same-origin/bounded JSON validation and request rate limits.
- Entry requires a private, validated asset version in `READY_FOR_REVIEW`, a matching completed upload intent, approved technical inspection, approved parent revision, and a current rights decision matching expiry, territory, language and media role.
- The independent reviewer must be an active ADMIN/SUPERADMIN different from the evidence submitter.
- Six explicit approval attestations: actual full-work inspection, prohibited-content screening, context/safety, classification/descriptors, exact metadata accuracy and accessibility metadata.
- Needs-changes and rejection require a reason. Review evidence and classification are immutable after submission; terminal decisions cannot be rewritten.
- Initial creator-pilot policy blocks approval of `A` proposals. Proposed U/U-A ratings remain internal workflow data and are not legal classifications or public labels.
- Database constraints/triggers enforce insertion eligibility, exact-version and rights matching, reviewer separation, required attestations, A-rating denial, terminal immutability and exact content-decision/state coupling. Direct status bypass is blocked.
- Audit events identify the asset version and decision while excluding restricted evidence reference paths.

## 3. Reviewer context correction

A code review found that the moderator's attestation required exact metadata accuracy, but the screen did not display all the context necessary to support that claim. The API candidate/review selections and Admin panel were updated to show the exact revision synopsis and release year alongside the other revision facts. The integration test now asserts these fields are returned to the reviewer.

Commit: [c7a3e5e8](https://github.com/Prakash7920/movieshub/commit/c7a3e5e8ade37c54b9bf17f12481944cc337d757).

## 4. Migration integrity correction

The isolated Neon ledger had already recorded `20261128150000_media_content_review` as successfully applied with checksum `a307cc6425947a1c86e92e5047e07e1e5b22771790498459a5d7dcb335eeb0c4`. A later repository edit had changed two array expressions in that already-applied SQL file.

- Restored `20261128150000_media_content_review/migration.sql` byte-for-byte from its original applied source commit.
- Moved the two explicit PostgreSQL `text[]` casts into new forward-only migration `20261128180000_media_content_rights_array_casts`, using `CREATE OR REPLACE FUNCTION` for the rights guards.
- Kept migrations `20261128145000_media_content_approval_state`, `20261128160000_media_content_state_guard` and `20261128170000_media_content_decision_idempotency` as separate ordered migrations.
- The fresh migration CI then applied all 25 repository migrations successfully and reported the database up to date.

Commit: [6fd0cce0](https://github.com/Prakash7920/movieshub/commit/6fd0cce0e289430628a731c1cc86911466ccbe6a).

## 5. Automated validation evidence

### Fresh migration validation — PASS

[GitHub Actions run 46176283595](https://github.com/Prakash7920/movieshub/actions/runs/46176283595)

- Empty PostgreSQL 16 database verified before migration.
- All 25 repository migrations applied successfully.
- Media control-plane: 2/2.
- Creator rights-review: 2/2.
- C3-I5 technical inspection: 1/1.
- C3-I6 human content moderation: 1/1.
- Exact migration ledger: 25 successfully applied, zero unresolved rows.
- `prisma migrate status`: database schema up to date.

The C3-I6 test uses synthetic fixtures on an isolated local PostgreSQL database; it verified unauthenticated/non-admin denial, invalid URL evidence rejection, PENDING evidence intake, exact source checksum binding, restricted reference exclusion from audit metadata, independent reviewer enforcement, incomplete attestation rejection, successful exact-version approval, terminal evidence immutability, direct state-bypass rejection and A-rated approval denial at both API and database layers.

### Full build and browser validation — PASS

[GitHub Actions run 46176288271](https://github.com/Prakash7920/movieshub/actions/runs/46176288271)

- Database integration tests — PASS.
- Unit tests — PASS.
- TypeScript check — PASS.
- Next.js production build — PASS.
- Playwright Chromium installation — PASS.
- Browser end-to-end tests — PASS.

The successful application/test/migration validation is on commit `6fd0cce0`; the later `f0a03bf` commit only changes recovery workflow/script safeguards and does not alter application code, tests or migration SQL.

## 6. Isolated Neon P3009 state — RECOVERED / VERIFIED

The exact isolated Neon recovery completed successfully through the owner-dispatched manual workflow. No direct SQL migration-ledger repair or schema reset was used.

- Target: project `nexafilm-e2e-isolated` (`autumn-surf-26965712`), branch `test` (`br-delicate-breeze-b3s9x6pu`), database `movieshub_test`.
- Pre-recovery backup: `backup-before-c3-i6-p3009-recovery-2026-11-28` (`br-hidden-hat-b3vy42y6`), verified READY and parented to the exact isolated test branch.
- Successful manual recovery: [GitHub Actions run 46178993028](https://github.com/Prakash7920/movieshub/actions/runs/46178993028).
- The guarded verifier confirmed the exact endpoint/database, backup branch, historical checksums, the single known zero-step 16000 failure and no partial DDL. Prisma CLI `migrate resolve --rolled-back` marked only that exact failed attempt as rolled back.
- `npx prisma migrate deploy` applied corrected migrations 16000, 17000 and 18000. `npx prisma migrate status` reported the database schema up to date.
- Workflow final verifier: 24/24 current repository migrations applied; two known zero-step failed attempts retained as rolled back; zero unresolved rows; rights, technical and content state guards present; no review data.
- Independent read-only Neon ledger verification: 27 total rows, 25 applied, 2 rolled back, 0 unresolved. Corrected 16000 checksum: `899248f37fb4bca52c1746a18f15f6f748caad13079324d5f66e16cf4f710a13`; 17000 checksum: `f1bd9bc6fb2d63b01e992b98b7cd8b49aef27ade0439b03dc3e65b320855d7e3`; 18000 checksum: `30b306d2787f5635b1f2c0d3e8c9f637b55a503d0deb7f9c641a7fc6610616d5`.
- Independent read-only verification confirmed selected guard functions/triggers present and zero rows in `MediaTechnicalReview`, `MediaContentReview` and `CreatorRightsReview`.
- A second manual dispatch [run 46179024642](https://github.com/Prakash7920/movieshub/actions/runs/46179024642) failed closed because the idempotency migration was already present. Its recovery step stopped before any further resolve/deploy operation; the successful database state remained intact.
- No Production or Preview database was touched. No provider, credential, payment, upload, media asset, publication or playback was enabled.


