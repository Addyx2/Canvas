-- idempotent: safe to re-run
-- Chorals move with the carer (Flowstate D48): link Peak members by Aultrum ID,
-- only from systems Aultrum trusts to send it.
ALTER TABLE "Platform" ADD COLUMN IF NOT EXISTS "sharesAultrumId" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PeakMember" ADD COLUMN IF NOT EXISTS "aultrumId" TEXT;
CREATE INDEX IF NOT EXISTS "PeakMember_aultrumId_idx" ON "PeakMember"("aultrumId");
