import { Injectable, Logger } from '@nestjs/common'
import { ReferralsRepository } from '../referrals/referrals.repository'
import { appStatusEnabled, appStatusOf, type AppStatus } from '../tow-trucks/app-status'
import type { ServiceAreaJson, TowTruckFilters } from '../tow-trucks/tow-truck.types'
import { TowTrucksRepository, type AdminDriverRow } from '../tow-trucks/tow-trucks.repository'
import type { AdminDriversQuery } from './dto/admin-drivers.query'

export const ADMIN_DRIVERS_LIMIT = 300

export interface AdminDriverApi {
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
  /** The driver's own base is the place filtered on — absent when it is not, or no place is filtered */
  basedHere?: true
  appStatus?: AppStatus
  /** Present only while a paid subscription runs — i.e. the site shows this driver's own phone */
  paidUntil?: string
  /** Unpaid referral commission, ֏; absent when nothing is owed */
  commissionDue?: number
}

export interface AdminDriversApi {
  items: AdminDriverApi[]
  counts: { all: number; visible: number; hidden: number }
  /** More drivers match than `items` holds; narrow the filters */
  truncated: boolean
}

/**
 * Drivers based in the filtered place first, then those who only cover it;
 * inside each, «Մեր վարորդ» first, then free in the app, paying, the rest — newest first within each
 */
export function callOrder(a: AdminDriverApi, b: AdminDriverApi): number {
  const rank = (driver: AdminDriverApi): number => (driver.appStatus === 'FREE' ? 0 : driver.paidUntil ? 1 : 2)
  return (
    Number(Boolean(b.basedHere)) - Number(Boolean(a.basedHere)) ||
    Number(b.isPartner) - Number(a.isPartner) ||
    rank(a) - rank(b)
  )
}

type BasePlacement = Pick<AdminDriverRow, 'regionSlug' | 'citySlug' | 'districtSlug'>

/**
 * Whether the driver's own base — not merely their coverage — is the place filtered on.
 * A corridor base is stored as an empty placement, so a corridor filter separates nobody.
 */
export function isBasedIn(base: BasePlacement, place: TowTruckFilters): boolean {
  if (place.districtSlug) return base.districtSlug === place.districtSlug
  if (place.citySlug) return base.citySlug === place.citySlug
  if (place.yerevan) return base.districtSlug !== null
  if (place.regionSlug) {
    return (
      base.regionSlug === place.regionSlug ||
      (base.citySlug !== null && (place.regionCitySlugs ?? []).includes(base.citySlug))
    )
  }
  return false
}

interface AdminDriverExtras {
  appStatus?: AppStatus
  commissionDue?: number
  basedHere?: boolean
}

export function toAdminDriverApi(
  row: AdminDriverRow,
  now: Date,
  { appStatus, commissionDue, basedHere }: AdminDriverExtras = {},
): AdminDriverApi {
  const paidUntil = row.subscriptionPayments[0]?.periodEnd
  const running = paidUntil !== null && paidUntil !== undefined && paidUntil > now
  return {
    id: row.id,
    slug: row.slug,
    driverName: row.driverName,
    ...(row.companyName ? { companyName: row.companyName } : {}),
    phone: row.phone,
    ...(row.whatsapp ? { whatsapp: row.whatsapp } : {}),
    ...(row.telegram ? { telegram: row.telegram } : {}),
    vehicle: {
      brand: row.vehicleBrand,
      ...(row.vehicleModel ? { model: row.vehicleModel } : {}),
      type: row.vehicleType,
      capacityTons: row.capacityTons,
      wheelSkates: row.wheelSkates,
    },
    locationName: row.locationName,
    serviceAreaCount: ((row.serviceAreas as unknown as ServiceAreaJson[]) ?? []).length,
    works24Hours: row.works24Hours,
    isPartner: row.isPartner,
    ...(basedHere ? { basedHere: true as const } : {}),
    ...(appStatus ? { appStatus } : {}),
    ...(running ? { paidUntil: paidUntil.toISOString() } : {}),
    ...(commissionDue ? { commissionDue } : {}),
  }
}

@Injectable()
export class AdminDriversService {
  private readonly logger = new Logger(AdminDriversService.name)

  constructor(
    private readonly towTrucksRepository: TowTrucksRepository,
    private readonly referralsRepository: ReferralsRepository,
  ) {}

  async list(query: AdminDriversQuery): Promise<AdminDriversApi> {
    const now = new Date()
    const filters = {
      search: query.search?.trim() || undefined,
      citySlug: query.city,
      districtSlug: query.district,
      regionSlug: query.region,
      regionCitySlugs: query.regionCities,
      zoneSlug: query.zone,
      regionZoneSlugs: query.regionZones,
      yerevan: query.yerevan,
      vehicleTypes: query.vehicleTypes?.length ? query.vehicleTypes : undefined,
      contact: query.contact,
      works24Hours: query.works24,
      isPartner: query.partner,
      wheelSkates: query.wheelSkates,
      minTons: query.minTons,
      maxTons: query.maxTons,
    }

    const [rows, counts] = await Promise.all([
      this.towTrucksRepository.findDriversForAdmin(filters, now, ADMIN_DRIVERS_LIMIT),
      this.towTrucksRepository.countDriversForAdmin(filters, now),
    ])
    const ids = rows.map((row) => row.id)
    const [statuses, debts] = await Promise.all([
      this.appStatuses(ids),
      this.referralsRepository.unpaidCommissionByTowTruck(ids),
    ])
    const items = rows
      .map((row) =>
        toAdminDriverApi(row, now, {
          appStatus: statuses.get(row.id),
          commissionDue: debts.get(row.id),
          basedHere: isBasedIn(row, filters),
        }),
      )
      .sort(callOrder)
    const matching = query.contact ? counts[query.contact] : counts.all

    return { items, counts, truncated: matching > items.length }
  }

  /** The same cards for a known set of drivers, keyed by id — the nearest-drivers search ranks them itself */
  async byIds(ids: number[]): Promise<Map<number, AdminDriverApi>> {
    const now = new Date()
    const [rows, statuses, debts] = await Promise.all([
      this.towTrucksRepository.findDriversForAdminByIds(ids),
      this.appStatuses(ids),
      this.referralsRepository.unpaidCommissionByTowTruck(ids),
    ])
    return new Map(
      rows.map((row) => [
        row.id,
        toAdminDriverApi(row, now, { appStatus: statuses.get(row.id), commissionDue: debts.get(row.id) }),
      ]),
    )
  }

  /** Never fails the list: without live dispatch the cards simply carry no status */
  private async appStatuses(ids: number[]): Promise<Map<number, AppStatus>> {
    if (ids.length === 0 || !appStatusEnabled()) return new Map()
    try {
      const rows = await this.towTrucksRepository.findAppPresence(ids)
      const statuses = new Map<number, AppStatus>()
      for (const row of rows) {
        const status = appStatusOf(row)
        if (status) statuses.set(Number(row.towTruckId), status)
      }
      return statuses
    } catch (error) {
      this.logger.warn(`App status skipped: ${error instanceof Error ? error.message : String(error)}`)
      return new Map()
    }
  }
}
