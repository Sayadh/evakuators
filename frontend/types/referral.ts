export type ReferralSource = 'SITE' | 'ADMIN'
export type ReferralStatus = 'no-amount' | 'unpaid' | 'paid'

/** Mirrors backend `dispatch/dispatch.types.ts` */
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
  commissionPaidAt?: string
  createdAt: string
}

export interface ReferralsResponse {
  items: Referral[]
  summary: { noAmount: number; unpaidCount: number; unpaidTotal: number }
}

export interface ReferralPlace {
  slug: string
  name: string
  type: 'city' | 'district' | 'region' | 'route' | 'coordinates'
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
