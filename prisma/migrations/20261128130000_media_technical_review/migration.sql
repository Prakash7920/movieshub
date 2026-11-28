CREATE TYPE "MediaTechnicalReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "MediaTechnicalReview" (
  "id" TEXT NOT NULL,
  "assetVersionId" TEXT NOT NULL,
  "status" "MediaTechnicalReviewStatus" NOT NULL DEFAULT 'PENDING',
  "scannerName" VARCHAR(100) NOT NULL,
  "scannerVersion" VARCHAR(80) NOT NULL,
  "scanPolicyVersion" VARCHAR(80) NOT NULL,
  "evidenceReference" VARCHAR(300) NOT NULL,
  "evidenceSha256" CHAR(64) NOT NULL,
  "sourceSha256" CHAR(64) NOT NULL,
  "fileSizeBytes" BIGINT NOT NULL,
  "detectedMimeType" VARCHAR(127) NOT NULL,
  "durationSeconds" INTEGER,
  "widthPixels" INTEGER,
  "heightPixels" INTEGER,
  "malwareScanClean" BOOLEAN NOT NULL DEFAULT FALSE,
  "fileSignatureVerified" BOOLEAN NOT NULL DEFAULT FALSE,
  "mediaProbePassed" BOOLEAN NOT NULL DEFAULT FALSE,
  "parserSandboxPassed" BOOLEAN NOT NULL DEFAULT FALSE,
  "scanCompletedAt" TIMESTAMP(3) NOT NULL,
  "evidenceInspected" BOOLEAN NOT NULL DEFAULT FALSE,
  "fileFactsMatched" BOOLEAN NOT NULL DEFAULT FALSE,
  "technicalCriteriaConfirmed" BOOLEAN NOT NULL DEFAULT FALSE,
  "submittedByUserId" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "reviewNotes" VARCHAR(1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MediaTechnicalReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaTechnicalReview_evidenceSha256_check" CHECK ("evidenceSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MediaTechnicalReview_sourceSha256_check" CHECK ("sourceSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MediaTechnicalReview_fileSizeBytes_check" CHECK ("fileSizeBytes" > 0),
  CONSTRAINT "MediaTechnicalReview_durationSeconds_check" CHECK ("durationSeconds" IS NULL OR "durationSeconds" > 0),
  CONSTRAINT "MediaTechnicalReview_widthPixels_check" CHECK ("widthPixels" IS NULL OR "widthPixels" > 0),
  CONSTRAINT "MediaTechnicalReview_heightPixels_check" CHECK ("heightPixels" IS NULL OR "heightPixels" > 0),
  CONSTRAINT "MediaTechnicalReview_scanner_fields_check" CHECK (
    length(btrim("scannerName")) BETWEEN 2 AND 100
    AND length(btrim("scannerVersion")) BETWEEN 1 AND 80
    AND length(btrim("scanPolicyVersion")) BETWEEN 1 AND 80
    AND length(btrim("detectedMimeType")) BETWEEN 3 AND 127
  ),
  CONSTRAINT "MediaTechnicalReview_evidenceReference_check" CHECK (
    length(btrim("evidenceReference")) BETWEEN 3 AND 300
    AND "evidenceReference" !~* '^https?://'
    AND position('..' in "evidenceReference") = 0
  ),
  CONSTRAINT "MediaTechnicalReview_scan_date_check" CHECK ("scanCompletedAt" <= "createdAt"),
  CONSTRAINT "MediaTechnicalReview_reviewed_by_check" CHECK ("reviewedByUserId" IS NULL OR "reviewedByUserId" <> "submittedByUserId")
);

CREATE UNIQUE INDEX "MediaTechnicalReview_assetVersionId_key"
  ON "MediaTechnicalReview"("assetVersionId");
CREATE INDEX "MediaTechnicalReview_status_createdAt_idx"
  ON "MediaTechnicalReview"("status", "createdAt");
CREATE INDEX "MediaTechnicalReview_reviewedByUserId_idx"
  ON "MediaTechnicalReview"("reviewedByUserId");
CREATE INDEX "MediaTechnicalReview_submittedByUserId_idx"
  ON "MediaTechnicalReview"("submittedByUserId");

ALTER TABLE "MediaTechnicalReview"
  ADD CONSTRAINT "MediaTechnicalReview_assetVersionId_fkey"
  FOREIGN KEY ("assetVersionId") REFERENCES "MediaAssetVersion"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaTechnicalReview"
  ADD CONSTRAINT "MediaTechnicalReview_submittedByUserId_fkey"
  FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MediaTechnicalReview"
  ADD CONSTRAINT "MediaTechnicalReview_reviewedByUserId_fkey"
  FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- A technical review may only be opened for a processed, private, quarantined version.
-- Report facts are copied from the immutable asset row rather than accepted from the browser.
CREATE FUNCTION "validate_media_technical_review_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  asset RECORD;
BEGIN
  IF NEW."status" <> 'PENDING'
    OR NEW."reviewedAt" IS NOT NULL
    OR NEW."reviewedByUserId" IS NOT NULL
    OR NEW."evidenceInspected"
    OR NEW."fileFactsMatched"
    OR NEW."technicalCriteriaConfirmed"
  THEN
    RAISE EXCEPTION 'Media technical reviews must begin PENDING without reviewer attestations'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO asset
  FROM "MediaAssetVersion"
  WHERE "id" = NEW."assetVersionId"
  FOR UPDATE;

  IF NOT FOUND
    OR asset."status" <> 'TECHNICAL_REVIEW'
    OR asset."validatedAt" IS NULL
    OR asset."storageProvider" IS NULL
    OR asset."storageAssetRef" IS NULL
  THEN
    RAISE EXCEPTION 'Technical review requires a processed private asset in TECHNICAL_REVIEW'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."sourceSha256" <> asset."sourceSha256"
    OR NEW."fileSizeBytes" <> asset."fileSizeBytes"
    OR NEW."detectedMimeType" <> asset."detectedMimeType"
    OR NEW."durationSeconds" IS DISTINCT FROM asset."durationSeconds"
    OR NEW."widthPixels" IS DISTINCT FROM asset."widthPixels"
    OR NEW."heightPixels" IS DISTINCT FROM asset."heightPixels"
  THEN
    RAISE EXCEPTION 'Technical scan facts must match the immutable asset-version facts'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaTechnicalReview_initial_state_guard"
  BEFORE INSERT ON "MediaTechnicalReview"
  FOR EACH ROW EXECUTE FUNCTION "validate_media_technical_review_insert"();

-- Evidence and scan facts are immutable after submission. A separate reviewer can
-- record one terminal decision only; a changed source requires a new asset version.
CREATE FUNCTION "guard_media_technical_review_update"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  asset RECORD;
BEGIN
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'Decided technical reviews are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF ROW(
    NEW."assetVersionId", NEW."scannerName", NEW."scannerVersion", NEW."scanPolicyVersion",
    NEW."evidenceReference", NEW."evidenceSha256", NEW."sourceSha256", NEW."fileSizeBytes",
    NEW."detectedMimeType", NEW."durationSeconds", NEW."widthPixels", NEW."heightPixels",
    NEW."malwareScanClean", NEW."fileSignatureVerified", NEW."mediaProbePassed",
    NEW."parserSandboxPassed", NEW."scanCompletedAt", NEW."submittedByUserId", NEW."createdAt"
  ) IS DISTINCT FROM ROW(
    OLD."assetVersionId", OLD."scannerName", OLD."scannerVersion", OLD."scanPolicyVersion",
    OLD."evidenceReference", OLD."evidenceSha256", OLD."sourceSha256", OLD."fileSizeBytes",
    OLD."detectedMimeType", OLD."durationSeconds", OLD."widthPixels", OLD."heightPixels",
    OLD."malwareScanClean", OLD."fileSignatureVerified", OLD."mediaProbePassed",
    OLD."parserSandboxPassed", OLD."scanCompletedAt", OLD."submittedByUserId", OLD."createdAt"
  ) THEN
    RAISE EXCEPTION 'Submitted technical evidence and source facts are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" NOT IN ('APPROVED', 'REJECTED')
    OR NEW."reviewedAt" IS NULL
    OR NEW."reviewedByUserId" IS NULL
    OR NEW."reviewedByUserId" = NEW."submittedByUserId"
  THEN
    RAISE EXCEPTION 'A different reviewer must record one terminal technical decision'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" = 'APPROVED' THEN
    IF NOT NEW."evidenceInspected"
      OR NOT NEW."fileFactsMatched"
      OR NOT NEW."technicalCriteriaConfirmed"
      OR NOT NEW."malwareScanClean"
      OR NOT NEW."fileSignatureVerified"
      OR NOT NEW."mediaProbePassed"
      OR NOT NEW."parserSandboxPassed"
    THEN
      RAISE EXCEPTION 'Technical approval requires inspected evidence and all safety checks to pass'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT * INTO asset FROM "MediaAssetVersion" WHERE "id" = NEW."assetVersionId";
    IF NOT FOUND
      OR asset."status" <> 'TECHNICAL_REVIEW'
      OR NEW."sourceSha256" <> asset."sourceSha256"
      OR NEW."fileSizeBytes" <> asset."fileSizeBytes"
      OR NEW."detectedMimeType" <> asset."detectedMimeType"
      OR NEW."durationSeconds" IS DISTINCT FROM asset."durationSeconds"
      OR NEW."widthPixels" IS DISTINCT FROM asset."widthPixels"
      OR NEW."heightPixels" IS DISTINCT FROM asset."heightPixels"
    THEN
      RAISE EXCEPTION 'Approved scan report must match the exact technical-review asset version'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF length(btrim(COALESCE(NEW."reviewNotes", ''))) < 3 THEN
    RAISE EXCEPTION 'A technical rejection requires a reason'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaTechnicalReview_immutable_after_submission"
  BEFORE UPDATE ON "MediaTechnicalReview"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_technical_review_update"();

-- Prevent any alternate route or direct database update from bypassing the review.
CREATE FUNCTION "guard_media_asset_version_technical_decision"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  decision_status "MediaTechnicalReviewStatus";
BEGIN
  IF OLD."status" = 'TECHNICAL_REVIEW' AND NEW."status" IN ('READY_FOR_REVIEW', 'REJECTED') THEN
    SELECT "status" INTO decision_status
    FROM "MediaTechnicalReview"
    WHERE "assetVersionId" = NEW."id";

    IF decision_status IS NULL THEN
      RAISE EXCEPTION 'Asset cannot leave TECHNICAL_REVIEW without its matching human technical decision'
        USING ERRCODE = 'check_violation';
    END IF;

    IF (NEW."status" = 'READY_FOR_REVIEW' AND decision_status <> 'APPROVED')
      OR (NEW."status" = 'REJECTED' AND decision_status <> 'REJECTED')
    THEN
      RAISE EXCEPTION 'Asset technical decision does not match the requested asset state'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaAssetVersion_technical_decision_gate"
  BEFORE UPDATE OF "status" ON "MediaAssetVersion"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_asset_version_technical_decision"();
