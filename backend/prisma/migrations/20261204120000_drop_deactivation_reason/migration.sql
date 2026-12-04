-- Payment is optional; a deactivated driver simply cannot sign in, so no reason is kept.
ALTER TABLE "TowTruck" DROP COLUMN "deactivationReason";
DROP TYPE "DeactivationReason";
