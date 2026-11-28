"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { PrismaClient } = require("@prisma/client");

const TARGET_MIGRATION = "20261128160000_media_content_state_guard";
const EXPECTED_FAILED_CHECKSUM = "9fab7fe3b68d3bad84722c55d0c30cf4a8c46d055e23038210fc610927d775e0";
const EXPECTED_HOST = "ep-royal-dream-b33w6cv6.c-4.ap-southeast-1.aws.neon.tech";
const EXPECTED_DATABASE = "movieshub_test";
const EXPECTED_BACKUP_BRANCH_ID = "br-hidden-hat-b3vy42y6";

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

const KNOWN_MIGRATIONS = {
  "20261128130000_media_technical_review": {
    applied: "8ce98734dba6f48850914224ade813c1b25e08f3890cb667a6d876e5115d8e65",
    failed: "c1c810a2303cdb2a2eb042c94e251bd49535bec469ab659772965de5bb67fe26",
  },
  "20261128145000_media_content_approval_state": {
    applied: "039d4c6f3c1bf9dab95b0c3e006b93388aa99cda6512e96c44da412527db6b54",
  },
  "20261128150000_media_content_review": {
    applied: "a307cc6425947a1c86e92e5047e07e1e5b22771790498459a5d7dcb335eeb0c4",
  },
};

function assert(condition, message) {
  if (!condition) throw new Error("C3-I6 RECOVERY HALTED: " + message);
}

function assertTarget() {
  assert(process.env.C3_I6_BACKUP_BRANCH_ID === EXPECTED_BACKUP_BRANCH_ID,
    "The verified pre-recovery backup branch ID is missing or changed.");
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const value = process.env[key];
    assert(typeof value === "string" && value.length > 0, key + " is missing.");
    const parsed = new URL(value);
    const databaseName = parsed.pathname.split("/").filter(Boolean)[0] || "";
    assert(parsed.hostname === EXPECTED_HOST, key + " does not point to the exact isolated endpoint.");
    assert(databaseName === EXPECTED_DATABASE, key + " does not point to movieshub_test.");
  }
}

function checksumFor(name) {
  const file = path.join(process.cwd(), "prisma", "migrations", name, "migration.sql");
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

async function readRows(prisma) {
  return prisma.$queryRawUnsafe(
    "SELECT migration_name, checksum, started_at, finished_at, rolled_back_at, applied_steps_count " +
    "FROM public.\"_prisma_migrations\" ORDER BY migration_name, started_at"
  );
}

async function readCounts(prisma) {
  const rows = await prisma.$queryRawUnsafe(
    "SELECT count(*)::int AS total_rows, " +
    "count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS finished_rows, " +
    "count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NOT NULL)::int AS rolled_back_rows, " +
    "count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unresolved_rows " +
    "FROM public.\"_prisma_migrations\""
  );
  return rows[0];
}

function rowsFor(rows, name) {
  return rows.filter(row => row.migration_name === name);
}

function requireSingleApplied(rows, name, expectedChecksum) {
  const attempts = rowsFor(rows, name);
  assert(attempts.length === 1, name + " must have exactly one ledger row.");
  const row = attempts[0];
  assert(row.checksum === expectedChecksum, name + " database checksum differs from the approved SQL.");
  assert(row.finished_at !== null && row.rolled_back_at === null, name + " is not cleanly applied.");
  assert(Number(row.applied_steps_count) === 1, name + " must have one applied migration step.");
}

function verifyHistorical(rows) {
  for (const [name, expected] of HISTORICAL_CHECKSUMS) {
    requireSingleApplied(rows, name, expected);
  }
}

function verifyTechnicalReviewAttempts(rows) {
  const attempts = rowsFor(rows, "20261128130000_media_technical_review");
  assert(attempts.length === 2, "Expected exactly two retained C3-I5 attempts.");
  const failed = attempts.find(row => row.checksum === KNOWN_MIGRATIONS["20261128130000_media_technical_review"].failed);
  const applied = attempts.find(row => row.finished_at !== null && row.rolled_back_at === null);
  assert(failed && failed.finished_at === null && failed.rolled_back_at !== null && Number(failed.applied_steps_count) === 0,
    "Original C3-I5 attempt is not the expected zero-step rolled-back row.");
  assert(applied && applied.checksum === KNOWN_MIGRATIONS["20261128130000_media_technical_review"].applied,
    "Corrected C3-I5 attempt is not applied.");
  assert(checksumFor("20261128130000_media_technical_review") === applied.checksum,
    "C3-I5 repository SQL no longer matches its applied checksum.");
  assert(Number(applied.applied_steps_count) === 1, "Corrected C3-I5 migration must have one applied step.");
}

function verifyEarlierC3I6Migrations(rows) {
  for (const [name, info] of Object.entries(KNOWN_MIGRATIONS)) {
    if (name === "20261128130000_media_technical_review") continue;
    const attempts = rowsFor(rows, name);
    assert(attempts.length === 1, name + " must have exactly one ledger row.");
    requireSingleApplied(rows, name, info.applied);
    assert(checksumFor(name) === info.applied, name + " current C3-I6 source SQL differs from its applied checksum.");
  }
}

async function readInventory(prisma) {
  const rows = await prisma.$queryRawUnsafe(
    "SELECT " +
    "to_regclass('public.\"MediaTechnicalReview\"') IS NOT NULL AS technical_table, " +
    "to_regclass('public.\"MediaContentReview\"') IS NOT NULL AS content_table, " +
    "EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='MediaTechnicalReviewStatus') AS technical_enum, " +
    "EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='MediaContentReviewStatus') AS content_status_enum, " +
    "EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='MediaContentRating') AS content_rating_enum, " +
    "EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='MediaContentDescriptor') AS content_descriptor_enum, " +
    "EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum e ON e.enumtypid=t.oid WHERE n.nspname='public' AND t.typname='MediaAssetVersionStatus' AND e.enumlabel='CONTENT_APPROVED') AS content_approved_asset_state, " +
    "(SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('validate_media_technical_review_insert','guard_media_technical_review_update','guard_media_asset_version_technical_decision')) AS technical_function_count, " +
    "(SELECT count(*)::int FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT tr.tgisinternal AND tr.tgname IN ('MediaTechnicalReview_initial_state_guard','MediaTechnicalReview_immutable_after_submission','MediaAssetVersion_technical_decision_gate')) AS technical_trigger_count, " +
    "(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('MediaTechnicalReview_assetVersionId_key','MediaTechnicalReview_status_createdAt_idx','MediaTechnicalReview_reviewedByUserId_idx','MediaTechnicalReview_submittedByUserId_idx')) AS technical_index_count, " +
    "(SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('guard_media_content_review_insert','guard_media_content_review_update','apply_media_content_review_decision','guard_media_asset_version_content_decision','guard_media_asset_version_status_transition')) AS content_function_count, " +
    "(SELECT count(*)::int FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT tr.tgisinternal AND tr.tgname IN ('MediaContentReview_initial_state_guard','MediaContentReview_immutable_after_decision','MediaContentReview_apply_asset_decision','MediaAssetVersion_content_decision_gate','MediaAssetVersion_status_transition_guard')) AS content_trigger_count, " +
    "(SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='guard_media_asset_version_status_transition') AS status_function_count, " +
    "(SELECT count(*)::int FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='MediaAssetVersion' AND NOT tr.tgisinternal AND tr.tgname='MediaAssetVersion_status_transition_guard') AS status_trigger_count"
  );
  const counts = await prisma.$queryRawUnsafe(
    "SELECT " +
    "(SELECT count(*)::int FROM public.\"MediaTechnicalReview\") AS technical_rows, " +
    "(SELECT count(*)::int FROM public.\"MediaContentReview\") AS content_rows"
  );
  return { ...rows[0], technical_rows: Number(counts[0].technical_rows), content_rows: Number(counts[0].content_rows) };
}

function verifyBaseAndAppliedHistory(rows) {
  verifyHistorical(rows);
  verifyTechnicalReviewAttempts(rows);
  verifyEarlierC3I6Migrations(rows);
}

async function main() {
  assertTarget();
  const prisma = new PrismaClient();
  try {
    const rows = await readRows(prisma);
    const counts = await readCounts(prisma);
    const inventory = await readInventory(prisma);

    if (process.argv.includes("--verify")) {
      verifyBaseAndAppliedHistory(rows);
      const targetAttempts = rowsFor(rows, TARGET_MIGRATION);
      assert(targetAttempts.length === 2, "Expected the original rolled-back and corrected applied C3-I6 state-guard attempts.");
      const failed = targetAttempts.find(row => row.checksum === EXPECTED_FAILED_CHECKSUM);
      const applied = targetAttempts.find(row => row.finished_at !== null && row.rolled_back_at === null);
      assert(failed && failed.finished_at === null && failed.rolled_back_at !== null && Number(failed.applied_steps_count) === 0,
        "The original zero-step C3-I6 attempt is not marked rolled back.");
      assert(applied && applied.checksum === checksumFor(TARGET_MIGRATION) && Number(applied.applied_steps_count) === 1,
        "Corrected C3-I6 state-guard migration is not applied.");
      const idempotencyChecksum = checksumFor("20261128170000_media_content_decision_idempotency");
      requireSingleApplied(rows, "20261128170000_media_content_decision_idempotency", idempotencyChecksum);
      const rightsCastChecksum = checksumFor("20261128180000_media_content_rights_array_casts");
      requireSingleApplied(rows, "20261128180000_media_content_rights_array_casts", rightsCastChecksum);
      assert(Number(counts.total_rows) === 27 && Number(counts.finished_rows) === 25 &&
        Number(counts.rolled_back_rows) === 2 && Number(counts.unresolved_rows) === 0,
        "The final migration ledger must contain 24 applied migrations, two retained rolled-back attempts, and no unresolved rows.");
      assert(inventory.technical_table && inventory.technical_enum && inventory.content_table &&
        inventory.content_status_enum && inventory.content_rating_enum && inventory.content_descriptor_enum &&
        inventory.content_approved_asset_state, "Required technical/content tables or enums are missing.");
      assert(inventory.technical_function_count === 3 && inventory.technical_trigger_count === 3 &&
        inventory.technical_index_count === 4, "C3-I5 technical-review database guards are incomplete.");
      assert(inventory.content_function_count === 5 && inventory.content_trigger_count === 5 &&
        inventory.status_function_count === 1 && inventory.status_trigger_count === 1,
        "C3-I6 content/status database guards are incomplete.");
      assert(inventory.technical_rows === 0 && inventory.content_rows === 0,
        "Unexpected real or fixture review rows exist in the isolated database.");
      console.log("C3-I6 ISOLATED RECOVERY VERIFY PASS: exact history preserved; 24/24 migrations applied; two known failed attempts retained as rolled back; zero unresolved rows; all rights/technical/content state guards present; no review data.");
      return;
    }

    verifyHistorical(rows);
    verifyTechnicalReviewAttempts(rows);
    verifyEarlierC3I6Migrations(rows);
    assert(checksumFor(TARGET_MIGRATION) !== EXPECTED_FAILED_CHECKSUM,
      "The repository still contains the failed state-guard SQL; do not resolve this attempt.");
    assert(!rowsFor(rows, "20261128170000_media_content_decision_idempotency").length,
      "The idempotency migration is unexpectedly already present in the isolated ledger.");
    assert(!rowsFor(rows, "20261128180000_media_content_rights_array_casts").length,
      "The rights-array cast migration is unexpectedly already present in the isolated ledger.");
    assert(rows.length === 24 && Number(counts.total_rows) === 24 &&
      Number(counts.finished_rows) === 22 &&
      Number(counts.rolled_back_rows) === 1 &&
      Number(counts.unresolved_rows) === 1,
      "Unexpected migration-ledger counts; manual inspection is required.");

    const failedAttempts = rowsFor(rows, TARGET_MIGRATION);
    assert(failedAttempts.length === 1, "Expected exactly one C3-I6 state-guard attempt.");
    const failed = failedAttempts[0];
    assert(failed.checksum === EXPECTED_FAILED_CHECKSUM &&
      failed.finished_at === null &&
      failed.rolled_back_at === null &&
      Number(failed.applied_steps_count) === 0,
      "C3-I6 failed state-guard row is not the exact known zero-step attempt.");
    assert(Number(inventory.status_function_count) === 0 && Number(inventory.status_trigger_count) === 0,
      "Partial state-guard DDL exists; automatic rollback resolution is prohibited.");
    assert(inventory.technical_table && inventory.technical_enum &&
      inventory.content_table && inventory.content_status_enum &&
      inventory.content_rating_enum && inventory.content_descriptor_enum &&
      inventory.content_approved_asset_state,
      "Previously applied C3-I5/C3-I6 schema objects are missing.");
    assert(inventory.content_function_count === 4 && inventory.content_trigger_count === 4,
      "The C3-I6 state-guard failure changed existing content-review objects unexpectedly.");
    assert(inventory.technical_function_count === 3 && inventory.technical_trigger_count === 3 &&
      inventory.technical_index_count === 4, "C3-I5 schema objects changed unexpectedly.");
    assert(inventory.technical_rows === 0 && inventory.content_rows === 0,
      "Review tables must be empty before the isolated recovery.");

    console.log("C3-I6 RECOVERY GUARD PASS: exact isolated endpoint/database, verified backup branch, 19 historical checksums unchanged, C3-I5 and C3-I6 1450/1500 checksums unchanged, only 20261128160000 has a known zero-step failure, no partial DDL.");
    const result = spawnSync("npx", ["prisma", "migrate", "resolve", "--rolled-back", TARGET_MIGRATION], {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    assert(result.status === 0, "Prisma CLI failed to mark only the known zero-step C3-I6 migration rolled back.");

    const afterRows = await readRows(prisma);
    const afterCounts = await readCounts(prisma);
    const afterTarget = rowsFor(afterRows, TARGET_MIGRATION);
    const resolved = afterTarget.find(row => row.checksum === EXPECTED_FAILED_CHECKSUM);
    assert(afterTarget.length === 1 && resolved &&
      resolved.finished_at === null &&
      resolved.rolled_back_at !== null &&
      Number(resolved.applied_steps_count) === 0,
      "Prisma CLI did not mark exactly the known C3-I6 attempt rolled back.");
    assert(Number(afterCounts.unresolved_rows) === 0 && Number(afterCounts.rolled_back_rows) === 2,
      "Migration ledger changed outside the one approved C3-I6 failed attempt.");
    console.log("PRISMA RESOLVE PASS: only the verified zero-step 20261128160000_media_content_state_guard attempt is marked rolled back; the next workflow step can apply corrected repository migrations.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Unknown C3-I6 isolated recovery error.");
  process.exitCode = 1;
});
