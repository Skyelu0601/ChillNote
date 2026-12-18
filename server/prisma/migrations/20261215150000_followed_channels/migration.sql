-- CreateTable
CREATE TABLE "FollowedChannel" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "channelKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "authorName" TEXT,
    "feedUrl" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "artworkUrl" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "contentLocale" TEXT NOT NULL DEFAULT 'en',
    "lastSeenItemKey" TEXT,
    "lastSeenItemTitle" TEXT,
    "lastSeenPublishedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "lastImportedAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowedChannel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FollowedChannel_userId_channelKey_key" ON "FollowedChannel"("userId", "channelKey");

-- CreateIndex
CREATE INDEX "FollowedChannel_enabled_lastCheckedAt_idx" ON "FollowedChannel"("enabled", "lastCheckedAt");

-- CreateIndex
CREATE INDEX "FollowedChannel_userId_createdAt_idx" ON "FollowedChannel"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "FollowedChannel" ADD CONSTRAINT "FollowedChannel_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
