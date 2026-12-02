-- idempotent: safe to re-run
-- Peak Gems: a new reward kind, with what it is, who sponsors it and its value.
ALTER TYPE "PeakRewardKind" ADD VALUE IF NOT EXISTS 'GEM';
ALTER TABLE "PeakReward" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "PeakReward" ADD COLUMN IF NOT EXISTS "sponsor" TEXT;
ALTER TABLE "PeakReward" ADD COLUMN IF NOT EXISTS "valuePence" INTEGER;
ALTER TABLE "PeakRedemption" ADD COLUMN IF NOT EXISTS "valuePence" INTEGER;
