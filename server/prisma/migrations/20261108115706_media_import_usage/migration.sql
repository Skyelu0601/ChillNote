BEGIN;
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "AIUsage" ADD COLUMN     "mediaImportId" TEXT;

-- CreateTable
CREATE TABLE "MediaImportUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "requestId" TEXT,
    "feature" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'unknown',
    "transport" TEXT,
    "inputMimeType" TEXT,
    "status" TEXT NOT NULL,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaImportUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaImportUsage_createdAt_method_idx" ON "MediaImportUsage"("createdAt", "method");

-- CreateIndex
CREATE INDEX "MediaImportUsage_userId_createdAt_idx" ON "MediaImportUsage"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "MediaImportUsage_requestId_idx" ON "MediaImportUsage"("requestId");

-- CreateIndex
CREATE INDEX "AIUsage_mediaImportId_idx" ON "AIUsage"("mediaImportId");

-- AddForeignKey
ALTER TABLE "AIUsage" ADD CONSTRAINT "AIUsage_mediaImportId_fkey" FOREIGN KEY ("mediaImportId") REFERENCES "MediaImportUsage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaImportUsage" ADD CONSTRAINT "MediaImportUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Private operator telemetry: no direct access from either mobile client.
ALTER TABLE "MediaImportUsage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MediaImportUsage" FROM PUBLIC, anon, authenticated;
COMMIT;

