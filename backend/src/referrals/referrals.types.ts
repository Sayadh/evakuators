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
  commissionPaidAt?: string
  createdAt: string
}

export interface ReferralsApi {
  items: ReferralApi[]
  summary: { noAmount: number; unpaidCount: number; unpaidTotal: number }
}
