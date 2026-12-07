-- Phase 3.4.2: UploadIntent, part-plan, quota ledger, account usage and outbox persistence.
-- This migration creates persistence only. It does not enable an upload route or storage capability.

CREATE TYPE "UploadIntentState" AS ENUM ('RESERVED', 'ISSUED', 'RECEIVED', 'VERIFYING', 'QUEUED', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED', 'FAILED');
CREATE TYPE "UploadPartStatus" AS ENUM ('PLANNED', 'OBSERVED', 'VERIFIED', 'REJECTED');
CREATE TYPE "UploadQuotaReservationState" AS ENUM ('RESERVED', 'COMMITTED', 'RELEASED');
CREATE TYPE "OutboxEventState" AS ENUM ('PENDING', 'CLAIMED', 'PUBLISHED', 'DEAD');

CREATE TABLE "UploadIntent" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "idempotencyKeyHash" CHAR(64) NOT NULL,
    "requestFingerprint" CHAR(64) NOT NULL,
    "storageObjectKey" VARCHAR(512) NOT NULL,
    "declaredBytes" BIGINT NOT NULL,
    "declaredMimeType" VARCHAR(127) NOT NULL,
    "displayFilename" VARCHAR(255) NOT NULL,
    "policyVersion" VARCHAR(64) NOT NULL,
    "state" "UploadIntentState" NOT NULL DEFAULT 'RESERVED',
    "providerUploadId" VARCHAR(512),
    "expectedPartCount" INTEGER NOT NULL,
    "verifiedBytes" BIGINT,
    "sourceSha256" CHAR(64),
    "objectVersion" VARCHAR(512),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "capabilityExpiresAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "failureCode" VARCHAR(64),
    "receivedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "queuedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UploadIntent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UploadIntent_positive_declared_bytes" CHECK ("declaredBytes" > 0),
    CONSTRAINT "UploadIntent_positive_part_count" CHECK ("expectedPartCount" > 0),
    CONSTRAINT "UploadIntent_nonnegative_attempt_count" CHECK ("attemptCount" >= 0),
    CONSTRAINT "UploadIntent_nonnegative_verified_bytes" CHECK ("verifiedBytes" IS NULL OR "verifiedBytes" >= 0)
);

CREATE TABLE "UploadPartPlan" (
    "id" TEXT NOT NULL,
    "uploadIntentId" TEXT NOT NULL,
    "partNumber" INTEGER NOT NULL,
    "expectedBytes" BIGINT NOT NULL,
    "expectedChecksum" CHAR(64),
    "observedBytes" BIGINT,
    "observedChecksum" CHAR(64),
    "providerEtag" VARCHAR(512),
    "status" "UploadPartStatus" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UploadPartPlan_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UploadPartPlan_positive_part_number" CHECK ("partNumber" > 0),
    CONSTRAINT "UploadPartPlan_positive_expected_bytes" CHECK ("expectedBytes" > 0),
    CONSTRAINT "UploadPartPlan_nonnegative_observed_bytes" CHECK ("observedBytes" IS NULL OR "observedBytes" >= 0),
    CONSTRAINT "UploadPartPlan_observed_status_requires_size" CHECK ("status" NOT IN ('OBSERVED', 'VERIFIED') OR "observedBytes" IS NOT NULL)
);

CREATE TABLE "UploadQuotaWindow" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "maxBytes" BIGINT NOT NULL,
    "reservedBytes" BIGINT NOT NULL DEFAULT 0,
    "committedBytes" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UploadQuotaWindow_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UploadQuotaWindow_valid_window" CHECK ("windowEnd" > "windowStart"),
    CONSTRAINT "UploadQuotaWindow_nonnegative_max_bytes" CHECK ("maxBytes" >= 0),
    CONSTRAINT "UploadQuotaWindow_nonnegative_counters" CHECK ("reservedBytes" >= 0 AND "committedBytes" >= 0),
    CONSTRAINT "UploadQuotaWindow_within_max_bytes" CHECK ("reservedBytes" + "committedBytes" <= "maxBytes")
);

CREATE TABLE "UploadQuotaReservation" (
    "id" TEXT NOT NULL,
    "uploadIntentId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "quotaWindowId" TEXT NOT NULL,
    "reservedBytes" BIGINT NOT NULL,
    "verifiedBytes" BIGINT,
    "state" "UploadQuotaReservationState" NOT NULL DEFAULT 'RESERVED',
    "committedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UploadQuotaReservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UploadQuotaReservation_positive_reserved_bytes" CHECK ("reservedBytes" > 0),
    CONSTRAINT "UploadQuotaReservation_nonnegative_verified_bytes" CHECK ("verifiedBytes" IS NULL OR "verifiedBytes" >= 0),
    CONSTRAINT "UploadQuotaReservation_terminal_timestamps" CHECK (
      ("state" = 'RESERVED' AND "committedAt" IS NULL AND "releasedAt" IS NULL AND "verifiedBytes" IS NULL)
      OR ("state" = 'COMMITTED' AND "committedAt" IS NOT NULL AND "releasedAt" IS NULL AND "verifiedBytes" IS NOT NULL)
      OR ("state" = 'RELEASED' AND "releasedAt" IS NOT NULL AND "committedAt" IS NULL)
    )
);

CREATE TABLE "UploadAccountUsage" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "activeIntentCount" INTEGER NOT NULL DEFAULT 0,
    "activeTransferCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UploadAccountUsage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UploadAccountUsage_nonnegative_counts" CHECK ("activeIntentCount" >= 0 AND "activeTransferCount" >= 0),
    CONSTRAINT "UploadAccountUsage_transfer_not_above_intents" CHECK ("activeTransferCount" <= "activeIntentCount")
);

CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "aggregateType" VARCHAR(64) NOT NULL,
    "aggregateId" VARCHAR(128) NOT NULL,
    "eventType" VARCHAR(100) NOT NULL,
    "eventVersion" INTEGER NOT NULL DEFAULT 1,
    "dedupeKey" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "state" "OutboxEventState" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" VARCHAR(128),
    "publishedAt" TIMESTAMP(3),
    "lastErrorCode" VARCHAR(128),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OutboxEvent_positive_version" CHECK ("eventVersion" > 0),
    CONSTRAINT "OutboxEvent_nonnegative_attempt_count" CHECK ("attemptCount" >= 0),
    CONSTRAINT "OutboxEvent_state_lock_consistency" CHECK (
      ("state" = 'PENDING' AND "lockedAt" IS NULL AND "lockedBy" IS NULL AND "publishedAt" IS NULL)
      OR ("state" = 'CLAIMED' AND "lockedAt" IS NOT NULL AND "lockedBy" IS NOT NULL AND "publishedAt" IS NULL)
      OR ("state" = 'PUBLISHED' AND "lockedAt" IS NULL AND "lockedBy" IS NULL AND "publishedAt" IS NOT NULL)
      OR ("state" = 'DEAD' AND "lockedAt" IS NULL AND "lockedBy" IS NULL AND "publishedAt" IS NULL)
    )
);

CREATE UNIQUE INDEX "Channel_id_ownerUserId_key" ON "Channel"("id", "ownerUserId");
CREATE UNIQUE INDEX "Video_id_channelId_key" ON "Video"("id", "channelId");
CREATE UNIQUE INDEX "UploadIntent_id_ownerUserId_key" ON "UploadIntent"("id", "ownerUserId");
CREATE UNIQUE INDEX "UploadQuotaWindow_id_ownerUserId_key" ON "UploadQuotaWindow"("id", "ownerUserId");
CREATE UNIQUE INDEX "UploadIntent_storageObjectKey_key" ON "UploadIntent"("storageObjectKey");
CREATE UNIQUE INDEX "UploadIntent_providerUploadId_key" ON "UploadIntent"("providerUploadId");
CREATE INDEX "UploadIntent_state_expiresAt_idx" ON "UploadIntent"("state", "expiresAt");
CREATE INDEX "UploadIntent_ownerUserId_createdAt_idx" ON "UploadIntent"("ownerUserId", "createdAt");
CREATE INDEX "UploadIntent_channelId_state_idx" ON "UploadIntent"("channelId", "state");
CREATE INDEX "UploadIntent_videoId_createdAt_idx" ON "UploadIntent"("videoId", "createdAt");
CREATE UNIQUE INDEX "UploadIntent_ownerUserId_idempotencyKeyHash_key" ON "UploadIntent"("ownerUserId", "idempotencyKeyHash");
CREATE INDEX "UploadPartPlan_uploadIntentId_status_idx" ON "UploadPartPlan"("uploadIntentId", "status");
CREATE UNIQUE INDEX "UploadPartPlan_uploadIntentId_partNumber_key" ON "UploadPartPlan"("uploadIntentId", "partNumber");
CREATE INDEX "UploadQuotaWindow_ownerUserId_windowEnd_idx" ON "UploadQuotaWindow"("ownerUserId", "windowEnd");
CREATE UNIQUE INDEX "UploadQuotaWindow_ownerUserId_windowStart_key" ON "UploadQuotaWindow"("ownerUserId", "windowStart");
CREATE UNIQUE INDEX "UploadQuotaReservation_uploadIntentId_ownerUserId_key" ON "UploadQuotaReservation"("uploadIntentId", "ownerUserId");
CREATE INDEX "UploadQuotaReservation_ownerUserId_state_idx" ON "UploadQuotaReservation"("ownerUserId", "state");
CREATE INDEX "UploadQuotaReservation_quotaWindowId_state_idx" ON "UploadQuotaReservation"("quotaWindowId", "state");
CREATE UNIQUE INDEX "UploadAccountUsage_ownerUserId_key" ON "UploadAccountUsage"("ownerUserId");
CREATE UNIQUE INDEX "OutboxEvent_dedupeKey_key" ON "OutboxEvent"("dedupeKey");
CREATE INDEX "OutboxEvent_state_availableAt_idx" ON "OutboxEvent"("state", "availableAt");
CREATE INDEX "OutboxEvent_state_lockedAt_idx" ON "OutboxEvent"("state", "lockedAt");
CREATE UNIQUE INDEX "OutboxEvent_aggregateType_aggregateId_eventType_eventVersio_key" ON "OutboxEvent"("aggregateType", "aggregateId", "eventType", "eventVersion");

ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_channelId_ownerUserId_fkey" FOREIGN KEY ("channelId", "ownerUserId") REFERENCES "Channel"("id", "ownerUserId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_videoId_channelId_fkey" FOREIGN KEY ("videoId", "channelId") REFERENCES "Video"("id", "channelId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadPartPlan" ADD CONSTRAINT "UploadPartPlan_uploadIntentId_fkey" FOREIGN KEY ("uploadIntentId") REFERENCES "UploadIntent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UploadQuotaWindow" ADD CONSTRAINT "UploadQuotaWindow_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadQuotaReservation" ADD CONSTRAINT "UploadQuotaReservation_uploadIntentId_ownerUserId_fkey" FOREIGN KEY ("uploadIntentId", "ownerUserId") REFERENCES "UploadIntent"("id", "ownerUserId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadQuotaReservation" ADD CONSTRAINT "UploadQuotaReservation_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadQuotaReservation" ADD CONSTRAINT "UploadQuotaReservation_quotaWindowId_ownerUserId_fkey" FOREIGN KEY ("quotaWindowId", "ownerUserId") REFERENCES "UploadQuotaWindow"("id", "ownerUserId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UploadAccountUsage" ADD CONSTRAINT "UploadAccountUsage_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
