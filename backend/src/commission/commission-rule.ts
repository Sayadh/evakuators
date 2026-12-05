/**
 * THE commission rule — one for app orders (the driver wallet) and for jobs the
 * operator refers from the website, including the share a referring driver gets. Its values live in the `DispatchSetting`
 * table, edited on /admin/orders/settings; these are the defaults until an
 * admin changes them there. See docs/api-reference.md § "Commission".
 */
export interface CommissionRule {
  /** Orders at or below this price cost nothing (0 = no free band) */
  freeMaxPriceAmd: number
  /** The fee up to `baseMaxPriceAmd` — and for an order with no price yet */
  baseAmd: number
  baseMaxPriceAmd: number
  /** Above the base band: this percent of the whole price … */
  percent: number
  /** … rounded to this many drams … */
  roundAmd: number
  /** … and never more than this (0 = no cap) */
  maxAmd: number
  /** A driver who handed a job to us gets this percent of its commission; we keep the rest */
  referrerSharePercent: number
}

/** Up to 14 000 ֏ → 1 000 ֏; above → 8% of the whole price, rounded to 100 ֏ */
/** The rule minus the referral share — all a commission needs */
export type FeeSchedule = Omit<CommissionRule, 'referrerSharePercent'>

export const DEFAULT_COMMISSION_RULE: CommissionRule = {
  freeMaxPriceAmd: 0,
  baseAmd: 1000,
  baseMaxPriceAmd: 14_000,
  percent: 8,
  roundAmd: 100,
  maxAmd: 0,
  referrerSharePercent: 80,
}

/** The `DispatchSetting` key each field is stored under */
export const COMMISSION_SETTING_KEYS: Record<keyof CommissionRule, string> = {
  freeMaxPriceAmd: 'walletFeeFreeMaxPriceAmd',
  baseAmd: 'walletFeeBaseAmd',
  baseMaxPriceAmd: 'walletFeeBaseMaxPriceAmd',
  percent: 'walletFeePercent',
  roundAmd: 'walletFeeRoundAmd',
  maxAmd: 'walletFeeMaxAmd',
  referrerSharePercent: 'walletReferralSharePercent',
}

/** The commission on an order of this price; `null` (no price yet) pays the base fee. Pure. */
export function commissionFor(priceAmd: number | null, rule: FeeSchedule): number {
  if (priceAmd !== null && priceAmd <= rule.freeMaxPriceAmd) return 0
  if (priceAmd === null || priceAmd <= rule.baseMaxPriceAmd) return rule.baseAmd
  const round = Math.max(1, rule.roundAmd)
  const fee = Math.max(rule.baseAmd, Math.round((priceAmd * rule.percent) / 100 / round) * round)
  return rule.maxAmd > 0 ? Math.min(rule.maxAmd, fee) : fee
}

/** The referrer's part of a commission. Pure. */
export function referrerShareFor(commissionAmd: number, rule: Pick<CommissionRule, 'referrerSharePercent'>): number {
  return Math.round((commissionAmd * rule.referrerSharePercent) / 100)
}

/** Whether that commission is the percent band — for labelling it «8%» rather than «ֆիքսված» */
export function isPercentCommission(priceAmd: number, rule: FeeSchedule): boolean {
  return priceAmd > rule.baseMaxPriceAmd
}
