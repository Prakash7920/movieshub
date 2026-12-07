-- Phase 4.9.8.9: inactivity leases and durable UploadIntent progress checkpoints.
ALTER TABLE "UploadIntent"
  ADD COLUMN "leaseExpiresAt" TIMESTAMP(3);

-- Preserve ACTIVE rows as recoverable leases based on their original creation
-- time; terminal rows receive a harmless timestamp because they are not reaped.
UPDATE "UploadIntent"
SET "leaseExpiresAt" = CASE
  WHEN "status" = 'ACTIVE'
    THEN "createdAt" + INTERVAL '15 minutes'
  ELSE COALESCE("completedAt", "updatedAt")
END;

ALTER TABLE "UploadIntent"
  ALTER COLUMN "leaseExpiresAt" SET NOT NULL;

CREATE INDEX "UploadIntent_status_leaseExpiresAt_idx"
  ON "UploadIntent"("status", "leaseExpiresAt");
