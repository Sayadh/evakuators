-- The day (or days) a pre-order's job is planned for. Both or neither: older
-- pre-orders have none; a new one always has both, equal for a single day.
ALTER TABLE "PreOrder"
  ADD COLUMN "scheduledFrom" DATE,
  ADD COLUMN "scheduledTo" DATE;

ALTER TABLE "PreOrder"
  ADD CONSTRAINT "PreOrder_schedule_check"
    CHECK (("scheduledFrom" IS NULL) = ("scheduledTo" IS NULL) AND ("scheduledFrom" IS NULL OR "scheduledFrom" <= "scheduledTo"));
