-- Where the vehicle is picked up and where it goes, as the operator typed them.
ALTER TABLE "DispatchReferral"
  ADD COLUMN "routeFrom" TEXT,
  ADD COLUMN "routeTo" TEXT;
