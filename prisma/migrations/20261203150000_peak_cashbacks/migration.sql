-- idempotent: safe to re-run
-- Peak Cashbacks: partner stores with a flat rate, and the cashback each purchase earns.
DO $$ BEGIN
  CREATE TYPE "CashbackStatus" AS ENUM ('PENDING', 'CONFIRMED', 'PAID', 'REVERSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "CashbackPartner" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'shopping',
    "rateBps" INTEGER NOT NULL,
    "url" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CashbackPartner_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CashbackEarning" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "spendPence" INTEGER NOT NULL,
    "cashbackPence" INTEGER NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL,
    "status" "CashbackStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CashbackEarning_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CashbackEarning_reference_key" ON "CashbackEarning"("reference");
CREATE INDEX IF NOT EXISTS "CashbackEarning_memberId_idx" ON "CashbackEarning"("memberId");

DO $$ BEGIN
  ALTER TABLE "CashbackEarning" ADD CONSTRAINT "CashbackEarning_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "CashbackPartner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CashbackEarning" ADD CONSTRAINT "CashbackEarning_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "PeakMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
