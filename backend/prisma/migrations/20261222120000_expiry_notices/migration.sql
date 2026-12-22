-- «Your payment is running out» notices (2026-12-22): one row per notice sent,
-- so an hourly job that restarts or overlaps can never send the same one twice.
-- Additive: nothing existing reads or writes this table.
CREATE TYPE "ExpiringProduct" AS ENUM ('SUBSCRIPTION', 'PROMOTION_HOME', 'PROMOTION_AREA');

CREATE TABLE "ExpiryNotice" (
    "id" SERIAL NOT NULL,
    "towTruckId" INTEGER NOT NULL,
    "product" "ExpiringProduct" NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "daysBefore" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpiryNotice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExpiryNotice_towTruckId_product_endsAt_daysBefore_key" ON "ExpiryNotice"("towTruckId", "product", "endsAt", "daysBefore");

ALTER TABLE "ExpiryNotice" ADD CONSTRAINT "ExpiryNotice_towTruckId_fkey" FOREIGN KEY ("towTruckId") REFERENCES "TowTruck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
