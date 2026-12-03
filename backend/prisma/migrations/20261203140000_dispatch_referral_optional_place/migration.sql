-- A referral from the drivers list may have no known place: the operator types
-- the route instead. The place stays all-or-nothing.
ALTER TABLE "DispatchReferral"
  ALTER COLUMN "locationSlug" DROP NOT NULL,
  ALTER COLUMN "locationName" DROP NOT NULL,
  ALTER COLUMN "locationType" DROP NOT NULL,
  ADD CONSTRAINT "DispatchReferral_place_check"
    CHECK (("locationSlug" IS NULL) = ("locationName" IS NULL) AND ("locationSlug" IS NULL) = ("locationType" IS NULL));
