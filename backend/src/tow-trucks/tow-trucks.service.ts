import { Injectable, Logger, NotFoundException } from '@nestjs/common'
import { ReviewsRepository } from '../reviews/reviews.repository'
import type { ListTowTrucksQuery } from './dto/list-tow-trucks.query'
import { appStatusEnabled, appStatusOf, type AppStatus } from './app-status'
import { ContactVisibilityService } from './contact-visibility'
import { pickListingOrder, type ListingPlace } from './listing-order'
import { toTowTruckApi, toTowTruckCardApi, toTowTruckCoverageApi } from './tow-truck.mapper'
import type {
  TowTruckApi,
  TowTruckCardApi,
  TowTruckCoverageApi,
  TowTruckInactivePlacementApi,
} from './tow-truck.types'
import { TOW_TRUCK_LIST_DEFAULT_LIMIT } from './tow-trucks.constants'
import { TowTrucksRepository, type TowTruckCardRow } from './tow-trucks.repository'

@Injectable()
export class TowTrucksService {
  private readonly logger = new Logger(TowTrucksService.name)

  constructor(
    private readonly repository: TowTrucksRepository,
    private readonly reviewsRepository: ReviewsRepository,
    private readonly contactVisibility: ContactVisibilityService,
  ) {}

  async list(query: ListTowTrucksQuery): Promise<TowTruckCardApi[]> {
    const limit = query.limit ?? TOW_TRUCK_LIST_DEFAULT_LIMIT

    const trucks = await this.repository.findManyCards({
      citySlug: query.city,
      districtSlug: query.district,
      regionSlug: query.region,
      regionCitySlugs: query.regionCities,
      zoneSlug: query.zone,
      regionZoneSlugs: query.regionZones,
      yerevan: query.yerevan,
      vehicleType: query.vehicleType,
      limit,
      offset: query.offset,
    })

    // Tripwire, not an error: the frontend filters this list client-side, which
    // is only correct while one geography's trucks fit in one response. The day
    // a real query hits the cap, this warning is what says filtering and
    // pagination have to move to the backend — see tow-trucks.constants.ts.
    if (trucks.length === limit) {
      this.logger.warn(
        `Tow truck listing hit the ${limit}-row cap ` +
          `(city=${query.city ?? '-'} district=${query.district ?? '-'} region=${query.region ?? '-'} ` +
          `vehicleType=${query.vehicleType ?? '-'}). ` +
          'Client-side filtering is now hiding results — move filtering/pagination server-side.',
      )
    }

    const cards = await this.withAppStatus(await this.publicCards(trucks))

    return this.ordered(cards, query)
  }

  /**
   * The listing in the order it should be read — but only when the caller
   * asked for one.
   *
   * `?seed=` is what asks. Only the two search pages (a town, a Yerevan
   * district) send it, because they are the only listings that are ABOUT a
   * place: "based here first" needs a here. A marz page, a vehicle-type page
   * and the sitemap get the database's own order, exactly as before.
   *
   * A road corridor sends a seed and no place of its own — `zone` is matched
   * against `serviceAreas`, and nobody is "based in" a corridor. It still
   * shuffles: with an empty place every driver is rank 3, so the whole list is
   * one group and the order is a flat shuffle, which is the right answer there.
   *
   * Ordering runs AFTER the row cap, not in SQL. That is correct while a
   * geography's drivers fit in one response — the assumption this endpoint is
   * already built on, and the one the cap warning above exists to retire. The
   * day pagination moves to the database, this has to move with it, or page 2
   * will be a shuffle of a set the database chose by `createdAt`.
   */
  private ordered(cards: TowTruckCardApi[], query: ListTowTrucksQuery): TowTruckCardApi[] {
    if (query.seed === undefined) return cards

    const place: ListingPlace = {
      citySlug: query.city,
      districtSlug: query.district,
    }

    return pickListingOrder(cards, place, query.seed, query.avoid)
  }

  /**
   * Geography footprint of every active truck, for the region/city/district
   * counters. See `TowTruckCoverageApi` for why this returns per-truck records
   * rather than ready-made counts.
   */
  async getCoverage(): Promise<TowTruckCoverageApi[]> {
    const trucks = await this.repository.findCoverage()
    return trucks.map(toTowTruckCoverageApi)
  }

  async getBySlug(slug: string): Promise<TowTruckApi> {
    const truck = await this.repository.findBySlug(slug)
    if (!truck) {
      throw new NotFoundException('Էվակուատորը չի գտնվել')
    }
    // Masked before anything else touches it — see contact-visibility.ts.
    const [profile] = await this.withAppStatus(
      await this.contactVisibility.apply([toTowTruckApi(truck)], (item) => item.id),
    )
    return profile!
  }

  /**
   * `placement` is null for an active or unknown slug. Wrapped in an object
   * because a bare `null` reaches the client as an empty response body.
   */
  async getInactivePlacement(
    slug: string,
  ): Promise<{ placement: TowTruckInactivePlacementApi | null }> {
    return { placement: await this.repository.findInactivePlacement(slug) }
  }

  /**
   * Cards for a known set of ids, ratings attached — used by the nearest-driver
   * search after PostGIS has decided *which* drivers.
   *
   * Exposed here rather than letting that feature call the repository and the
   * mapper itself, so every card the API ever emits goes through the one path
   * that also attaches ratings. A listing that quietly shipped without them
   * would order differently from every other listing on the site (see
   * `attachRatings` below for why the absence of a rating is meaningful).
   *
   * Returns whatever the ids resolved to, in Postgres' order — the caller owns
   * the ordering, because the caller is the one holding the distances.
   */
  async getCardsByIds(ids: number[]): Promise<TowTruckCardApi[]> {
    const trucks = await this.repository.findCardsByIds(ids)
    return this.withAppStatus(await this.publicCards(trucks))
  }

  /**
   * Rows → the cards a visitor may see: ratings attached, and the contacts of
   * every driver who has not paid replaced by the operator's
   * (`contact-visibility.ts`).
   *
   * The one path every public card goes through — the listings, and through
   * `getCardsByIds` the nearest search and the live search — so a card cannot
   * leave this service with a number its driver has not paid to publish. Both
   * of those searches cache what they get back, which is exactly why the
   * masking happens here and not on the way out of a controller.
   */
  private async publicCards(trucks: TowTruckCardRow[]): Promise<TowTruckCardApi[]> {
    const cards = await this.attachRatings(trucks)
    return this.contactVisibility.apply(cards, (card) => card.id)
  }

  /**
   * «Ազատ է / Զբաղված է» (app-status.ts): one query for the whole page. A
   * driver without the app gets no key. Never fails the listing — if the
   * live-dispatch tables are missing or the query errors, cards go out as before.
   */
  private async withAppStatus<T extends { id: number; appStatus?: AppStatus }>(cards: T[]): Promise<T[]> {
    if (cards.length === 0 || !appStatusEnabled()) return cards
    try {
      const rows = await this.repository.findAppPresence(cards.map((card) => card.id))
      const statusById = new Map(rows.map((row) => [Number(row.towTruckId), appStatusOf(row)]))
      return cards.map((card) => {
        const status = statusById.get(card.id)
        return status ? { ...card, appStatus: status } : card
      })
    } catch (error) {
      this.logger.warn(`App status skipped: ${error instanceof Error ? error.message : String(error)}`)
      return cards
    }
  }


  /**
   * Adds each truck's approved-review aggregate to its card.
   *
   * ONE extra query for the whole page, regardless of its size — the ids are
   * collected first and grouped in Postgres
   * (`ReviewsRepository.groupApprovedByTowTruckIds`). Mapping each truck
   * individually would be an N+1 on the most-requested endpoint in the system.
   *
   * A truck with no approved reviews simply gets no `rating` key. The frontend
   * needs that absence, not a stand-in value: it is what distinguishes "not
   * rated yet" from "rated low" when ordering the listing.
   */
  private async attachRatings(trucks: TowTruckCardRow[]): Promise<TowTruckCardApi[]> {
    if (trucks.length === 0) return []

    // One instant for the whole response. The mapper reads it to decide whether
    // each driver's placement is live, and a `new Date()` per row would let a
    // list straddle an expiry — two drivers in one page answering differently
    // about the same moment.
    const now = new Date()

    const rows = await this.reviewsRepository.groupApprovedByTowTruckIds(
      trucks.map((truck) => truck.id),
    )
    const byTowTruckId = new Map(rows.map((row) => [row.towTruckId, row]))

    return trucks.map((truck) => {
      const row = byTowTruckId.get(truck.id)
      return toTowTruckCardApi(
        truck,
        row ? { average: row.averageRating, count: row.count } : undefined,
        now,
      )
    })
  }
}
