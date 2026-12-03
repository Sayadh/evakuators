-- Status comes from paid periods only; there is no admin-set billing deadline.
ALTER TABLE "TowTruck" DROP COLUMN "paymentDueAt";
