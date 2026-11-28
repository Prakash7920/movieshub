# NexaFilm Repository Cleanup Audit and UX Refresh Plan

- **Review date:** 2026-11-29 (Asia/Kolkata)
- **Repository:** `Prakash7920/movieshub`
- **Audit branch:** `phase-5/consolidated-security-ops`
- **Scope:** Repository/workflow/docs hygiene and the next consumer-facing UX/UI upgrade.
- **Safety boundary:** This audit does not authorize Production/Preview database changes, media/provider activation, payments, publication or playback.

## Baseline inventory

At the audit commit, the active branch contained 248 tracked files:
- 32 documentation files, including an 88 KB canonical roadmap.
- 12 GitHub Actions workflow files.
- 25 append-only Prisma migration SQL files.
- 9 operational/test scripts.
- 21 test files under `tests/` and 13 Playwright E2E files under `e2e/`.

These counts identify review scope, not automatic deletion targets. Migration history, test coverage, rights evidence, backup material and security controls are protected from cleanup deletion.

## C3-I6 recovery state — verified PASS

- Manual recovery workflow [run 46178993028](https://github.com/Prakash7920/movieshub/actions/runs/46178993028) completed all guarded recovery, deploy, status and independent verifier steps.
- Independent Neon read-only ledger check: 27 rows, 25 applied, 2 rolled back, 0 unresolved.
- Corrected 16000/17000/18000 migrations are applied; Prisma reported the database up to date.
- Required selected guard functions/triggers are present; technical-review, content-review and creator-rights-review tables remain empty.
- Duplicate manual attempt [run 46179024642](https://github.com/Prakash7920/movieshub/actions/runs/46179024642) stopped fail-closed because the idempotency migration was already present.
- Preview/Production databases, providers, payments, media assets, publication and playback were not changed.

## Cleanup completed in this increment

1. Corrected the canonical roadmap and C3-I6 implementation/operational report to record recovery PASS, with independent ledger evidence.
2. Clarified the roles of the two C3-I6 documents: concise workflow specification versus implementation/CI/recovery evidence report; added a cross-reference rather than deleting either record.
3. Archived the superseded C3-I5 P3009 recovery workflow outside `.github/workflows`. Its original script and historic run evidence are retained.
4. Changed the legacy P3009 read-only preflight to manual-only; it no longer runs automatically on every Prisma/package change.
5. Changed the Razorpay isolated-test migration workflow to manual dispatch with a required false-by-default confirmation and an exact isolated host/database check before `prisma migrate deploy`.
6. Removed one duplicate test-path entry from the fresh Prisma migration-validation workflow.

## Deferred cleanup candidates — audit before any removal

- **Legacy GitHub Pages deployment:** `.github/workflows/nextjs.yml` targets branch `github-pages-static`, which still exists. Confirm whether the old Pages deployment or URL is used before retiring the workflow or branch.
- **Branch inventory:** multiple historical branches remain. Map each branch to open/merged PRs, current deployment references and unique commits before deleting any branch. Preserve active PR #15 and required integration branches.
- **Stale production audit:** `PRODUCTION_AUDIT.md` is dated 2026-11-16 and describes PR #15 as a draft; refresh or explicitly label it as a historical point-in-time audit.
- **Dependency reproducibility:** no `package-lock.json` exists, and workflows use `npm install --no-package-lock`. A recovery run also reported three npm audit findings and deprecation warnings. Review a fresh dependency audit and create a tested lockfile in a separate bounded task; do not use `npm audit fix --force`.
- **Roadmap size:** `docs/ROADMAP.md` is a large evidence-rich canonical file. Reduce navigation/reading friction only by extracting historical evidence into linked dated records; preserve every acceptance result and keep one canonical current status.
- **Legacy static/export branches and old feature branches:** do not remove based on names alone; establish open-PR, deployment and unique-commit dependencies first.

## Protected items

- All 25 Prisma migration files and their checksums.
- Neon migration ledger and schema objects.
- Auth, rights, technical-review, content-review, audit-log, payment and media-access security controls.
- Synthetic asset provenance, rights evidence records, CI run references, backup/restore evidence and test fixtures.
- Open PR #15 and its active branch until its remaining review/merge/reconciliation is handled deliberately.

## UX/UI refresh direction for the next implementation

The current Home page is primarily a logo-and-copy hero panel. The global theme is dark with red/gold accents, while catalogue and recommendation pages use fairly plain text/card grids. The next consumer-facing UI increment should be a visible product-level upgrade, not merely a colour or border change.

Design target: **premium, cinematic, Indian-language OTT experience** with a consistent visual system and a polished mobile-first layout.

- Refine the existing dark/charcoal + restrained warm accent identity; reduce excessive glow and generic bordered panels. Use strong typography, consistent spacing, deliberate image ratios and clear hierarchy.
- Home: cinematic hero composition, meaningful editorial content, curated poster rails/categories, and clear primary actions. Use only content/assets that are rights-cleared for the user’s territory; label preview/sample content honestly.
- Catalogue: poster-led responsive grid, high-quality filter/search area, distinct active-filter chips, empty/loading/error states and accessible controls.
- Movie detail: richer poster/backdrop composition, readable metadata hierarchy, language/audio/subtitle details, watchlist action and truthful playback/availability messaging.
- Dashboard, Creator Studio and Admin: consistent design tokens and components, but retain task-focused layouts and clear review/status hierarchy.
- Tamil and English layouts must both look intentional; test Tamil glyphs, wrapping, button widths and metadata density.
- Add subtle, purposeful transitions only; respect reduced-motion preferences. Maintain keyboard access, visible focus, semantic landmarks and WCAG AA contrast.
- Validate at narrow mobile (390 px), tablet (768 px) and desktop (1440 px), with screenshot comparisons and Playwright regression tests.

### Proposed implementation sequence after cleanup

1. Design tokens, typography, spacing, surfaces, buttons, inputs, badges and shared page shell.
2. Home page cinematic hero, featured/curated rows and reusable poster card.
3. Catalogue and movie-detail visual refresh using the same components.
4. Dashboard, Creator Studio and Admin consistency pass.
5. Responsive, accessibility, localization and visual-regression acceptance.

This is a design/acceptance brief only. No UX/UI component or customer-facing behavior is changed by this cleanup commit.


## Integration test and CI reliability follow-up

- The full validation for commit `f7a69c0d3bbbdbed2804ea3cd572e64c88b8af9a` exposed one intermittent C3-I5 integration failure: the test transaction hit a PostgreSQL serialization/write conflict while other integration test files were running.
- Node.js 20.20.2 CLI documents that the test runner executes up to `os.availableParallelism() - 1` files concurrently by default; `--test-concurrency` is supported from Node 20.10.0. The shared-database integration suite is now configured with `--test-concurrency=1`.
- The package engine floor is now Node.js `>=20.10.0`, and README setup instructions match.
- Fresh migration validation now runs on PRs (and manual dispatch) rather than on both branch push and PR synchronization. This removes duplicate runs for every commit in the existing PR while preserving a manual option.
- Acceptance for this reliability correction: fresh migration validation and the full integration/unit/typecheck/build/browser validation must pass on the exact commit.


## Branch and pull-request inventory (2026-11-29)

- **Keep active:** PR #15 (`phase-5/consolidated-security-ops`), PR #16 (`rebrand/nexafilm-branding-only`), PR #7 (`fix/restore-validation-safe-target-20261112`), PR #3 (`brand/nexafilm-rebrand`) and PR #2 (`phase-3-production-validation-security`) are open. Their branches must not be removed during cleanup.
- **Merged PR branch candidates, not yet deleted:** PR #19 (`ops/c3-i6-recovery-workflow-dispatch-visibility`), #18 (`phase-5/razorpay-webhook-review-runbook`), #17 (`branding/nexafilm-only-production`), #14 (`docs/phase-5-7-30-post-merge-reconciliation`), #13 (`docs/backup-cutover-rollback-design-20261113`), #12 (`fix/backup-safety-hardening-20261113`), #11 (`docs/backup-cutover-rollback-design-20261113`), #10 (`test/dual-format-restore-rehearsal-20261113`), #9 (`test/age-recovery-key-lifecycle-20261113`), #8 (`feat/backup-age-encryption-test-20261113`), #5 (`fix/admin-effect-dependencies`), #4 (`security/phase-5-env-validation`) have merged PR history. Some branches were merged into another long-lived branch rather than main; validate reachability before deletion.
- **Hold pending lineage / deployment verification:** `github-pages-static` and `.github/workflows/nextjs.yml` remain paired by an explicit workflow push trigger; do not remove either until the repository Pages deployment and any live URL usage are confirmed. `fix-github-pages-deploy`, `ops/restore-validation-clean-target`, `feature/nexafilm-agent-foundation`, `tamil-movie-support`, `nexafilm/security-readiness-checklist`, `integration/nexafilm-security` and `integration/nexafilm-security-brand` have no currently-open PR head in the fetched PR inventory and require commit/reachability and purpose checks before retirement. Protected integration branches must not be deleted.
- The available GitHub connection exposes no branch-delete action. No branches were deleted. Open PRs, branch-protection state and historical commits remain intact.


## UX/UI implementation checkpoint — Home v1 PASS (2026-11-29)

- Implemented `components/home/home-experience.tsx`, switched `app/page.tsx` to the new experience, added the bilingual Home copy and premium cinematic design tokens/styles in `app/globals.css`.
- The hero and poster shelf consume only the existing territory/licence-filtered `/api/movies` response. No demo-only or unapproved movie artwork/content was introduced.
- Improved shared navigation breakpoints: compact menu remains active on tablets below 1024px; full navigation appears at desktop widths.
- Added Home visual E2E with Tamil copy, eligible catalogue featured story, no-title fallback, mobile/tablet/desktop layouts, keyboard-visible controls, reduced-motion handling and horizontal-overflow checks.
- Exact current head `a5b9f00f41093f226037f129f4c7eb3735d5d2e0`: full application validation [run 46182139933](https://github.com/Prakash7920/movieshub/actions/runs/46182139933) PASS — integration, unit, TypeScript, Next.js build, browser E2E 25/25 and playback E2E 10/10. Vercel status SUCCESS.
- Fresh migration validation [run 46181780798](https://github.com/Prakash7920/movieshub/actions/runs/46181780798) PASS on the immediately preceding app-code commit; the current commit changes only E2E selectors, with no schema/migration change.
- No Preview/Production DB, migration, provider, licensing, payment, media upload, publication or playback setting was changed.
- **Next one task:** Catalogue discovery UX — poster grid, search/filter and state polish.
