import { Injectable } from '@nestjs/common'
import { AnalyticsEventType, Prisma } from '@prisma/client'
import type { DispatchReferral, ReferralSource } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { SPECIALIST_VEHICLE_TYPES } from '../tow-trucks/vehicle-types'
import { YEREVAN_REGION_SLUG } from '../tow-trucks/service-area-limits'
import type { DispatchPlace } from './dispatch-ranking'

/** Per-driver referral totals, in one grouped pass rather than one query per row */
export interface ReferralStatsRow {
  towTruckId: number
  total: number
  lastDispatchedAt: Date
}

/**
 * A distance-ranked id and the driver's own parking spot, as PostGIS hands them
 * back — see findCandidatesByDistance.
 *
 * The coordinates ride along because the straight-line distance is only the
 * PREFILTER now: the service routes these same points to rank them by road
 * (see `DispatchService.listCandidatesByCoordinates`), and fetching them in
 * this query is free where a second read would not be.
 */
export interface DispatchDistanceRow {
  id: number
  straightLineMeters: number
  latitude: number
  longitude: number
}

/**
 * The columns every screen on this page needs, regardless of how the
 * candidates were found.
 *
 * Pulled out to a constant rather than left inline so the coordinate-based
 * search (`findCandidatesByIds`) and the place-based one (`findCandidates`)
 * cannot drift into showing different fields for the same driver — the same
 * reasoning `NearestRepository`'s doc comment gives for keeping its raw query
 * to ids and distances only.
 */
const CANDIDATE_SELECT = {
  id: true,
  // For the link to the driver's own public page — the dispatcher checking a
  // profile mid-call is the one thing this screen could not do.
  slug: true,
  driverName: true,
  companyName: true,
  phone: true,
  vehicleBrand: true,
  vehicleModel: true,
  vehicleType: true,
  // The two specs a dispatcher decides on while the customer describes the
  // car: will it fit, and will it load if the wheels do not turn. Everything
  // else about the truck is a tap away on the profile.
  capacityTons: true,
  wheelSkates: true,
  locationName: true,
  regionSlug: true,
  citySlug: true,
  districtSlug: true,
  servesAllArmenia: true,
  serviceAreas: true,
  isFeatured: true,
  featuredUntil: true,
  // The area product includes the home top — see `isPromotedHomeNow`
  areaFeaturedUntil: true,
  isPartner: true,
  // Only ever false on a row the driver search returned — see
  // `DispatchCandidateApi.isActive`.
  isActive: true,
} as const satisfies Prisma.TowTruckSelect

/** Just enough of a truck to rank it and dial it */
export type DispatchCandidateRow = Prisma.TowTruckGetPayload<{ select: typeof CANDIDATE_SELECT }>

export interface ReferralFilters {
  status?: 'no-amount' | 'unpaid' | 'paid'
  towTruckId?: number
  search?: string
}

export type ReferralWithDriver = Prisma.DispatchReferralGetPayload<{
  include: { towTruck: { select: { driverName: true; companyName: true; phone: true } } }
}>

function referralWhere(filters: ReferralFilters): Prisma.DispatchReferralWhereInput {
  const where: Prisma.DispatchReferralWhereInput = {}
  if (filters.status === 'no-amount') where.orderAmount = null
  if (filters.status === 'unpaid') Object.assign(where, { commission: { not: null }, commissionPaidAt: null })
  if (filters.status === 'paid') where.commissionPaidAt = { not: null }
  if (filters.towTruckId) where.towTruckId = filters.towTruckId
  if (filters.search) {
    where.towTruck = {
      OR: [
        { driverName: { contains: filters.search, mode: 'insensitive' } },
        { companyName: { contains: filters.search, mode: 'insensitive' } },
        { phone: { contains: filters.search } },
      ],
    }
  }
  return where
}

@Injectable()
export class DispatchRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Every ACTIVE driver who has anything to do with this place.
   *
   * ## Why the OR is the same shape the public search uses
   *
   * "Who can help in Abovyan" is a question this codebase already answers, on
   * the busiest page it has (`buildWhere` in `tow-trucks.repository.ts`). The
   * three arms are the same three: the driver is based there, they named it in
   * `serviceAreas`, or they declared the whole country. Reproducing them here
   * rather than reusing that method is deliberate — the public one also
   * carries vehicle-type unions, sorting, pagination and card shaping, none of
   * which this screen wants, and none of which should have to stay compatible
   * with a dispatcher's needs.
   *
   * `isActive: true` and nothing about payment: see `DispatchService` for why
   * the subscription is shown rather than filtered on.
   */
  findCandidates(place: DispatchPlace): Promise<DispatchCandidateRow[]> {
    return this.prisma.towTruck.findMany({
      where: {
        isActive: true,
        OR: [
          ...baseClause(place),
          { serviceAreas: { array_contains: [{ slug: place.slug, type: place.type }] } },
          ...regionWidening(place),
          { servesAllArmenia: true },
        ],
      },
      select: CANDIDATE_SELECT,
    })
  }

  /**
   * Candidates by driver name, company name or phone — the screen's third
   * search, for a dispatcher who already knows which driver they want.
   *
   * The same three arms, the same `mode: 'insensitive'` and the same reason
   * phone is left out of it as `TowTrucksRepository.findAllForPayments`: a
   * stored number is always canonical `+374XXXXXXXX`, so a plain substring
   * already matches whether the prefix was typed or not.
   *
   * No `isActive` filter, unlike the other two searches. They answer "who
   * should take this job", where an unpublished driver is not an answer; this
   * one answers "where is this driver", and the driver somebody is ringing
   * about is quite often the one who was deactivated last week. `isActive`
   * rides along on the row so the card can say so.
   */
  findCandidatesBySearch(search: string, take: number): Promise<DispatchCandidateRow[]> {
    return this.prisma.towTruck.findMany({
      where: {
        OR: [
          { driverName: { contains: search, mode: 'insensitive' } },
          { companyName: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
        ],
      },
      select: CANDIDATE_SELECT,
      // Alphabetical, so a search that returns a handful reads the same way
      // twice and the eye can scan it rather than re-read it.
      orderBy: { driverName: 'asc' },
      take,
    })
  }

  /**
   * The same candidate rows as `findCandidates`, for an id list instead of a
   * place — how the coordinate search turns PostGIS's ids back into
   * dial-able drivers.
   *
   * Order is NOT preserved: Prisma's `id: { in: ids }` does not return rows in
   * the array's order, so `DispatchService.listCandidatesByCoordinates` must
   * re-sort using the distance map `findCandidatesByDistance` returned.
   *
   * `isActive: true` is re-checked here even though `findCandidatesByDistance`
   * already required it — a driver can be deactivated between the two calls,
   * and the check-at-both-ends habit the rest of this codebase uses (see
   * `NearestService.search`'s `cardById` filter) is what keeps that window
   * from surfacing a driver who is no longer published.
   */
  findCandidatesByIds(ids: number[]): Promise<DispatchCandidateRow[]> {
    if (ids.length === 0) return Promise.resolve([])
    return this.prisma.towTruck.findMany({
      where: { id: { in: ids }, isActive: true },
      select: CANDIDATE_SELECT,
    })
  }

  /**
   * The N nearest ACTIVE, non-specialist drivers to a point, by straight-line
   * distance — the coordinate-search counterpart to `findCandidates`.
   *
   * Raw SQL for the same reason `NearestRepository.findNearestCandidates` is:
   * Prisma has no geography type, so there is no typed way to express the KNN
   * ordering (`<->`) or `ST_DWithin`. Deliberately mirrors that query rather
   * than introducing a second pattern for the same PostGIS column —
   * `location`, its GiST index, and the exact filter clauses are all shared
   * infrastructure, not something this module should reinterpret.
   *
   * ## Why specialist vehicles are excluded here, unlike `findCandidates`
   *
   * A place-based search ("who covers Abovyan") is a fair question to a
   * manipulator or heavy-duty driver — they may well be the right answer.
   * "Who is closest to this exact point" is a different question: a
   * dispatcher pointing at a spot on the map is almost always looking for a
   * general evacuator, the same case `NearestRepository` reasons about for the
   * public page. Confirmed with the product owner rather than assumed.
   *
   * ids, distances and coordinates only, same reasoning as `NearestRepository`:
   * selecting the card columns here would mean a second copy of
   * `CANDIDATE_SELECT` in raw SQL. `DispatchService` fetches the actual rows
   * through `findCandidatesByIds`.
   *
   * What this answers is "who is PLAUSIBLY near", not "who is nearest" —
   * straight-line order is a good filter and a bad ranking, so the service
   * routes these candidates before showing them. Hence the coordinates.
   */
  async findCandidatesByDistance(
    latitude: number,
    longitude: number,
    radiusMeters: number,
    limit: number,
  ): Promise<DispatchDistanceRow[]> {
    // ST_MakePoint takes X then Y — longitude first, same order as the
    // generated column in the migration and the same bug if reversed.
    const rows = await this.prisma.$queryRaw<
      { id: number; straightLineMeters: number; latitude: Prisma.Decimal; longitude: Prisma.Decimal }[]
    >`
      WITH origin AS (
        SELECT ST_SetSRID(ST_MakePoint(${longitude}::double precision, ${latitude}::double precision), 4326)::geography AS point
      )
      SELECT
        t."id",
        ST_Distance(t."location", o.point) AS "straightLineMeters",
        t."latitude",
        t."longitude"
      FROM "TowTruck" t, origin o
      WHERE t."isActive" = true
        AND t."vehicleType" NOT IN (${Prisma.join([...SPECIALIST_VEHICLE_TYPES])})
        AND t."location" IS NOT NULL
        AND ST_DWithin(t."location", o.point, ${radiusMeters}::double precision)
      ORDER BY t."location" <-> o.point
      LIMIT ${limit}::int
    `

    // `straightLineMeters` comes from ST_Distance on a double precision
    // expression, which Prisma already surfaces as a JS number. The two
    // coordinate columns are DECIMAL and arrive as `Prisma.Decimal`, so they go
    // through `Number` for real — same unwrapping NearestRepository does, and
    // the same reasoning as `decimalToNumber()` in common/coordinates.ts.
    return rows.map((row) => ({
      id: row.id,
      straightLineMeters: Number(row.straightLineMeters),
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
    }))
  }

  /**
   * Total referrals and the most recent one, for a page of drivers at once.
   *
   * One grouped query rather than one per row, for the same reason
   * `groupApprovedByTowTruckIds` exists: this list is read while somebody is
   * waiting on the phone, and a round trip per candidate is the difference
   * between an answer and a pause.
   */
  async statsFor(towTruckIds: number[]): Promise<Map<number, ReferralStatsRow>> {
    if (towTruckIds.length === 0) return new Map()

    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds } },
      _count: { _all: true },
      _max: { createdAt: true },
    })

    const stats = new Map<number, ReferralStatsRow>()
    for (const row of rows) {
      if (row._max.createdAt === null) continue
      stats.set(row.towTruckId, {
        towTruckId: row.towTruckId,
        total: row._count._all,
        lastDispatchedAt: row._max.createdAt,
      })
    }
    return stats
  }

  /**
   * How many referrals one driver was given inside an instant window — what
   * the dashboard's period selector asks for.
   *
   * Takes instants, not the analytics module's date keys: the dependency runs
   * analytics → dispatch, and it stays that way. Converting an Armenia
   * calendar range into the window it really covers is the analytics module's
   * own job (`dateKeyRangeToInstants`), done once at that boundary.
   *
   * Half-open for the same reason that helper produces a half-open range.
   */
  countInRange(towTruckId: number, range: { gte: Date; lt: Date }): Promise<number> {
    return this.prisma.dispatchReferral.count({
      where: { towTruckId, createdAt: { gte: range.gte, lt: range.lt } },
    })
  }

  /**
   * How many each driver was given since `since` — the "this month" number.
   *
   * A second grouped query rather than a window function, because Prisma has
   * no typed way to express one and the alternative (raw SQL) would put this
   * screen's shape outside the schema's reach for the sake of one integer.
   */
  /**
   * Phone-button presses per truck since a date, for the dispatcher's card.
   *
   * Reads `AnalyticsDailyStat` directly instead of going through
   * `AnalyticsRepository`, and that is a dependency decision rather than a
   * shortcut: `AnalyticsModule` already imports `DispatchModule` for the
   * overview's referral counters, so an import the other way would close a
   * cycle. What is borrowed is a table, not behaviour — no aggregation rule
   * lives in analytics that this would be reimplementing.
   *
   * Cheap by construction: the table holds one pre-aggregated row per (truck,
   * day, event type) that actually happened, so a 30-day window is at most 30
   * rows per driver and the read is one grouped query for the whole list.
   *
   * `statDate` is a DATE in Armenia's calendar (see the column's own note), so
   * the caller passes a date built from an Armenia date key rather than a raw
   * instant — otherwise the window would start at a different hour depending
   * on where the server thinks it is.
   */
  async phoneClicksSince(towTruckIds: number[], since: Date): Promise<Map<number, number>> {
    if (towTruckIds.length === 0) return new Map()

    const rows = await this.prisma.analyticsDailyStat.groupBy({
      by: ['towTruckId'],
      where: {
        towTruckId: { in: towTruckIds },
        eventType: AnalyticsEventType.PHONE_CLICK,
        statDate: { gte: since },
      },
      _sum: { eventCount: true },
    })

    return new Map(rows.map((row) => [row.towTruckId, row._sum.eventCount ?? 0]))
  }

  async countsSince(towTruckIds: number[], since: Date): Promise<Map<number, number>> {
    if (towTruckIds.length === 0) return new Map()

    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds }, createdAt: { gte: since } },
      _count: { _all: true },
    })

    return new Map(rows.map((row) => [row.towTruckId, row._count._all]))
  }

  create(data: {
    towTruckId: number
    locationSlug?: string
    locationName?: string
    locationType?: string
    adminUserId: number
    source: ReferralSource
    orderAmount?: number
    commission?: number
    routeFrom?: string
    routeTo?: string
  }): Promise<DispatchReferral> {
    return this.prisma.dispatchReferral.create({ data })
  }

  listReferrals(filters: ReferralFilters, limit: number): Promise<ReferralWithDriver[]> {
    return this.prisma.dispatchReferral.findMany({
      where: referralWhere(filters),
      include: { towTruck: { select: { driverName: true, companyName: true, phone: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    })
  }

  async referralSummary(
    filters: Omit<ReferralFilters, 'status'>,
  ): Promise<{ noAmount: number; unpaidCount: number; unpaidTotal: number }> {
    const [noAmount, unpaid] = await Promise.all([
      this.prisma.dispatchReferral.count({ where: referralWhere({ ...filters, status: 'no-amount' }) }),
      this.prisma.dispatchReferral.aggregate({
        where: referralWhere({ ...filters, status: 'unpaid' }),
        _count: { _all: true },
        _sum: { commission: true },
      }),
    ])
    return { noAmount, unpaidCount: unpaid._count._all, unpaidTotal: unpaid._sum.commission ?? 0 }
  }

  /** Refused (null) once the commission is paid — a paid amount is history */
  async setReferralAmount(id: number, orderAmount: number, commission: number): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, commissionPaidAt: null },
      data: { orderAmount, commission },
    })
    return count === 0 ? null : this.findReferral(id)
  }

  /** Refused (null) while no commission is set */
  async setReferralPaid(id: number, paidAt: Date | null): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, commission: { not: null } },
      data: { commissionPaidAt: paidAt },
    })
    return count === 0 ? null : this.findReferral(id)
  }

  findReferral(id: number): Promise<ReferralWithDriver | null> {
    return this.prisma.dispatchReferral.findUnique({
      where: { id },
      include: { towTruck: { select: { driverName: true, companyName: true, phone: true } } },
    })
  }

  /** Unpaid commission per driver, for the drivers list */
  async unpaidCommissionByTowTruck(towTruckIds: number[]): Promise<Map<number, number>> {
    if (towTruckIds.length === 0) return new Map()
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds }, commission: { not: null }, commissionPaidAt: null },
      _sum: { commission: true },
    })
    return new Map(rows.map((row) => [row.towTruckId, row._sum.commission ?? 0]))
  }

  /** The driver's own count, for their dashboard — "12 jobs this month" */
  countForTowTruckSince(towTruckId: number, since: Date): Promise<number> {
    return this.prisma.dispatchReferral.count({
      where: { towTruckId, createdAt: { gte: since } },
    })
  }
}

/**
 * "Is this driver BASED here" as a where clause.
 *
 * Returns an array so a place with no base column at all contributes nothing
 * to the `OR` instead of a clause that matches the wrong thing. Two places
 * have no base column:
 *
 * - a road corridor — nobody is based on a road, and falling back to
 *   `regionSlug` would put every driver in the marz into the LOCAL tier for a
 *   road they never mentioned;
 * - and Yerevan is the opposite case: it HAS a base test, just not the obvious
 *   one, because its drivers carry a `districtSlug` and a null `regionSlug`.
 *
 * Mirrors `isBasedIn` in dispatch-ranking.ts, which decides the tier for the
 * rows this returns. The two must agree — a row this finds but that one tiers
 * as `null` is dropped from the list again, silently.
 */
function baseClause(place: DispatchPlace): Prisma.TowTruckWhereInput[] {
  switch (place.type) {
    case 'district':
      return [{ districtSlug: place.slug }]
    case 'city':
      return [{ citySlug: place.slug }]
    case 'region':
      return place.slug === YEREVAN_REGION_SLUG
        ? [{ districtSlug: { not: null } }]
        : [{ regionSlug: place.slug }]
    default:
      return []
  }
}

/**
 * A marz also means the towns and corridors inside it.
 *
 * Almost nobody stores `{slug: 'kotayk', type: 'region'}`; they list Աբովյան
 * and Հրազդան. See `declaresArea` for the full reasoning — this is the same
 * widening `buildWhere` applies to the public region page.
 */
function regionWidening(place: DispatchPlace): Prisma.TowTruckWhereInput[] {
  if (place.type !== 'region') return []

  if (place.slug === YEREVAN_REGION_SLUG) {
    // No shared slug to expand into: any district service area is Yerevan.
    return [{ serviceAreas: { array_contains: [{ type: 'district' }] } }]
  }

  return [
    ...(place.regionCitySlugs ?? []).map((slug) => ({
      serviceAreas: { array_contains: [{ slug, type: 'city' }] },
    })),
    ...(place.regionZoneSlugs ?? []).map((slug) => ({
      serviceAreas: { array_contains: [{ slug, type: 'route' }] },
    })),
  ]
}
