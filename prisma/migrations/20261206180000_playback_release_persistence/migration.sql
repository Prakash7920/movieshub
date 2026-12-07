-- Phase 4.4: typed playback-release decision history and hash-only unlisted share credentials.
-- Additive persistence only: no routes, providers, grants, tokens or media delivery are enabled.
CREATE TYPE "PlaybackReleaseGateType" AS ENUM ('MODERATION', 'COPYRIGHT');
CREATE TYPE "PlaybackReleaseDecision" AS ENUM ('ALLOW', 'HOLD', 'REMOVE');

CREATE TABLE "VideoPlaybackReleaseDecision" (
  "id" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "gateType" "PlaybackReleaseGateType" NOT NULL,
  "decision" "PlaybackReleaseDecision" NOT NULL,
  "sequence" INTEGER NOT NULL,
  "policyVersion" VARCHAR(64) NOT NULL,
  "reasonCode" VARCHAR(64) NOT NULL,
  "decidedByUserId" TEXT NOT NULL,
  "reviewerCapability" VARCHAR(96) NOT NULL,
  "authorityPolicyVersion" VARCHAR(64) NOT NULL,
  "moderationCaseId" TEXT,
  "copyrightClaimId" TEXT,
  "supersedesDecisionId" TEXT,
  "evidenceReference" VARCHAR(512),
  "evidenceSha256" CHAR(64),
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoPlaybackReleaseDecision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VideoPlaybackReleaseDecision_sequence_check" CHECK ("sequence" > 0),
  CONSTRAINT "VideoPlaybackReleaseDecision_policy_check" CHECK (
    length(btrim("policyVersion")) > 0
    AND length(btrim("reasonCode")) > 0
    AND length(btrim("authorityPolicyVersion")) > 0
  ),
  CONSTRAINT "VideoPlaybackReleaseDecision_evidence_hash_check" CHECK (
    "evidenceSha256" IS NULL OR "evidenceSha256" ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT "VideoPlaybackReleaseDecision_gate_capability_check" CHECK (
    ("gateType" = 'MODERATION' AND "reviewerCapability" = 'video.moderation.release' AND "copyrightClaimId" IS NULL)
    OR
    ("gateType" = 'COPYRIGHT' AND "reviewerCapability" = 'video.copyright.clearance' AND "moderationCaseId" IS NULL)
  )
);
CREATE UNIQUE INDEX "VideoPlaybackReleaseDecision_videoId_gateType_sequence_key"
  ON "VideoPlaybackReleaseDecision"("videoId", "gateType", "sequence");
CREATE UNIQUE INDEX "VideoPlaybackReleaseDecision_supersedesDecisionId_key"
  ON "VideoPlaybackReleaseDecision"("supersedesDecisionId");
CREATE UNIQUE INDEX "VideoPlaybackReleaseDecision_one_root_per_gate"
  ON "VideoPlaybackReleaseDecision"("videoId", "gateType")
  WHERE "supersedesDecisionId" IS NULL;
CREATE INDEX "VideoPlaybackReleaseDecision_videoId_gateType_decidedAt_idx"
  ON "VideoPlaybackReleaseDecision"("videoId", "gateType", "decidedAt");
CREATE INDEX "VideoPlaybackReleaseDecision_decidedByUserId_decidedAt_idx"
  ON "VideoPlaybackReleaseDecision"("decidedByUserId", "decidedAt");
CREATE INDEX "VideoPlaybackReleaseDecision_moderationCaseId_idx"
  ON "VideoPlaybackReleaseDecision"("moderationCaseId");
CREATE INDEX "VideoPlaybackReleaseDecision_copyrightClaimId_idx"
  ON "VideoPlaybackReleaseDecision"("copyrightClaimId");

ALTER TABLE "VideoPlaybackReleaseDecision"
  ADD CONSTRAINT "VideoPlaybackReleaseDecision_videoId_fkey"
  FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoPlaybackReleaseDecision"
  ADD CONSTRAINT "VideoPlaybackReleaseDecision_decidedByUserId_fkey"
  FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoPlaybackReleaseDecision"
  ADD CONSTRAINT "VideoPlaybackReleaseDecision_moderationCaseId_fkey"
  FOREIGN KEY ("moderationCaseId") REFERENCES "ModerationCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoPlaybackReleaseDecision"
  ADD CONSTRAINT "VideoPlaybackReleaseDecision_copyrightClaimId_fkey"
  FOREIGN KEY ("copyrightClaimId") REFERENCES "CopyrightClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoPlaybackReleaseDecision"
  ADD CONSTRAINT "VideoPlaybackReleaseDecision_supersedesDecisionId_fkey"
  FOREIGN KEY ("supersedesDecisionId") REFERENCES "VideoPlaybackReleaseDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "enforce_video_playback_release_decision_chain"()
RETURNS TRIGGER AS $$
DECLARE
  parent_video_id TEXT;
  parent_gate "PlaybackReleaseGateType";
  parent_sequence INTEGER;
  source_video_id TEXT;
BEGIN
  IF NEW."supersedesDecisionId" IS NULL THEN
    IF NEW."sequence" <> 1 THEN
      RAISE EXCEPTION 'First release decision must have sequence 1' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT "videoId", "gateType", "sequence"
      INTO parent_video_id, parent_gate, parent_sequence
      FROM "VideoPlaybackReleaseDecision"
     WHERE "id" = NEW."supersedesDecisionId"
     FOR UPDATE;
    IF NOT FOUND
       OR parent_video_id IS DISTINCT FROM NEW."videoId"
       OR parent_gate IS DISTINCT FROM NEW."gateType"
       OR NEW."sequence" <> parent_sequence + 1 THEN
      RAISE EXCEPTION 'Release decision must extend the same video/gate chain by exactly one sequence' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW."moderationCaseId" IS NOT NULL THEN
    SELECT "videoId" INTO source_video_id FROM "ModerationCase" WHERE "id" = NEW."moderationCaseId";
    IF NOT FOUND OR source_video_id IS DISTINCT FROM NEW."videoId" THEN
      RAISE EXCEPTION 'Moderation case must belong to the release decision video' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW."copyrightClaimId" IS NOT NULL THEN
    SELECT "videoId" INTO source_video_id FROM "CopyrightClaim" WHERE "id" = NEW."copyrightClaimId";
    IF NOT FOUND OR source_video_id IS DISTINCT FROM NEW."videoId" THEN
      RAISE EXCEPTION 'Copyright claim must belong to the release decision video' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "VideoPlaybackReleaseDecision_chain_guard"
BEFORE INSERT ON "VideoPlaybackReleaseDecision"
FOR EACH ROW EXECUTE FUNCTION "enforce_video_playback_release_decision_chain"();

CREATE FUNCTION "reject_video_playback_release_decision_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Playback release decisions are append-only' USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "VideoPlaybackReleaseDecision_append_only"
BEFORE UPDATE OR DELETE ON "VideoPlaybackReleaseDecision"
FOR EACH ROW EXECUTE FUNCTION "reject_video_playback_release_decision_mutation"();

CREATE TABLE "VideoShareCredential" (
  "id" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "supersedesCredentialId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "VideoShareCredential_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VideoShareCredential_token_hash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "VideoShareCredential_expiry_check" CHECK ("expiresAt" IS NULL OR "expiresAt" > "createdAt"),
  CONSTRAINT "VideoShareCredential_revocation_check" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt")
);
CREATE UNIQUE INDEX "VideoShareCredential_tokenHash_key"
  ON "VideoShareCredential"("tokenHash");
CREATE UNIQUE INDEX "VideoShareCredential_supersedesCredentialId_key"
  ON "VideoShareCredential"("supersedesCredentialId");
CREATE UNIQUE INDEX "VideoShareCredential_one_root_per_video"
  ON "VideoShareCredential"("videoId")
  WHERE "supersedesCredentialId" IS NULL;
CREATE UNIQUE INDEX "VideoShareCredential_one_unrevoked_per_video"
  ON "VideoShareCredential"("videoId")
  WHERE "revokedAt" IS NULL;
CREATE INDEX "VideoShareCredential_videoId_revokedAt_expiresAt_idx"
  ON "VideoShareCredential"("videoId", "revokedAt", "expiresAt");
CREATE INDEX "VideoShareCredential_createdByUserId_createdAt_idx"
  ON "VideoShareCredential"("createdByUserId", "createdAt");

ALTER TABLE "VideoShareCredential"
  ADD CONSTRAINT "VideoShareCredential_videoId_fkey"
  FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoShareCredential"
  ADD CONSTRAINT "VideoShareCredential_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoShareCredential"
  ADD CONSTRAINT "VideoShareCredential_supersedesCredentialId_fkey"
  FOREIGN KEY ("supersedesCredentialId") REFERENCES "VideoShareCredential"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "enforce_video_share_credential_insert"()
RETURNS TRIGGER AS $$
DECLARE
  current_visibility "VideoVisibility";
  current_owner_id TEXT;
  parent_video_id TEXT;
BEGIN
  SELECT v."visibility", c."ownerUserId"
    INTO current_visibility, current_owner_id
    FROM "Video" v
    JOIN "Channel" c ON c."id" = v."channelId"
   WHERE v."id" = NEW."videoId"
   FOR SHARE OF v, c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Share credential video must exist' USING ERRCODE = '23503';
  END IF;
  IF current_visibility <> 'UNLISTED' THEN
    RAISE EXCEPTION 'Share credentials may only be created for UNLISTED videos' USING ERRCODE = '23514';
  END IF;
  IF current_owner_id IS DISTINCT FROM NEW."createdByUserId" THEN
    RAISE EXCEPTION 'Share credential creator must own the video channel' USING ERRCODE = '23514';
  END IF;

  IF NEW."supersedesCredentialId" IS NOT NULL THEN
    SELECT "videoId" INTO parent_video_id
      FROM "VideoShareCredential"
     WHERE "id" = NEW."supersedesCredentialId"
     FOR UPDATE;
    IF NOT FOUND OR parent_video_id IS DISTINCT FROM NEW."videoId" THEN
      RAISE EXCEPTION 'Share credential rotation must remain on the same video' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "VideoShareCredential_insert_guard"
BEFORE INSERT ON "VideoShareCredential"
FOR EACH ROW EXECUTE FUNCTION "enforce_video_share_credential_insert"();

CREATE FUNCTION "guard_video_share_credential_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Share credentials cannot be deleted; revoke them instead' USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(NEW) - 'revokedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'revokedAt') THEN
    RAISE EXCEPTION 'Share credential identity and hash are immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD."revokedAt" IS NOT NULL OR NEW."revokedAt" IS NULL THEN
    RAISE EXCEPTION 'Share credentials may transition only once from unrevoked to revoked' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "VideoShareCredential_revoke_only"
BEFORE UPDATE OR DELETE ON "VideoShareCredential"
FOR EACH ROW EXECUTE FUNCTION "guard_video_share_credential_mutation"();
