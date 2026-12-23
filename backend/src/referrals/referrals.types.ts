export interface ReferralApi {
  id: number
  towTruckId: number
  driverName: string
  driverPhone: string
  locationName?: string
  routeFrom?: string
  routeTo?: string
  source: 'SITE' | 'ADMIN' | 'DRIVER'
  /** The driver who handed the job to us (`source: DRIVER`) */
  referrer?: { towTruckId: number; name: string; phone: string }
  orderAmount?: number
  commission?: number
  /** Set when the commission is a percent of the price (labelled «8%»); absent = the fixed fee */
  commissionPercent?: number
  commissionPaidAt?: string
  /** The referrer's part of the commission — we owe it to them */
  referrerShare?: number
  referrerSharePaidAt?: string
  createdAt: string
}

/** `GET /admin/referrals/commission?amount=` — the shared rule applied to one price */
export interface CommissionQuoteApi {
  commission: number
  commissionPercent?: number
  /** What a referring driver would get of it, if one handed the job to us */
  referrerShare: number
}

export interface ReferralsApi {
  items: ReferralApi[]
  /** `unpaidTotal`: commission drivers owe us; `sharesOwed`: shares we owe referring drivers */
  summary: { noAmount: number; unpaidCount: number; unpaidTotal: number; sharesOwed: number }
  /** What was done under the same filters (and `days`), paid or not — see ReferralsRepository.periodStats */
  period: ReferralPeriodStatsApi
}

export interface ReferralPeriodStatsApi {
  orders: number
  bySource: { ADMIN: number; SITE: number; DRIVER: number }
  orderTotal: number
  commission: number
  commissionPaid: number
  shares: number
  ourNet: number
}

/** `GET /admin/referrals/balances` — see ReferralsRepository.driverBalances */
export interface ReferralBalanceApi {
  towTruckId: number
  name: string
  phone: string
  whatsapp?: string
  received: number
  sent: number
  owesUs: number
  weOwe: number
  /** owesUs − weOwe: positive → he pays us, negative → we pay him */
  net: number
}

/** One driver's two sides: jobs we gave them, and jobs they sent us */
export const REFERRAL_ROLES = ['executor', 'referrer'] as const
export type ReferralRole = (typeof REFERRAL_ROLES)[number]
