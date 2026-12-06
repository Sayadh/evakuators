-- No free (minimum) price any more: every price pays the commission rule, and
-- nothing is reviewed or refunded for it. The audit trail of past reviews stays
-- in "OrderEvent"; their open alerts are closed with the table.
UPDATE "OrderAlert" SET "acknowledgedAt" = now() WHERE "kind" = 'PRICE_REVIEW' AND "acknowledgedAt" IS NULL;

DROP TABLE "OrderPriceReview";

DELETE FROM "DispatchSetting" WHERE "key" IN ('walletFeeFreeMaxPriceAmd', 'walletFreeMaxRouteMeters');
