-- idempotent: safe to re-run
-- Cashback provider connection (provider-neutral): providers, carers' card links, store references.
ALTER TABLE "CashbackPartner" ADD COLUMN IF NOT EXISTS "merchantRef" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "CashbackPartner_merchantRef_key" ON "CashbackPartner"("merchantRef");

CREATE TABLE IF NOT EXISTS "CashbackProvider" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "linkUrl" TEXT NOT NULL,
    "signingSecret" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashbackProvider_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CashbackLink" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "last4" TEXT,
    "linkedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashbackLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CashbackLink_ref_key" ON "CashbackLink"("ref");
CREATE INDEX IF NOT EXISTS "CashbackLink_memberId_idx" ON "CashbackLink"("memberId");

DO $$ BEGIN
  ALTER TABLE "CashbackLink" ADD CONSTRAINT "CashbackLink_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "CashbackProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CashbackLink" ADD CONSTRAINT "CashbackLink_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "PeakMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
