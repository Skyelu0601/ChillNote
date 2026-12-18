-- AlterTable
ALTER TABLE "FollowedChannel" ADD COLUMN     "feedEtag" TEXT,
ADD COLUMN     "feedLastModified" TEXT,
ADD COLUMN     "consecutiveFailures" INTEGER NOT NULL DEFAULT 0;
