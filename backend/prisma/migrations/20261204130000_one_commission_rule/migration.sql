-- One commission rule for app orders and website referrals: up to 14 000 ֏ → 1 000 ֏, above → 8%.
-- Clearing the stored overrides lets the new defaults (commission/commission-rule.ts) apply.
DELETE FROM "DispatchSetting"
 WHERE "key" IN ('walletFeeFreeMaxPriceAmd', 'walletFeeBaseAmd', 'walletFeeBaseMaxPriceAmd',
                 'walletFeePercent', 'walletFeeRoundAmd', 'walletFeeMaxAmd');
