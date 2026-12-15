export type ReferralSource = 'SITE' | 'ADMIN' | 'DRIVER'
export type ReferralStatus = 'no-amount' | 'unpaid' | 'paid'

/** One driver's two sides: jobs we gave them, and jobs they sent us */
export type ReferralRole = 'executor' | 'referrer'

/** The report dialog: `open` is everything not settled, the jobs still waiting for an amount included */
export type ReferralReportStatus = 'open' | 'paid'

/** Mirrors backend `ExportReferralsQuery`. Days are Armenia calendar days, both ends included. */
export interface ReferralReportQuery {
  status?: ReferralReportStatus
  from?: string
  to?: string
  towTruckId?: number
}

export interface ReferralsQuery {
  status?: ReferralStatus
  source?: ReferralSource
  search?: string
  /** Narrows `search` to one side */
  role?: ReferralRole
}

/** Mirrors backend `referrals/referrals.types.ts` */
export interface Referral {
  id: number
  towTruckId: number
  driverName: string
  driverPhone: string
  locationName?: string
  routeFrom?: string
  routeTo?: string
  source: ReferralSource
  /** The driver who handed the job to us (`source: 'DRIVER'`) */
  referrer?: { towTruckId: number; name: string; phone: string }
  orderAmount?: number
  commission?: number
  /** Set when the commission is a percent of the price; absent = the fixed fee */
  commissionPercent?: number
  commissionPaidAt?: string
  /** The referrer's part of the commission — we owe it to them */
  referrerShare?: number
  referrerSharePaidAt?: string
  createdAt: string
}

/** Mirrors backend `commission/commission-rule.ts` — the one rule for referrals and app orders */
export interface CommissionRule {
  baseAmd: number
  baseMaxPriceAmd: number
  percent: number
  roundAmd: number
  maxAmd: number
  /** A referring driver's percent of the commission; we keep the rest */
  referrerSharePercent: number
}

export interface CommissionQuote {
  commission: number
  commissionPercent?: number
  referrerShare: number
}

export interface ReferralsResponse {
  items: Referral[]
  /** `unpaidTotal`: commission drivers owe us; `sharesOwed`: shares we owe referring drivers */
  summary: { noAmount: number; unpaidCount: number; unpaidTotal: number; sharesOwed: number }
}

export interface ReferralPlace {
  slug: string
  name: string
  type: 'city' | 'district' | 'region' | 'route'
}

export interface NewReferral {
  towTruckId: number
  locationSlug?: string
  locationName?: string
  locationType?: ReferralPlace['type']
  source: ReferralSource
  referrerTowTruckId?: number
  orderAmount?: number
  routeFrom?: string
  routeTo?: string
}

/** Mirrors backend `ReferralBalanceApi` — a driver who hands us jobs, both sides of his account */
export interface ReferralBalance {
  towTruckId: number
  name: string
  phone: string
  /** Jobs we gave him */
  received: number
  /** Jobs he handed to us */
  sent: number
  owesUs: number
  weOwe: number
  /** owesUs − weOwe: positive → he pays us, negative → we pay him */
  net: number
}
