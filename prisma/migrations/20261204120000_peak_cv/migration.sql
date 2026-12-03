-- idempotent: safe to re-run
-- Peak CV (D51): the carer's choices about their CV; the CV itself is worked out when shown.
CREATE TABLE IF NOT EXISTS "PeakCv" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "headline" TEXT NOT NULL DEFAULT '',
    "hidden" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "shareToken" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PeakCv_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PeakCv_owner_key" ON "PeakCv"("owner");
CREATE UNIQUE INDEX IF NOT EXISTS "PeakCv_shareToken_key" ON "PeakCv"("shareToken");
CREATE INDEX IF NOT EXISTS "PeakCv_memberId_idx" ON "PeakCv"("memberId");

DO $$ BEGIN
  ALTER TABLE "PeakCv" ADD CONSTRAINT "PeakCv_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "PeakMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
