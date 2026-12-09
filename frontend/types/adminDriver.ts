import type { AppStatus } from '~/types/towTruck'

/** Mirrors backend `admin/admin-drivers.service.ts` */
export interface AdminDriver {
  id: number
  slug: string
  driverName: string
  companyName?: string
  phone: string
  whatsapp?: string
  telegram?: string
  vehicle: { brand: string; model?: string; type: string; capacityTons: number; wheelSkates: boolean }
  locationName: string
  serviceAreaCount: number
  works24Hours: boolean
  isPartner: boolean
  /** The driver's own base is the place filtered on */
  basedHere?: true
  appStatus?: AppStatus
  /** Present only while the site shows the driver's own phone */
  paidUntil?: string
  /** Unpaid referral commission, ֏ */
  commissionDue?: number
}

export interface AdminDriversResponse {
  items: AdminDriver[]
  counts: { all: number; visible: number; hidden: number }
  truncated: boolean
}
