-- idempotent: safe to re-run
-- Gateway's phone calls: who is on each one, and what is being said while Gateway talks.
CREATE TABLE IF NOT EXISTS "GatewayCall" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OFFICE',
    "sessionId" TEXT,
    "holder" TEXT,
    "relay" TEXT,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "callerMs" INTEGER NOT NULL DEFAULT 0,
    "gatewayMs" INTEGER NOT NULL DEFAULT 0,
    "handled" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "next" TEXT,
    "warned" BOOLEAN NOT NULL DEFAULT false,
    "officeMissed" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    CONSTRAINT "GatewayCall_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GatewayCall_conversationId_key" ON "GatewayCall"("conversationId");
CREATE UNIQUE INDEX IF NOT EXISTS "GatewayCall_sessionId_key" ON "GatewayCall"("sessionId");
CREATE INDEX IF NOT EXISTS "GatewayCall_status_createdAt_idx" ON "GatewayCall"("status", "createdAt");

DO $$ BEGIN
  ALTER TABLE "GatewayCall" ADD CONSTRAINT "GatewayCall_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "GatewayConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
