BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "VoiceCreditReceipt" (
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "cost" INTEGER NOT NULL CHECK ("cost" >= 0),
  "state" TEXT NOT NULL CHECK ("state" IN ('ready','processing','done')),
  "lease" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "replay" BYTEA,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("userId","key"),
  CHECK (("state" = 'processing') = ("lease" IS NOT NULL AND "leaseUntil" IS NOT NULL))
);
CREATE INDEX "VoiceCreditReceipt_state_updatedAt_idx" ON "VoiceCreditReceipt"("state","updatedAt");
ALTER TABLE "VoiceCreditReceipt" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "VoiceCreditReceipt" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "VoiceCreditReceipt" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "VoiceCreditReceipt" FROM authenticated;
  END IF;
END $$;
COMMIT;
