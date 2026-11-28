-- Ensure every deployment has an attached one-way status trigger and an
-- exact-version gate for CONTENT_APPROVED (including databases that previously
-- used schema-only integration setup before running the full migration chain).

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
    RAISE EXCEPTION 'Invalid media asset version status transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "MediaAssetVersion_status_transition_guard" ON "MediaAssetVersion";
CREATE TRIGGER "MediaAssetVersion_status_transition_guard"
  BEFORE UPDATE OF "status" ON "MediaAssetVersion"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_asset_version_status_transition"();

CREATE OR REPLACE FUNCTION "guard_media_asset_version_content_decision"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  decision_status "MediaContentReviewStatus";
BEGIN
  IF NEW."status" = 'CONTENT_APPROVED' THEN
    IF OLD."status" <> 'READY_FOR_REVIEW' THEN
      RAISE EXCEPTION 'CONTENT_APPROVED may only follow READY_FOR_REVIEW after human moderation'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT "status" INTO decision_status
    FROM "MediaContentReview"
    WHERE "assetVersionId" = NEW."id";

    IF decision_status IS DISTINCT FROM 'APPROVED' THEN
      RAISE EXCEPTION 'Asset cannot be content-approved without its exact approved human content review'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD."status" = 'READY_FOR_REVIEW' AND NEW."status" = 'REJECTED' THEN
    SELECT "status" INTO decision_status
    FROM "MediaContentReview"
    WHERE "assetVersionId" = NEW."id";

    IF decision_status IS DISTINCT FROM 'REJECTED' THEN
      RAISE EXCEPTION 'A review-ready asset can be rejected only by its exact human content decision'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD."status" = 'CONTENT_APPROVED' AND NEW."status" <> 'TAKEDOWN_PENDING' THEN
    RAISE EXCEPTION 'Content-approved assets are terminal except for takedown'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "MediaAssetVersion_content_decision_gate" ON "MediaAssetVersion";
CREATE TRIGGER "MediaAssetVersion_content_decision_gate"
  BEFORE UPDATE OF "status" ON "MediaAssetVersion"
  FOR EACH ROW EXECUTE FUNCTION "guard_media_asset_version_content_decision"();
