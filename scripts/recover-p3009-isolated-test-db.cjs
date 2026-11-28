"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { PrismaClient } = require("@prisma/client");

const MIGRATION = "20261128130000_media_technical_review";
const EXPECTED_FAILED_CHECKSUM = "c1c810a2303cdb2a2eb042c94e251bd49535bec469ab659772965de5bb67fe26";
const EXPECTED_HOST = "ep-royal-dream-b33w6cv6.c-4.ap-southeast-1.aws.neon.tech";
const EXPECTED_DATABASE = "movieshub_test";

const HISTORICAL_CHECKSUMS = new Map([
  ["20261031120000_init", "94748affe87700d6078e2c499a65546f90981be5b1a01fbfe4bbb6d66cf2623d"],
  ["20261103180000_password_reset", "686a172d99ba58ac2a78ff69f758e2aed445e584757d804a998f1ae9a2924e3f"],
  ["20261103200000_security_foundation", "f02627ddfbfba41c88c4b57271933dc097fdc88c8dde6ecb8072160f21ed178d"],
  ["20261103210000_session_revocation", "aa422cbdc42f8e2a2e9e20bfbefc10db96aeaf8357b1e666b27dc2499715d164"],
  ["20261104120000_enforce_required_array_columns", "0b9ca2e12abe565015296a914410c24e9977ed8d21bf73fac549657961eedd24"],
  ["20261108020000_auth_rate_limit", "788ea25c07506ba6c9f5fecfa2ec72ada9e13b42ebfbda101c977079614bdee9"],
  ["20261108040000_admin_audit_log", "93a3c45197711956b20bc826c7251f6c2b48567203ba0812e331c411aa7c43f8"],
  ["20261109010000_admin_audit_log_append_only", "3da7bfc427b2d488f56a8d76543d3651b1bdfb70e5fc664ae18a971e65aad12a"],
  ["20261109170000_revoke_admin_audit_mutation_privileges", "a14e76a1e97ff50f94c82dc0eb6484b432b490ccb9395e37ff103370c114928d"],
  ["20261112090000_revoke_runtime_prisma_migrations_access", "e3641a569fd0cc7f4b96cf3a10ffd795d64b3287c04bffe1cad7e776819b11d4"],
  ["20261114100000_phase5_security_foundation", "d857a3a3faafcd31b474921875830c5fbbe15246e52929acbecaaff6bdb99377"],
  ["20261114120000_admin_audit_log", "2a653d9bc6a1d61d0566de3cfea82b74d690e5363a2d9a09fb1447ac4944be8c"],
  ["20261116100000_razorpay_payment_foundation", "1280e074abd390f53e8eaa575ab947576619595e16c7358f2e211dd06e4961d9"],
  ["20261121100000_add_cloudflare_stream_asset_uid", "46a54021ff2c5ceb1e4483d55597f6a8f03918b93acdaeacb41a155ef00a8e17"],
  ["20261126120000_license_rights_evidence_review", "bb15fa04bb6d587734186da850d9922bf4a3ce284e1844c43a4466acdb5e1e39"],
  ["20261127150000_creator_application_submissions", "5eb56b52dda15c67436a15747e4301abf9c2e726f727e58d4bd53df1cf22a593"],
  ["20261127160000_creator_adult_eligibility_attestation", "8cd9da6e9fef92925daa9e9f0bc985ff0810a492eb76ca4dc42b9c495397d81b"],
  ["20261128013000_media_control_plane", "f22077cd982a26d50042b33c9c340fac9f34d58186726ebb8c2f9405c4af4444"],
  ["20261128120000_creator_rights_review_workflow", "78ecaa150860a99f0b20dd1ebe02539c102d0665b8108dd01c45c29f572ab189"],
]);

function assert(condition, message) {
  if (!condition) throw new Error("RECOVERY HALTED: " + message);
}

function assertTargetUrls() {
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const value = process.env[key];
    assert(typeof value === "string" && value.length > 0, key + " is missing.");
    const parsed = new URL(value);
    const databaseName = parsed.pathname.split("/").filter(Boolean)[0] || "";
    assert(parsed.hostname === EXPECTED_HOST, key + " does not point to the approved isolated test endpoint.");
    assert(databaseName === EXPECTED_DATABASE, key + " does not point to the approved movieshub_test database.");
  }
}

async function getInventory(prisma) {
  const rows = await prisma.$queryRawUnsafe(
    "SELECT " +
    "to_regclass('public.\"MediaTechnicalReview\"') IS NOT NULL AS table_exists, " +
    "EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='MediaTechnicalReviewStatus') AS enum_exists, " +
    "(SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('validate_media_technical_review_insert','guard_media_technical_review_update','guard_media_asset_version_technical_decision')) AS function_count, " +
    "(SELECT count(*)::int FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT tr.tgisinternal AND tr.tgname IN ('MediaTechnicalReview_initial_state_guard','MediaTechnicalReview_immutable_after_submission','MediaAssetVersion_technical_decision_gate')) AS trigger_count, " +
    "(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('MediaTechnicalReview_assetVersionId_key','MediaTechnicalReview_status_createdAt_idx','MediaTechnicalReview_reviewedByUserId_idx','MediaTechnicalReview_submittedByUserId_idx')) AS index_count"
  );
  return rows[0];
}

async function getMigrationState(prisma) {
  const migrationRows = await prisma.$queryRawUnsafe(
    "SELECT migration_name, checksum, started_at, finished_at, rolled_back_at, applied_steps_count " +
    "FROM public.\"_prisma_migrations\" WHERE migration_name = $1 ORDER BY started_at DESC",
    MIGRATION
  );
  const counts = await prisma.$queryRawUnsafe(
    "SELECT count(*)::int AS total_rows, " +
    "count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS finished_rows, " +
    "count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unresolved_rows " +
    "FROM public.\"_prisma_migrations\""
  );
  const historical = await prisma.$queryRawUnsafe(
    "SELECT migration_name, checksum, finished_at, rolled_back_at " +
    "FROM public.\"_prisma_migrations\" WHERE migration_name <> $1 ORDER BY migration_name",
    MIGRATION
  );
  return { row: migrationRows[0], attempts: migrationRows, counts: counts[0], historical };
}

function verifyHistoricalRows(rows) {
  assert(rows.length === HISTORICAL_CHECKSUMS.size, "Expected exactly 19 historical migration rows.");
  for (const row of rows) {
    const expected = HISTORICAL_CHECKSUMS.get(row.migration_name);
    assert(expected, "Unexpected historical migration row: " + row.migration_name);
    assert(row.checksum === expected, "Historical migration checksum changed: " + row.migration_name);
    assert(row.finished_at !== null && row.rolled_back_at === null, "Historical migration is not cleanly applied: " + row.migration_name);
  }
}

function currentMigrationChecksum() {
  const sqlPath = path.join(process.cwd(), "prisma", "migrations", MIGRATION, "migration.sql");
  return crypto.createHash("sha256").update(fs.readFileSync(sqlPath)).digest("hex");
}

async function verifyApplied(prisma, state, inventory) {
  assert(state.attempts.length === 2, "Expected one rolled-back first attempt and one successful C3-I5 attempt.");
  const appliedAttempt = state.attempts.find(row => row.finished_at !== null && row.rolled_back_at === null);
  const rolledBackAttempt = state.attempts.find(row => row.finished_at === null && row.rolled_back_at !== null);
  assert(appliedAttempt, "The corrected technical-review migration attempt is not applied.");
  assert(rolledBackAttempt, "The original failed technical-review attempt is not marked rolled back.");
  assert(rolledBackAttempt.checksum === EXPECTED_FAILED_CHECKSUM && Number(rolledBackAttempt.applied_steps_count) === 0, "The historical rolled-back attempt is not the expected zero-step failed migration.");
  assert(appliedAttempt.checksum === currentMigrationChecksum(), "Applied technical-review migration checksum does not match repository SQL.");
  assert(Number(state.counts.total_rows) === 21, "Expected 21 ledger rows, including the retained rolled-back attempt.");
  assert(Number(state.counts.finished_rows) === 20 && Number(state.counts.unresolved_rows) === 0, "Migration ledger is not fully resolved.");
  verifyHistoricalRows(state.historical);
  assert(inventory.table_exists === true && inventory.enum_exists === true, "Technical-review table/enum are missing.");
  assert(Number(inventory.function_count) === 3, "Expected all three technical-review guard functions.");
  assert(Number(inventory.trigger_count) === 3, "Expected all three technical-review triggers.");
  assert(Number(inventory.index_count) === 4, "Expected all four technical-review indexes.");
  const dataRows = await prisma.$queryRawUnsafe("SELECT count(*)::int AS row_count FROM public.\"MediaTechnicalReview\"");
  assert(Number(dataRows[0].row_count) === 0, "Unexpected data exists in the newly-created technical-review table.");
}

async function main() {
  assertTargetUrls();
  const prisma = new PrismaClient();
  try {
    const state = await getMigrationState(prisma);
    const inventory = await getInventory(prisma);

    if (process.argv.includes("--verify")) {
      await verifyApplied(prisma, state, inventory);
      console.log("ISOLATED TEST DATABASE RECOVERY VERIFY PASS: 20/20 migrations applied; 19 historical checksums unchanged; C3-I5 schema guards present; technical-review table contains zero rows.");
      return;
    }

    verifyHistoricalRows(state.historical);
    assert(state.row, "The expected C3-I5 migration ledger row is missing.");

    // Make the recovery workflow safe to re-run after the migration has completed.
    if (state.row.finished_at !== null) {
      await verifyApplied(prisma, state, inventory);
      console.log("RECOVERY GUARD PASS: the corrected migration is already applied; no resolve action required.");
      return;
    }

    assert(state.row.checksum === EXPECTED_FAILED_CHECKSUM, "Failed migration checksum is not the known first-attempt SQL.");
    assert(Number(state.counts.total_rows) === 20, "Expected exactly 20 migration rows before recovery.");
    assert(Number(state.counts.finished_rows) === 19, "Expected exactly 19 previously completed migrations.");
    assert(Number(state.counts.unresolved_rows) <= 1, "Unexpected unresolved migration rows exist.");

    const noPartialObjects =
      inventory.table_exists === false &&
      inventory.enum_exists === false &&
      Number(inventory.function_count) === 0 &&
      Number(inventory.trigger_count) === 0 &&
      Number(inventory.index_count) === 0;

    assert(noPartialObjects, "Partial C3-I5 DDL exists; automatic rollback recovery is prohibited.");
    assert(Number(state.row.applied_steps_count) === 0, "Failed migration reports applied SQL steps; automatic recovery is prohibited.");

    if (state.row.rolled_back_at === null) {
      assert(Number(state.counts.unresolved_rows) === 1, "Expected only the known failed migration to be unresolved.");
      console.log("RECOVERY GUARD PASS: exact isolated target, all 19 historical checksums match, failed C3-I5 row has zero applied steps, and no partial C3-I5 objects exist.");
      const result = spawnSync("npx", ["prisma", "migrate", "resolve", "--rolled-back", MIGRATION], {
        cwd: process.cwd(),
        env: process.env,
        stdio: "inherit",
      });
      if (result.error) throw result.error;
      assert(result.status === 0, "Prisma CLI failed to mark the known failed migration rolled back.");
    }

    const after = await getMigrationState(prisma);
    const afterInventory = await getInventory(prisma);
    assert(after.row && after.row.finished_at === null && after.row.rolled_back_at !== null, "Prisma CLI did not record the migration as rolled back.");
    assert(noPartialObjects &&
      afterInventory.table_exists === false &&
      afterInventory.enum_exists === false &&
      Number(afterInventory.function_count) === 0 &&
      Number(afterInventory.trigger_count) === 0 &&
      Number(afterInventory.index_count) === 0,
      "Database objects changed during rollback resolution.");
    console.log("PRISMA RESOLVE PASS: only the known zero-step C3-I5 failed migration is marked rolled back. Next step may apply the corrected repository migration.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Unknown isolated database recovery error.");
  process.exitCode = 1;
});
