-- Phase 4.5: explicit case-scoped reviewer authority assignments.
-- ADMIN/SUPERADMIN may issue an assignment; those roles do not themselves confer review capability.
CREATE TYPE "PlaybackReviewerCapability" AS ENUM ('MODERATION_RELEASE', 'COPYRIGHT_CLEARANCE');

CREATE TABLE "PlaybackReviewerCapabilityAssignment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "grantedByUserId" TEXT NOT NULL,
  "capability" "PlaybackReviewerCapability" NOT NULL,
  "moderationCaseId" TEXT,
  "copyrightClaimId" TEXT,
  "authorityPolicyVersion" VARCHAR(64) NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "PlaybackReviewerCapabilityAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlaybackReviewerCapabilityAssignment_scope_check" CHECK (
    ("capability" = 'MODERATION_RELEASE' AND "moderationCaseId" IS NOT NULL AND "copyrightClaimId" IS NULL)
    OR
    ("capability" = 'COPYRIGHT_CLEARANCE' AND "copyrightClaimId" IS NOT NULL AND "moderationCaseId" IS NULL)
  ),
  CONSTRAINT "PlaybackReviewerCapabilityAssignment_policy_check" CHECK (length(btrim("authorityPolicyVersion")) > 0),
  CONSTRAINT "PlaybackReviewerCapabilityAssignment_expiry_check" CHECK ("expiresAt" IS NULL OR "expiresAt" > "assignedAt"),
  CONSTRAINT "PlaybackReviewerCapabilityAssignment_revocation_check" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "assignedAt"),
  CONSTRAINT "PlaybackReviewerCapabilityAssignment_not_self_granted_check" CHECK ("userId" <> "grantedByUserId")
);

CREATE INDEX "PlaybackReviewerCapabilityAssignment_userId_capability_revokedAt_expiresAt_idx"
  ON "PlaybackReviewerCapabilityAssignment"("userId", "capability", "revokedAt", "expiresAt");
CREATE INDEX "PlaybackReviewerCapabilityAssignment_moderationCaseId_revokedAt_idx"
  ON "PlaybackReviewerCapabilityAssignment"("moderationCaseId", "revokedAt");
CREATE INDEX "PlaybackReviewerCapabilityAssignment_copyrightClaimId_revokedAt_idx"
  ON "PlaybackReviewerCapabilityAssignment"("copyrightClaimId", "revokedAt");
CREATE UNIQUE INDEX "PlaybackReviewerCapabilityAssignment_active_moderation_case_key"
  ON "PlaybackReviewerCapabilityAssignment"("moderationCaseId")
  WHERE "capability" = 'MODERATION_RELEASE' AND "revokedAt" IS NULL;
CREATE UNIQUE INDEX "PlaybackReviewerCapabilityAssignment_active_copyright_claim_key"
  ON "PlaybackReviewerCapabilityAssignment"("copyrightClaimId")
  WHERE "capability" = 'COPYRIGHT_CLEARANCE' AND "revokedAt" IS NULL;

ALTER TABLE "PlaybackReviewerCapabilityAssignment"
  ADD CONSTRAINT "PlaybackReviewerCapabilityAssignment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlaybackReviewerCapabilityAssignment"
  ADD CONSTRAINT "PlaybackReviewerCapabilityAssignment_grantedByUserId_fkey"
  FOREIGN KEY ("grantedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlaybackReviewerCapabilityAssignment"
  ADD CONSTRAINT "PlaybackReviewerCapabilityAssignment_moderationCaseId_fkey"
  FOREIGN KEY ("moderationCaseId") REFERENCES "ModerationCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlaybackReviewerCapabilityAssignment"
  ADD CONSTRAINT "PlaybackReviewerCapabilityAssignment_copyrightClaimId_fkey"
  FOREIGN KEY ("copyrightClaimId") REFERENCES "CopyrightClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "enforce_playback_reviewer_capability_assignment"()
RETURNS TRIGGER AS $$
DECLARE
  reviewer_email TEXT;
  reviewer_banned BOOLEAN;
  reviewer_verified BOOLEAN;
  grantor_role "Role";
  grantor_banned BOOLEAN;
  grantor_verified BOOLEAN;
  source_video_id TEXT;
  assigned_reviewer_id TEXT;
  source_owner_id TEXT;
  claimant_email TEXT;
BEGIN
  IF NEW."assignedAt" > CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'Reviewer assignment cannot begin in the future' USING ERRCODE = '23514';
  END IF;

  SELECT "email", "isBanned", "isEmailVerified"
    INTO reviewer_email, reviewer_banned, reviewer_verified
    FROM "User" WHERE "id" = NEW."userId";
  IF NOT FOUND OR reviewer_banned OR NOT reviewer_verified THEN
    RAISE EXCEPTION 'Reviewer must be an active verified account' USING ERRCODE = '23514';
  END IF;

  SELECT "role", "isBanned", "isEmailVerified"
    INTO grantor_role, grantor_banned, grantor_verified
    FROM "User" WHERE "id" = NEW."grantedByUserId";
  IF NOT FOUND
     OR grantor_role NOT IN ('ADMIN', 'SUPERADMIN')
     OR grantor_banned
     OR NOT grantor_verified
     OR NEW."grantedByUserId" = NEW."userId" THEN
    RAISE EXCEPTION 'Reviewer capability assignment must be issued by a different active verified administrator' USING ERRCODE = '23514';
  END IF;

  IF NEW."capability" = 'MODERATION_RELEASE' THEN
    SELECT mc."videoId", mc."assignedToUserId", ch."ownerUserId"
      INTO source_video_id, assigned_reviewer_id, source_owner_id
      FROM "ModerationCase" mc
      JOIN "Video" v ON v."id" = mc."videoId"
      JOIN "Channel" ch ON ch."id" = v."channelId"
     WHERE mc."id" = NEW."moderationCaseId";
    IF NOT FOUND
       OR assigned_reviewer_id IS DISTINCT FROM NEW."userId"
       OR source_owner_id IS NULL
       OR source_owner_id = NEW."userId" THEN
      RAISE EXCEPTION 'Moderation reviewer must be assigned to this case and cannot review the video owner’s content' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."capability" = 'COPYRIGHT_CLEARANCE' THEN
    SELECT cc."videoId", cc."reviewedByUserId", cc."claimantEmail", ch."ownerUserId"
      INTO source_video_id, assigned_reviewer_id, claimant_email, source_owner_id
      FROM "CopyrightClaim" cc
      JOIN "Video" v ON v."id" = cc."videoId"
      JOIN "Channel" ch ON ch."id" = v."channelId"
     WHERE cc."id" = NEW."copyrightClaimId";
    IF NOT FOUND
       OR assigned_reviewer_id IS DISTINCT FROM NEW."userId"
       OR source_owner_id = NEW."userId"
       OR lower(claimant_email) = lower(reviewer_email) THEN
      RAISE EXCEPTION 'Copyright reviewer must be assigned to this claim and cannot be the claimant or video owner' USING ERRCODE = '23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported playback reviewer capability' USING ERRCODE = '23514';
  END IF;

  IF length(btrim(NEW."authorityPolicyVersion")) = 0 THEN
    RAISE EXCEPTION 'Authority policy version is required' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PlaybackReviewerCapabilityAssignment_insert_guard"
BEFORE INSERT ON "PlaybackReviewerCapabilityAssignment"
FOR EACH ROW EXECUTE FUNCTION "enforce_playback_reviewer_capability_assignment"();

CREATE FUNCTION "guard_playback_reviewer_assignment_revocation"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Reviewer assignment history cannot be deleted; revoke it instead' USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(NEW) - 'revokedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'revokedAt') THEN
    RAISE EXCEPTION 'Reviewer assignment identity and scope are immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD."revokedAt" IS NOT NULL OR NEW."revokedAt" IS NULL OR NEW."revokedAt" > CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'Reviewer assignment may transition once from active to revoked' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PlaybackReviewerCapabilityAssignment_revoke_only"
BEFORE UPDATE OR DELETE ON "PlaybackReviewerCapabilityAssignment"
FOR EACH ROW EXECUTE FUNCTION "guard_playback_reviewer_assignment_revocation"();

ALTER TABLE "VideoPlaybackReleaseDecision"
  ADD CONSTRAINT "VideoPlaybackReleaseDecision_source_gate_check" CHECK (
    ("gateType" = 'MODERATION' AND "moderationCaseId" IS NOT NULL AND "copyrightClaimId" IS NULL)
    OR
    ("gateType" = 'COPYRIGHT' AND "copyrightClaimId" IS NOT NULL AND "moderationCaseId" IS NULL)
  );
