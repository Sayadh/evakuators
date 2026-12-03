/** Mirrors backend `referrals/referral-commission.ts` — shown while typing; the backend stores the real figure. */
export const COMMISSION_FLAT_AMD = 1000
export const COMMISSION_FLAT_MAX_ORDER_AMD = 14000
export const COMMISSION_PERCENT = 8
export const COMMISSION_ROUND_AMD = 100

export function referralCommission(orderAmount: number): number {
  if (orderAmount <= COMMISSION_FLAT_MAX_ORDER_AMD) return COMMISSION_FLAT_AMD
  const percent = (orderAmount * COMMISSION_PERCENT) / 100
  return Math.round(percent / COMMISSION_ROUND_AMD) * COMMISSION_ROUND_AMD
}

/** How the commission is worked out, for the driver: «8%» above the flat range, «ֆիքսված» within it */
export function commissionBasis(orderAmount: number): string {
  return orderAmount <= COMMISSION_FLAT_MAX_ORDER_AMD ? 'ֆիքսված' : `${COMMISSION_PERCENT}%`
}

/** A typed amount as whole drams, or null when it is empty or not a positive whole number */
export function parseOrderAmount(input: string): number | null {
  const digits = input.replace(/[\s,]/g, '')
  if (!/^\d+$/.test(digits)) return null
  const amount = Number(digits)
  return amount > 0 ? amount : null
}
