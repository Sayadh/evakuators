export type ReferralSource = 'SITE' | 'ADMIN'
export type ReferralStatus = 'no-amount' | 'unpaid' | 'paid'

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
  orderAmount?: number
  commission?: number
  /** Set when the commission is a percent of the price; absent = the fixed fee */
  commissionPercent?: number
  commissionPaidAt?: string
  createdAt: string
}

/** Mirrors backend `commission/commission-rule.ts` — the one rule for referrals and app orders */
export interface CommissionRule {
  freeMaxPriceAmd: number
  baseAmd: number
  baseMaxPriceAmd: number
  percent: number
  roundAmd: number
  maxAmd: number
}

export interface CommissionQuote {
  commission: number
  commissionPercent?: number
}

export interface ReferralsResponse {
  items: Referral[]
  summary: { noAmount: number; unpaidCount: number; unpaidTotal: number }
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
  orderAmount?: number
  routeFrom?: string
  routeTo?: string
}
