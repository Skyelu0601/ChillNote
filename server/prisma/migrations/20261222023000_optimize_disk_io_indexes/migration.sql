-- Targeted indexes to eliminate full table scans and disk sort spills
-- observed in production pg_stat_statements / postgres_logs.
-- Uses regular CREATE INDEX IF NOT EXISTS (not CONCURRENTLY) because
-- Prisma runs each migration file inside a transaction.

CREATE INDEX IF NOT EXISTS "HardDeleteTombstone_entityType_entityId_idx"
  ON "HardDeleteTombstone"("entityType", "entityId");

CREATE INDEX IF NOT EXISTS "Note_userId_serverUpdatedAt_idx"
  ON "Note"("userId", "serverUpdatedAt");

CREATE INDEX IF NOT EXISTS "LinkImportJob_userId_updatedAt_idx"
  ON "LinkImportJob"("userId", "updatedAt");

CREATE INDEX IF NOT EXISTS "RevenueCatEntitlement_entitlementId_store_expiresAt_idx"
  ON "RevenueCatEntitlement"("entitlementId", "store", "expiresAt");

-- Partial index for the periodic stuck-import recovery sweep.
CREATE INDEX IF NOT EXISTS "Note_active_import_updatedAt_idx"
  ON "Note"("updatedAt")
  WHERE "deletedAt" IS NULL AND "importStatus" IN ('queued', 'processing');

-- Partial indexes for the processing-lease expiry branch of delivery claim queries.
CREATE INDEX IF NOT EXISTS "EmailDelivery_processing_updatedAt_idx"
  ON "EmailDelivery"("updatedAt")
  WHERE "status" = 'processing';

CREATE INDEX IF NOT EXISTS "NotificationDelivery_processing_updatedAt_idx"
  ON "NotificationDelivery"("updatedAt")
  WHERE "status" = 'processing';
