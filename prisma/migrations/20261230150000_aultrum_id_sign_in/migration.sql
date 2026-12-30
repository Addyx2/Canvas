-- idempotent: safe to re-run
-- The Aultrum ID each person signs in with, once they've linked it.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "aultrumSub" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_aultrumSub_key" ON "User"("aultrumSub");
