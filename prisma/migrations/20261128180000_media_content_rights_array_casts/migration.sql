-- Reassert the exact-revision rights validation with explicit PostgreSQL text[] casts.
-- The initial content-review migration is already deployed to the isolated Neon branch;
-- keep that applied migration immutable and apply these function corrections forward.

CREATE OR REPLACE FUNCTION "guard_media_content_review_insert"()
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

CREATE OR REPLACE FUNCTION "guard_media_content_review_update"()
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
