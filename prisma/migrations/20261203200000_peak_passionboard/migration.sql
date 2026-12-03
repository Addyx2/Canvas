-- idempotent: safe to re-run
-- Passionboard: goals, and the shift pick-ups some goals count.
CREATE TABLE IF NOT EXISTS "PeakPickup" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "pickedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PeakPickup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PeakGoal" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PeakGoal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PeakPickup_installationId_pickedAt_idx" ON "PeakPickup"("installationId", "pickedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "PeakPickup_installationId_shiftId_key" ON "PeakPickup"("installationId", "shiftId");
CREATE INDEX IF NOT EXISTS "PeakGoal_installationId_active_idx" ON "PeakGoal"("installationId", "active");

DO $$ BEGIN
  ALTER TABLE "PeakPickup" ADD CONSTRAINT "PeakPickup_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "PeakMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
