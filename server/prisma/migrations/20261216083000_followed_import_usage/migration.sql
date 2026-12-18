CREATE TABLE "FollowedImportUsage" (
    "noteId" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "queuedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "FollowedImportUsage_userId_queuedAt_idx" ON "FollowedImportUsage"("userId", "queuedAt");
REVOKE ALL ON TABLE "FollowedImportUsage" FROM PUBLIC, anon, authenticated;

-- Keep existing charges even if a legacy item no longer has an associated note.
INSERT INTO "FollowedImportUsage" ("noteId", "userId", "queuedAt")
SELECT COALESCE("noteId", 'legacy:' || "id"), "userId", "queuedAt"
FROM "FollowedChannelItem" WHERE "queuedAt" IS NOT NULL;
