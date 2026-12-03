-- A referral now records where the job came from, what it was worth and the
-- commission owed on it. Existing rows become ADMIN referrals with no amount.
CREATE TYPE "ReferralSource" AS ENUM ('SITE', 'ADMIN');

ALTER TABLE "DispatchReferral"
  ADD COLUMN "source" "ReferralSource" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "orderAmount" INTEGER,
  ADD COLUMN "commission" INTEGER,
  ADD COLUMN "commissionPaidAt" TIMESTAMP(3);

-- An amount and its commission are written together; nothing is paid before it is owed.
ALTER TABLE "DispatchReferral"
  ADD CONSTRAINT "DispatchReferral_amount_check"
    CHECK (("orderAmount" IS NULL) = ("commission" IS NULL) AND ("orderAmount" IS NULL OR "orderAmount" > 0)),
  ADD CONSTRAINT "DispatchReferral_paid_check"
    CHECK ("commissionPaidAt" IS NULL OR "commission" IS NOT NULL);

-- The unpaid-commission totals per driver.
CREATE INDEX "DispatchReferral_towTruckId_commissionPaidAt_idx"
  ON "DispatchReferral"("towTruckId", "commissionPaidAt");
