/**
 * What a driver owes for a job the operator referred to them: a flat 1 000 ֏
 * up to 14 000 ֏, 8% of the whole amount above it, rounded to 100 ֏.
 *
 * Sync point: frontend/utils/referralCommission.ts (checked by its test).
 */
export const COMMISSION_FLAT_AMD = 1000
export const COMMISSION_FLAT_MAX_ORDER_AMD = 14000
export const COMMISSION_PERCENT = 8
export const COMMISSION_ROUND_AMD = 100
export const REFERRAL_MAX_ORDER_AMD = 10_000_000

export function referralCommission(orderAmount: number): number {
  if (orderAmount <= COMMISSION_FLAT_MAX_ORDER_AMD) return COMMISSION_FLAT_AMD
  const percent = (orderAmount * COMMISSION_PERCENT) / 100
  return Math.round(percent / COMMISSION_ROUND_AMD) * COMMISSION_ROUND_AMD
}
