-- idempotent: safe to re-run
-- Peak step 3: co-worker recognition is its own kind of ledger entry.
ALTER TYPE "PeakEntryKind" ADD VALUE IF NOT EXISTS 'RECOGNITION';
