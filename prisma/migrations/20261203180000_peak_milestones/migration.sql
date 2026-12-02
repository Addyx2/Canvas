-- idempotent: safe to re-run
-- Peak Milestones: moments in a carer's working life, kept once each.
ALTER TYPE "PeakEntryKind" ADD VALUE IF NOT EXISTS 'MILESTONE';
ALTER TABLE "PeakMember" ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "PeakMilestone" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "achievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PeakMilestone_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PeakMilestone_memberId_key_key" ON "PeakMilestone"("memberId", "key");

DO $$ BEGIN
  ALTER TABLE "PeakMilestone" ADD CONSTRAINT "PeakMilestone_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "PeakMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
