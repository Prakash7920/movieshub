-- Phase 4.8: immutable, version-pinned source-to-rendition lineage.
-- Persistence only. No provider integration, playback route, grant, HLS delivery or media serving.

CREATE UNIQUE INDEX "VideoAsset_id_videoId_key"
  ON "VideoAsset"("id", "videoId");

CREATE TABLE "VideoAssetSourceVersion" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "uploadIntentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "sourceObjectKey" VARCHAR(512) NOT NULL,
  "sourceObjectVersion" VARCHAR(512) NOT NULL,
  "sourceSha256" CHAR(64) NOT NULL,
  "sourceFileSizeBytes" BIGINT NOT NULL,
  "sourceMimeType" VARCHAR(127) NOT NULL,
  "durationSeconds" INTEGER,
  "widthPixels" INTEGER,
  "heightPixels" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoAssetSourceVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VideoAssetSourceVersion_version_positive" CHECK ("version" > 0),
  CONSTRAINT "VideoAssetSourceVersion_sha256_check" CHECK ("sourceSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "VideoAssetSourceVersion_size_positive" CHECK ("sourceFileSizeBytes" > 0),
  CONSTRAINT "VideoAssetSourceVersion_required_text_check" CHECK (
    length(btrim("sourceObjectKey")) > 0
    AND length(btrim("sourceObjectVersion")) > 0
    AND length(btrim("sourceMimeType")) > 0
  ),
  CONSTRAINT "VideoAssetSourceVersion_dimensions_check" CHECK (
    ("durationSeconds" IS NULL OR "durationSeconds" > 0)
    AND ("widthPixels" IS NULL OR "widthPixels" > 0)
    AND ("heightPixels" IS NULL OR "heightPixels" > 0)
  )
);

CREATE UNIQUE INDEX "VideoAssetSourceVersion_uploadIntentId_key"
  ON "VideoAssetSourceVersion"("uploadIntentId");
CREATE UNIQUE INDEX "VideoAssetSourceVersion_assetId_version_key"
  ON "VideoAssetSourceVersion"("assetId", "version");
CREATE UNIQUE INDEX "VideoAssetSourceVersion_id_assetId_videoId_sourceSha256_key"
  ON "VideoAssetSourceVersion"("id", "assetId", "videoId", "sourceSha256");
CREATE UNIQUE INDEX "VideoAssetSourceVersion_sourceObjectKey_sourceObjectVersion_key"
  ON "VideoAssetSourceVersion"("sourceObjectKey", "sourceObjectVersion");
CREATE INDEX "VideoAssetSourceVersion_videoId_createdAt_idx"
  ON "VideoAssetSourceVersion"("videoId", "createdAt");

ALTER TABLE "VideoAssetSourceVersion"
  ADD CONSTRAINT "VideoAssetSourceVersion_assetId_videoId_fkey"
  FOREIGN KEY ("assetId", "videoId")
  REFERENCES "VideoAsset"("id", "videoId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoAssetSourceVersion"
  ADD CONSTRAINT "VideoAssetSourceVersion_uploadIntentId_fkey"
  FOREIGN KEY ("uploadIntentId")
  REFERENCES "UploadIntent"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "VideoRenditionVersion" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "sourceVersionId" TEXT NOT NULL,
  "sourceSha256" CHAR(64) NOT NULL,
  "profileKey" VARCHAR(64) NOT NULL,
  "revision" INTEGER NOT NULL,
  "storageObjectKey" VARCHAR(512) NOT NULL,
  "storageObjectVersion" VARCHAR(512) NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "fileSizeBytes" BIGINT NOT NULL,
  "mimeType" VARCHAR(127) NOT NULL,
  "durationSeconds" INTEGER,
  "widthPixels" INTEGER,
  "heightPixels" INTEGER,
  "codec" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoRenditionVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VideoRenditionVersion_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "VideoRenditionVersion_source_sha256_check" CHECK ("sourceSha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "VideoRenditionVersion_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "VideoRenditionVersion_size_positive" CHECK ("fileSizeBytes" > 0),
  CONSTRAINT "VideoRenditionVersion_required_text_check" CHECK (
    "profileKey" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND length(btrim("storageObjectKey")) > 0
    AND length(btrim("storageObjectVersion")) > 0
    AND length(btrim("mimeType")) > 0
    AND ("codec" IS NULL OR length(btrim("codec")) > 0)
  ),
  CONSTRAINT "VideoRenditionVersion_dimensions_check" CHECK (
    ("durationSeconds" IS NULL OR "durationSeconds" > 0)
    AND ("widthPixels" IS NULL OR "widthPixels" > 0)
    AND ("heightPixels" IS NULL OR "heightPixels" > 0)
  )
);

CREATE UNIQUE INDEX "VideoRenditionVersion_sourceVersionId_profileKey_revision_key"
  ON "VideoRenditionVersion"("sourceVersionId", "profileKey", "revision");
CREATE UNIQUE INDEX "VideoRenditionVersion_storageObjectKey_storageObjectVersion_key"
  ON "VideoRenditionVersion"("storageObjectKey", "storageObjectVersion");
CREATE INDEX "VideoRenditionVersion_assetId_sourceVersionId_profileKey_idx"
  ON "VideoRenditionVersion"("assetId", "sourceVersionId", "profileKey");

ALTER TABLE "VideoRenditionVersion"
  ADD CONSTRAINT "VideoRenditionVersion_assetId_videoId_fkey"
  FOREIGN KEY ("assetId", "videoId")
  REFERENCES "VideoAsset"("id", "videoId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoRenditionVersion"
  ADD CONSTRAINT "VideoRenditionVersion_source_binding_fkey"
  FOREIGN KEY ("sourceVersionId", "assetId", "videoId", "sourceSha256")
  REFERENCES "VideoAssetSourceVersion"("id", "assetId", "videoId", "sourceSha256")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- A source version can be appended only from the exact completed UploadIntent and
-- exact current VideoAsset source snapshot that the upload verifier recorded.
CREATE FUNCTION "enforce_video_asset_source_version_insert"()
RETURNS TRIGGER AS $$
DECLARE
  intent_row "UploadIntent"%ROWTYPE;
  asset_row "VideoAsset"%ROWTYPE;
  expected_version INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('nexafilm-asset-source-version:' || NEW."assetId"));

  SELECT * INTO asset_row
    FROM "VideoAsset"
   WHERE "id" = NEW."assetId" AND "videoId" = NEW."videoId"
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source version asset/video binding does not exist' USING ERRCODE = '23503';
  END IF;

  SELECT * INTO intent_row
    FROM "UploadIntent"
   WHERE "id" = NEW."uploadIntentId"
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source version requires a persisted UploadIntent' USING ERRCODE = '23503';
  END IF;

  IF intent_row."state" <> 'COMPLETED'
     OR intent_row."sourceSha256" IS NULL
     OR intent_row."objectVersion" IS NULL
     OR intent_row."verifiedBytes" IS NULL
     OR intent_row."verifiedAt" IS NULL
     OR intent_row."completedAt" IS NULL
     OR intent_row."verifiedBytes" <> intent_row."declaredBytes"
     OR intent_row."videoId" IS DISTINCT FROM NEW."videoId"
     OR intent_row."storageObjectKey" IS DISTINCT FROM NEW."sourceObjectKey"
     OR intent_row."objectVersion" IS DISTINCT FROM NEW."sourceObjectVersion"
     OR intent_row."sourceSha256" IS DISTINCT FROM NEW."sourceSha256"
     OR intent_row."declaredBytes" IS DISTINCT FROM NEW."sourceFileSizeBytes"
     OR intent_row."declaredMimeType" IS DISTINCT FROM NEW."sourceMimeType" THEN
    RAISE EXCEPTION 'Source version does not match a fully verified completed UploadIntent' USING ERRCODE = '23514';
  END IF;

  IF asset_row."storageObjectKey" IS DISTINCT FROM intent_row."storageObjectKey"
     OR asset_row."sourceSha256" IS DISTINCT FROM intent_row."sourceSha256"
     OR asset_row."fileSizeBytes" IS DISTINCT FROM intent_row."verifiedBytes"
     OR asset_row."mimeType" IS DISTINCT FROM intent_row."declaredMimeType" THEN
    RAISE EXCEPTION 'VideoAsset does not match the verified UploadIntent source snapshot' USING ERRCODE = '23514';
  END IF;

  IF NEW."durationSeconds" IS DISTINCT FROM asset_row."durationSeconds"
     OR NEW."widthPixels" IS DISTINCT FROM asset_row."widthPixels"
     OR NEW."heightPixels" IS DISTINCT FROM asset_row."heightPixels" THEN
    RAISE EXCEPTION 'Source metadata must be copied from the current VideoAsset snapshot' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(MAX("version"), 0) + 1
    INTO expected_version
    FROM "VideoAssetSourceVersion"
   WHERE "assetId" = NEW."assetId";
  IF NEW."version" <> expected_version THEN
    RAISE EXCEPTION 'Source version must append the next contiguous asset version' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "VideoAssetSourceVersion_insert_guard"
BEFORE INSERT ON "VideoAssetSourceVersion"
FOR EACH ROW EXECUTE FUNCTION "enforce_video_asset_source_version_insert"();

-- A rendition version is pinned to the exact source ID + asset + video + source hash.
-- Revisions are append-only and sequential within one source/profile chain.
CREATE FUNCTION "enforce_video_rendition_version_insert"()
RETURNS TRIGGER AS $$
DECLARE
  source_row "VideoAssetSourceVersion"%ROWTYPE;
  expected_revision INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(
    'nexafilm-rendition-version:' || NEW."sourceVersionId" || ':' || NEW."profileKey"
  ));

  SELECT * INTO source_row
    FROM "VideoAssetSourceVersion"
   WHERE "id" = NEW."sourceVersionId"
   FOR SHARE;
  IF NOT FOUND
     OR source_row."assetId" IS DISTINCT FROM NEW."assetId"
     OR source_row."videoId" IS DISTINCT FROM NEW."videoId"
     OR source_row."sourceSha256" IS DISTINCT FROM NEW."sourceSha256" THEN
    RAISE EXCEPTION 'Rendition must remain bound to its exact source asset/video/hash version' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(MAX("revision"), 0) + 1
    INTO expected_revision
    FROM "VideoRenditionVersion"
   WHERE "sourceVersionId" = NEW."sourceVersionId"
     AND "profileKey" = NEW."profileKey";
  IF NEW."revision" <> expected_revision THEN
    RAISE EXCEPTION 'Rendition revision must append the next contiguous source/profile revision' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "VideoRenditionVersion_insert_guard"
BEFORE INSERT ON "VideoRenditionVersion"
FOR EACH ROW EXECUTE FUNCTION "enforce_video_rendition_version_insert"();

-- UPDATE, DELETE and TRUNCATE are all rejected: lineage is append-only.
CREATE FUNCTION "reject_video_asset_lineage_row_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Asset source and rendition version history is immutable' USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "VideoAssetSourceVersion_append_only"
BEFORE UPDATE OR DELETE ON "VideoAssetSourceVersion"
FOR EACH ROW EXECUTE FUNCTION "reject_video_asset_lineage_row_mutation"();
CREATE TRIGGER "VideoRenditionVersion_append_only"
BEFORE UPDATE OR DELETE ON "VideoRenditionVersion"
FOR EACH ROW EXECUTE FUNCTION "reject_video_asset_lineage_row_mutation"();

CREATE FUNCTION "reject_video_asset_lineage_truncate"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Asset source and rendition version history cannot be truncated' USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "VideoAssetSourceVersion_no_truncate"
BEFORE TRUNCATE ON "VideoAssetSourceVersion"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_video_asset_lineage_truncate"();
CREATE TRIGGER "VideoRenditionVersion_no_truncate"
BEFORE TRUNCATE ON "VideoRenditionVersion"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_video_asset_lineage_truncate"();
