-- Keep same-state asset updates idempotent while requiring the exact review
-- decision for transitions into or out of the content-approved state.

CREATE OR REPLACE FUNCTION "guard_media_asset_version_content_decision"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  decision_status "MediaContentReviewStatus";
BEGIN
  IF NEW."status" IS NOT DISTINCT FROM OLD."status" THEN
    RETURN NEW;
  END IF;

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
