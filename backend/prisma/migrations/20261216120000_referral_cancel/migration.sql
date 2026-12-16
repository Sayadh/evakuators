-- Cancelled referrals (2026-12-16): a job logged by mistake (wrong driver,
-- the customer called it off). Kept for the record, but out of EVERYTHING —
-- admin lists, totals, balances, the report and each driver's own counts —
-- unlike `archivedAt`, which only clears the admin's work queue.
ALTER TABLE "DispatchReferral" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "DispatchReferral" ADD COLUMN "cancelledByUserId" INTEGER;
