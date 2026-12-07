-- Phase 4.9.8.7: project-wide Preview UploadIntent quota reservations.
CREATE TYPE "UploadIntentStatus" AS ENUM (
  'ACTIVE',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'EXPIRED'
);

CREATE TABLE "PreviewUploadQuota" (
  "id" TEXT NOT NULL,
  "activeIntentCount" INTEGER NOT NULL DEFAULT 0,
  "liveBytesReserved" BIGINT NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PreviewUploadQuota_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PreviewUploadQuota_singleton_check" CHECK ("id" = 'preview'),
  CONSTRAINT "PreviewUploadQuota_active_nonnegative_check" CHECK ("activeIntentCount" >= 0),
  CONSTRAINT "PreviewUploadQuota_live_bytes_nonnegative_check" CHECK ("liveBytesReserved" >= 0)
);

INSERT INTO "PreviewUploadQuota" ("id", "activeIntentCount", "liveBytesReserved", "updatedAt")
VALUES ('preview', 0, 0, CURRENT_TIMESTAMP);

CREATE TABLE "PreviewUploadMonth" (
  "monthKey" TEXT NOT NULL,
  "intentCount" INTEGER NOT NULL DEFAULT 0,
  "intakeBytes" BIGINT NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PreviewUploadMonth_pkey" PRIMARY KEY ("monthKey"),
  CONSTRAINT "PreviewUploadMonth_intent_nonnegative_check" CHECK ("intentCount" >= 0),
  CONSTRAINT "PreviewUploadMonth_intake_nonnegative_check" CHECK ("intakeBytes" >= 0)
);

CREATE TABLE "UploadIntent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" "UploadIntentStatus" NOT NULL DEFAULT 'ACTIVE',
  "expectedBytes" BIGINT NOT NULL,
  "transferredBytes" BIGINT NOT NULL DEFAULT 0,
  "monthKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "UploadIntent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UploadIntent_expected_bytes_positive_check" CHECK ("expectedBytes" > 0),
  CONSTRAINT "UploadIntent_transferred_bytes_range_check" CHECK ("transferredBytes" >= 0 AND "transferredBytes" <= "expectedBytes")
);

CREATE INDEX "UploadIntent_userId_createdAt_idx" ON "UploadIntent"("userId", "createdAt");
CREATE INDEX "UploadIntent_status_createdAt_idx" ON "UploadIntent"("status", "createdAt");
CREATE INDEX "UploadIntent_monthKey_idx" ON "UploadIntent"("monthKey");

ALTER TABLE "UploadIntent"
  ADD CONSTRAINT "UploadIntent_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
