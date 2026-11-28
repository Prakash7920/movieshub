CREATE TYPE "MediaContentReviewStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'NEEDS_CHANGES',
  'REJECTED'
);

CREATE TYPE "MediaContentRating" AS ENUM (
  'U',
  'UA_7_PLUS',
  'UA_13_PLUS',
  'UA_16_PLUS',
  'A'
);

CREATE TYPE "MediaContentDescriptor" AS ENUM (
  'VIOLENCE',
  'GORE',
  'HORROR',
  'SEXUAL_CONTENT',
  'NUDITY',
  'STRONG_LANGUAGE',
  'SUBSTANCE_USE',
  'SELF_HARM',
  'DANGEROUS_BEHAVIOUR',
  'DISCRIMINATION',
  'FEAR',
  'THEMATIC_ELEMENTS'
);

CREATE TABLE "MediaContentReview" (
  "id" TEXT NOT NULL,
  "assetVersionId" TEXT NOT NULL,
  "status" "MediaContentReviewStatus" NOT NULL DEFAULT 'PENDING',
  "contentPolicyVersion" VARCHAR(80) NOT NULL,
  "inspectionEvidenceReference" VARCHAR(300) NOT NULL,
  "inspectionEvidenceSha256" CHAR(64) NOT NULL,
  "sourceSha256" CHAR(64) NOT NULL,
  "metadataSha256" CHAR(64) NOT NULL,
  "titleSnapshot" VARCHAR(160) NOT NULL,
  "originalLanguageSnapshot" VARCHAR(3) NOT NULL,
  "runtimeMinutesSnapshot" INTEGER NOT NULL,
  "releaseYearSnapshot" INTEGER NOT NULL,
  "contentTypeSnapshot" "CreatorContentType" NOT NULL,
  "proposedRating" "MediaContentRating" NOT NULL,
  "contentDescriptors" "MediaContentDescriptor"[] NOT NULL,
  "inspectionCompletedAt" TIMESTAMP(3) NOT NULL,
  "contentInspected" BOOLEAN NOT NULL DEFAULT FALSE,
  "prohibitedContentClear" BOOLEAN NOT NULL DEFAULT FALSE,
  "contextAndSafetyReviewed" BOOLEAN NOT NULL DEFAULT FALSE,
  "classificationConfirmed" BOOLEAN NOT NULL DEFAULT FALSE,
  "metadataAccuracyConfirmed" BOOLEAN NOT NULL DEFAULT FALSE,
  "accessibilityReviewed" BOOLEAN NOT NULL DEFAULT FALSE,
  "submittedByUserId" TEXT NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "reviewNotes" VARCHAR(1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MediaContentReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaContentReview_assetVersionId_key_unique" UNIQUE ("assetVersionId"),
  CONSTRAINT "MediaContentReview_inspectionEvidenceSha256_check" CHECK ("inspectionEvidenceSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MediaContentReview_sourceSha256_check" CHECK ("sourceSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MediaContentReview_metadataSha256_check" CHECK ("metadataSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MediaContentReview_runtime_check" CHECK ("runtimeMinutesSnapshot" > 0 AND "releaseYearSnapshot" BETWEEN 1888 AND 2100),
  CONSTRAINT "MediaContentReview_title_language_check" CHECK (
    length(btrim("titleSnapshot")) BETWEEN 1 AND 160
    AND length(btrim("originalLanguageSnapshot")) BETWEEN 2 AND 3
  ),
  CONSTRAINT "MediaContentReview_policy_check" CHECK (
    length(btrim("contentPolicyVersion")) BETWEEN 1 AND 80
    AND "contentPolicyVersion" ~ '^[A-Za-z0-9][A-Za-z0-9._+-]*$'
  ),
  CONSTRAINT "MediaContentReview_evidenceReference_check" CHECK (
    length(btrim("inspectionEvidenceReference")) BETWEEN 3 AND 300
    AND "inspectionEvidenceReference" !~* '^https?://'
    AND position('..' in "inspectionEvidenceReference") = 0
  ),
  CONSTRAINT "MediaContentReview_descriptor_count_check" CHECK (cardinality("contentDescriptors") <= 12),
  CONSTRAINT "MediaContentReview_inspection_date_check" CHECK ("inspectionCompletedAt" <= "createdAt"),
  CONSTRAINT "MediaContentReview_reviewed_by_check" CHECK ("reviewedByUserId" IS NULL OR "reviewedByUserId" <> "submittedByUserId")
);

CREATE INDEX "MediaContentReview_status_createdAt_idx"
  ON "MediaContentReview"("status", "createdAt");
CREATE INDEX "MediaContentReview_reviewedByUserId_idx"
  ON "MediaContentReview"("reviewedByUserId");
CREATE INDEX "MediaContentReview_submittedByUserId_idx"
  ON "MediaContentReview"("submittedByUserId");

ALTER TABLE "MediaContentReview"
  ADD CONSTRAINT "MediaContentReview_assetVersionId_fkey"
  FOREIGN KEY ("assetVersionId") REFERENCES "MediaAssetVersion"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaContentReview"
  ADD CONSTRAINT "MediaContentReview_submittedByUserId_fkey"
  FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MediaContentReview"
  ADD CONSTRAINT "MediaContentReview_reviewedByUserId_fkey"
  FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only eligible, rights-cleared, technically approved private asset versions enter the content queue.
CREATE FUNCTION "guard_media_content_review_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  asset RECORD;
  revision RECORD;
  rights RECORD;
  submitter RECORD;
BEGIN
  IF NEW."status" <> 'PENDING'
    OR NEW."reviewedAt" IS NOT NULL
    OR NEW."reviewedByUserId" IS NOT NULL
    OR NEW."contentInspected"
    OR NEW."prohibitedContentClear"
    OR NEW."contextAndSafetyReviewed"
    OR NEW."classificationConfirmed"
    OR NEW."metadataAccuracyConfirmed"
    OR NEW."accessibilityReviewed"
  THEN
    RAISE EXCEPTION 'Media content reviews must begin PENDING without reviewer attestations'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO asset
  FROM "MediaAssetVersion"
  WHERE "id" = NEW."assetVersionId"
  FOR UPDATE;

  IF NOT FOUND
    OR asset."status" <> 'READY_FOR_REVIEW'
    OR asset."validatedAt" IS NULL
    OR asset."storageProvider" IS NULL
    OR asset."storageAssetRef" IS NULL
  THEN
    RAISE EXCEPTION 'Content review requires a processed private asset in READY_FOR_REVIEW'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "MediaTechnicalReview" technical
    WHERE technical."assetVersionId" = asset."id"
      AND technical."status" = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Content review requires independent technical approval'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO revision
  FROM "CreatorSubmissionRevision"
  WHERE "id" = asset."submissionRevisionId";

  IF NOT FOUND
    OR revision."status" <> 'APPROVED_FOR_CATALOGUE'
    OR NEW."titleSnapshot" <> revision."title"
    OR NEW."originalLanguageSnapshot" <> lower(btrim(revision."originalLanguage"))
    OR NEW."runtimeMinutesSnapshot" <> revision."runtimeMinutes"
    OR NEW."releaseYearSnapshot" <> revision."releaseYear"
    OR NEW."contentTypeSnapshot" <> revision."contentType"
  THEN
    RAISE EXCEPTION 'Content review metadata snapshot must match the exact approved revision'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO submitter FROM "User" WHERE "id" = NEW."submittedByUserId";
  IF NOT FOUND OR submitter."isBanned" OR submitter."role" NOT IN ('ADMIN', 'SUPERADMIN') THEN
    RAISE EXCEPTION 'Content inspection evidence must be submitted by an active administrator'
      USING ERRCODE = 'check_violation';
  END IF;

  IF asset."uploadIntentId" IS NULL OR NOT EXISTS (
    SELECT 1 FROM "UploadIntent" intent
    WHERE intent."id" = asset."uploadIntentId"
      AND intent."submissionRevisionId" = asset."submissionRevisionId"
      AND intent."status" IN ('COMPLETED', 'CONSUMED')
      AND intent."territoryCode" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Content review requires the matching completed upload intent and territory'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT rightsReview.*, reviewer."role" AS reviewer_role, reviewer."isBanned" AS reviewer_banned
  INTO rights
  FROM "CreatorRightsReview" rightsReview
  LEFT JOIN "User" reviewer ON reviewer."id" = rightsReview."reviewedByUserId"
  WHERE rightsReview."submissionRevisionId" = asset."submissionRevisionId"
  ORDER BY rightsReview."sequence" DESC
  LIMIT 1;

  IF NOT FOUND
    OR rights."status" <> 'APPROVED'
    OR rights."startDate" > CURRENT_TIMESTAMP
    OR rights."expiryDate" <= CURRENT_TIMESTAMP
    OR NOT rights."evidenceInspected"
    OR NOT rights."rightsScopeConfirmed"
    OR NOT rights."ownerApprovalConfirmed"
    OR NOT rights."legalApprovalConfirmed"
    OR NOT rights."uploadAllowed"
    OR NOT rights."hostingAllowed"
    OR NOT rights."processingAllowed"
    OR NOT rights."ottVodStreamingAllowed"
    OR rights."downloadsAllowed"
    OR NOT (rights."allowedTerritories" @> ARRAY[(SELECT intent."territoryCode"::text FROM "UploadIntent" intent WHERE intent."id" = asset."uploadIntentId")]::text[])
    OR NOT (rights."allowedLanguages" @> ARRAY[lower(btrim(revision."originalLanguage"))::text]::text[])
    OR NOT (rights."permittedMediaRoles" @> ARRAY[(SELECT intent."mediaRole"::text FROM "UploadIntent" intent WHERE intent."id" = asset."uploadIntentId")]::"CreatorMediaRole"[])
    OR rights.reviewer_role NOT IN ('ADMIN', 'SUPERADMIN')
    OR rights.reviewer_banned IS DISTINCT FROM FALSE
  THEN
    RAISE EXCEPTION 'Current exact-revision rights approval is required for content review'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."sourceSha256" <> asset."sourceSha256" THEN
    RAISE EXCEPTION 'Content review must bind the exact immutable source checksum'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaContentReview_initial_state_guard"
  BEFORE INSERT ON "MediaContentReview"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_content_review_insert"();

-- Evidence, proposed rating, descriptors, and exact-version metadata are immutable.
-- A distinct administrator may make one terminal decision; A-rated content remains blocked in the initial pilot.
CREATE FUNCTION "guard_media_content_review_update"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  asset RECORD;
  revision RECORD;
  reviewer RECORD;
  rights RECORD;
BEGIN
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'Decided content reviews are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF ROW(
    NEW."assetVersionId", NEW."contentPolicyVersion", NEW."inspectionEvidenceReference",
    NEW."inspectionEvidenceSha256", NEW."sourceSha256", NEW."metadataSha256",
    NEW."titleSnapshot", NEW."originalLanguageSnapshot", NEW."runtimeMinutesSnapshot",
    NEW."releaseYearSnapshot", NEW."contentTypeSnapshot", NEW."proposedRating",
    NEW."contentDescriptors", NEW."inspectionCompletedAt", NEW."submittedByUserId", NEW."createdAt"
  ) IS DISTINCT FROM ROW(
    OLD."assetVersionId", OLD."contentPolicyVersion", OLD."inspectionEvidenceReference",
    OLD."inspectionEvidenceSha256", OLD."sourceSha256", OLD."metadataSha256",
    OLD."titleSnapshot", OLD."originalLanguageSnapshot", OLD."runtimeMinutesSnapshot",
    OLD."releaseYearSnapshot", OLD."contentTypeSnapshot", OLD."proposedRating",
    OLD."contentDescriptors", OLD."inspectionCompletedAt", OLD."submittedByUserId", OLD."createdAt"
  ) THEN
    RAISE EXCEPTION 'Submitted content evidence and classification are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" NOT IN ('APPROVED', 'NEEDS_CHANGES', 'REJECTED')
    OR NEW."reviewedAt" IS NULL
    OR NEW."reviewedByUserId" IS NULL
    OR NEW."reviewedByUserId" = NEW."submittedByUserId"
  THEN
    RAISE EXCEPTION 'A different reviewer must record one terminal content decision'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO reviewer FROM "User" WHERE "id" = NEW."reviewedByUserId";
  IF NOT FOUND OR reviewer."isBanned" OR reviewer."role" NOT IN ('ADMIN', 'SUPERADMIN') THEN
    RAISE EXCEPTION 'Content decision requires an active independent administrator'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO asset FROM "MediaAssetVersion" WHERE "id" = NEW."assetVersionId";
  SELECT * INTO revision FROM "CreatorSubmissionRevision" WHERE "id" = asset."submissionRevisionId";
  IF NOT FOUND
    OR asset."status" <> 'READY_FOR_REVIEW'
    OR asset."sourceSha256" <> NEW."sourceSha256"
    OR revision."status" <> 'APPROVED_FOR_CATALOGUE'
    OR revision."title" <> NEW."titleSnapshot"
    OR lower(btrim(revision."originalLanguage")) <> NEW."originalLanguageSnapshot"
    OR revision."runtimeMinutes" <> NEW."runtimeMinutesSnapshot"
    OR revision."releaseYear" <> NEW."releaseYearSnapshot"
    OR revision."contentType" <> NEW."contentTypeSnapshot"
    OR NOT EXISTS (
      SELECT 1 FROM "MediaTechnicalReview" technical
      WHERE technical."assetVersionId" = asset."id" AND technical."status" = 'APPROVED'
    )
  THEN
    RAISE EXCEPTION 'Content decision must match the same ready exact asset and approved revision'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT rightsReview.*, rightsReviewer."role" AS reviewer_role, rightsReviewer."isBanned" AS reviewer_banned
  INTO rights
  FROM "CreatorRightsReview" rightsReview
  LEFT JOIN "User" rightsReviewer ON rightsReviewer."id" = rightsReview."reviewedByUserId"
  WHERE rightsReview."submissionRevisionId" = asset."submissionRevisionId"
  ORDER BY rightsReview."sequence" DESC
  LIMIT 1;

  IF NOT FOUND
    OR rights."status" <> 'APPROVED'
    OR rights."startDate" > CURRENT_TIMESTAMP
    OR rights."expiryDate" <= CURRENT_TIMESTAMP
    OR NOT rights."evidenceInspected"
    OR NOT rights."rightsScopeConfirmed"
    OR NOT rights."ownerApprovalConfirmed"
    OR NOT rights."legalApprovalConfirmed"
    OR NOT rights."uploadAllowed"
    OR NOT rights."hostingAllowed"
    OR NOT rights."processingAllowed"
    OR NOT rights."ottVodStreamingAllowed"
    OR rights."downloadsAllowed"
    OR NOT (rights."allowedTerritories" @> ARRAY[(SELECT intent."territoryCode"::text FROM "UploadIntent" intent WHERE intent."id" = asset."uploadIntentId")]::text[])
    OR NOT (rights."allowedLanguages" @> ARRAY[lower(btrim(revision."originalLanguage"))::text]::text[])
    OR NOT (rights."permittedMediaRoles" @> ARRAY[(SELECT intent."mediaRole"::text FROM "UploadIntent" intent WHERE intent."id" = asset."uploadIntentId")]::"CreatorMediaRole"[])
    OR rights.reviewer_role NOT IN ('ADMIN', 'SUPERADMIN')
    OR rights.reviewer_banned IS DISTINCT FROM FALSE
  THEN
    RAISE EXCEPTION 'Current exact-revision rights approval is required at content decision time'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" = 'APPROVED' THEN
    IF NEW."proposedRating" = 'A'
      OR NOT NEW."contentInspected"
      OR NOT NEW."prohibitedContentClear"
      OR NOT NEW."contextAndSafetyReviewed"
      OR NOT NEW."classificationConfirmed"
      OR NOT NEW."metadataAccuracyConfirmed"
      OR NOT NEW."accessibilityReviewed"
      OR NEW."inspectionCompletedAt" > CURRENT_TIMESTAMP
    THEN
      RAISE EXCEPTION 'Content approval requires complete inspection attestations and a non-A pilot rating'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF length(btrim(COALESCE(NEW."reviewNotes", ''))) < 3 THEN
    RAISE EXCEPTION 'Needs-changes and rejection decisions require a reason'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaContentReview_immutable_after_decision"
  BEFORE UPDATE ON "MediaContentReview"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_content_review_update"();

-- Keep the asset state and the human content decision in one transaction.
CREATE FUNCTION "apply_media_content_review_decision"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."status" = 'APPROVED' THEN
    UPDATE "MediaAssetVersion"
    SET "status" = 'CONTENT_APPROVED'
    WHERE "id" = NEW."assetVersionId";
  ELSIF NEW."status" = 'REJECTED' THEN
    UPDATE "MediaAssetVersion"
    SET "status" = 'REJECTED'
    WHERE "id" = NEW."assetVersionId";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaContentReview_apply_asset_decision"
  AFTER UPDATE OF "status" ON "MediaContentReview"
  FOR EACH ROW
  WHEN (OLD."status" = 'PENDING' AND NEW."status" IN ('APPROVED', 'REJECTED'))
  EXECUTE FUNCTION "apply_media_content_review_decision"();

-- Prevent direct application/SQL paths from moving a review-ready asset past moderation.
CREATE FUNCTION "guard_media_asset_version_content_decision"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  decision_status "MediaContentReviewStatus";
BEGIN
  IF OLD."status" = 'READY_FOR_REVIEW' AND NEW."status" IN ('CONTENT_APPROVED', 'REJECTED') THEN
    SELECT "status" INTO decision_status
    FROM "MediaContentReview"
    WHERE "assetVersionId" = NEW."id";

    IF decision_status IS NULL THEN
      RAISE EXCEPTION 'Asset cannot leave READY_FOR_REVIEW without its exact human content decision'
        USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW."status" = 'CONTENT_APPROVED' AND decision_status <> 'APPROVED')
      OR (NEW."status" = 'REJECTED' AND decision_status <> 'REJECTED')
    THEN
      RAISE EXCEPTION 'Asset content decision does not match the requested asset state'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "MediaAssetVersion_content_decision_gate"
  BEFORE UPDATE OF "status" ON "MediaAssetVersion"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_asset_version_content_decision"();


-- Extend the existing one-way asset state machine for the new, separately gated
-- human content-approval state. The following content-decision trigger still
-- requires a matching APPROVED MediaContentReview for this exact asset version.
CREATE OR REPLACE FUNCTION "guard_media_asset_version_status_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."status" IS NOT DISTINCT FROM OLD."status" THEN
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD."status" = 'QUARANTINED' AND NEW."status" IN ('PROCESSING', 'REJECTED', 'FAILED', 'TAKEDOWN_PENDING'))
    OR (OLD."status" = 'PROCESSING' AND NEW."status" IN ('TECHNICAL_REVIEW', 'REJECTED', 'FAILED', 'TAKEDOWN_PENDING'))
    OR (OLD."status" = 'TECHNICAL_REVIEW' AND NEW."status" IN ('READY_FOR_REVIEW', 'REJECTED', 'FAILED', 'TAKEDOWN_PENDING'))
    OR (OLD."status" = 'READY_FOR_REVIEW' AND NEW."status" IN ('CONTENT_APPROVED', 'REJECTED', 'TAKEDOWN_PENDING'))
    OR (OLD."status" = 'CONTENT_APPROVED' AND NEW."status" = 'TAKEDOWN_PENDING')
    OR (OLD."status" = 'TAKEDOWN_PENDING' AND NEW."status" = 'REMOVED')
  ) THEN
    RAISE EXCEPTION 'Invalid media asset version status transition: % -> %', OLD."status", NEW."status'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
