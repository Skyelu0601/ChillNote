-- CreateTable
CREATE TABLE "FollowedChannelItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelKey" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "noteId" TEXT,
    "queuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "position" INTEGER NOT NULL,

    CONSTRAINT "FollowedChannelItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FollowedChannelItem_noteId_key" ON "FollowedChannelItem"("noteId");

-- CreateIndex
CREATE INDEX "FollowedChannelItem_userId_queuedAt_idx" ON "FollowedChannelItem"("userId", "queuedAt");

-- CreateIndex
CREATE INDEX "FollowedChannelItem_userId_channelKey_status_createdAt_posi_idx" ON "FollowedChannelItem"("userId", "channelKey", "status", "createdAt", "position");

-- CreateIndex
CREATE UNIQUE INDEX "FollowedChannelItem_userId_channelKey_itemKey_key" ON "FollowedChannelItem"("userId", "channelKey", "itemKey");

-- AddForeignKey
ALTER TABLE "FollowedChannelItem" ADD CONSTRAINT "FollowedChannelItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

REVOKE ALL ON TABLE "FollowedChannelItem", "FollowedChannel" FROM PUBLIC, anon, authenticated;
