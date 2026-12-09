-- How a driver works with us: on commission (every existing driver, the
-- default) or by the monthly payment only. See TowTruck.worksOnCommission.
ALTER TABLE "TowTruck" ADD COLUMN "worksOnCommission" BOOLEAN NOT NULL DEFAULT true;
