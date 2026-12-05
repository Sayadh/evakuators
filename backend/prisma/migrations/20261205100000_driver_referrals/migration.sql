-- A job another driver handed to us: who sent it, and their share of the commission.
ALTER TYPE "ReferralSource" ADD VALUE 'DRIVER';

ALTER TABLE "DispatchReferral"
  ADD COLUMN "referrerTowTruckId" INTEGER,
  ADD COLUMN "referrerShare" INTEGER,
  ADD COLUMN "referrerSharePaidAt" TIMESTAMP(3);

ALTER TABLE "DispatchReferral"
  ADD CONSTRAINT "DispatchReferral_referrerTowTruckId_fkey"
    FOREIGN KEY ("referrerTowTruckId") REFERENCES "TowTruck"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  -- Nobody refers a job to themselves; a share exists only with a commission and is settled only once owed.
  ADD CONSTRAINT "DispatchReferral_referrer_check"
    CHECK ("referrerTowTruckId" IS NULL OR "referrerTowTruckId" <> "towTruckId"),
  ADD CONSTRAINT "DispatchReferral_share_check"
    CHECK (("referrerShare" IS NULL OR "commission" IS NOT NULL) AND ("referrerSharePaidAt" IS NULL OR "referrerShare" IS NOT NULL));

CREATE INDEX "DispatchReferral_referrerTowTruckId_createdAt_idx"
  ON "DispatchReferral"("referrerTowTruckId", "createdAt");
