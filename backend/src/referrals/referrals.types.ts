export interface ReferralApi {
  id: number
  towTruckId: number
  driverName: string
  driverPhone: string
  locationName?: string
  routeFrom?: string
  routeTo?: string
  source: 'SITE' | 'ADMIN'
  orderAmount?: number
  commission?: number
  /** Set when the commission is a percent of the price (labelled «8%»); absent = the fixed fee */
  commissionPercent?: number
  commissionPaidAt?: string
  createdAt: string
}

/** `GET /admin/referrals/commission?amount=` — the shared rule applied to one price */
export interface CommissionQuoteApi {
  commission: number
  commissionPercent?: number
}

export interface ReferralsApi {
  items: ReferralApi[]
  summary: { noAmount: number; unpaidCount: number; unpaidTotal: number }
}
