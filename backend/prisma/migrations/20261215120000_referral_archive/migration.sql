-- Archived referrals (2026-12-15): old jobs that never got an amount, set aside
-- in one click so the "no amount" queue starts again from zero. Kept, not
-- deleted — the driver's own «orders from the site/admin» counts still include
-- them; only the admin's work lists and totals leave them out.
ALTER TABLE "DispatchReferral" ADD COLUMN "archivedAt" TIMESTAMP(3);
