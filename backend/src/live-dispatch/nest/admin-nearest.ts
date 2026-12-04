/**
 * /admin/nearest-drivers — the operator types a customer's coordinates and gets
 * the closest drivers, measured from where each one really is: a driver who is
 * available in the app by their fresh GPS position, everyone else by the base
 * parking in their profile. Unpaid drivers are included (the operator sees real
 * numbers); manipulator and heavy-duty trucks are not, like the public search.
 * See docs/nearest-search.md § "Admin nearest-drivers search".
 */
import { Body, Controller, Header, HttpCode, HttpStatus, Injectable, Logger, Post, UseGuards } from '@nestjs/common'
import { AdminJwtGuard } from '../../admin-auth/admin-jwt.guard'
import { AdminDriversService, type AdminDriverApi } from '../../admin/admin-drivers.service'
import { assertWithinArmenia, IsLatitudeValue, IsLongitudeValue } from '../../common/coordinates'
import { NEAREST_CANDIDATE_LIMIT, NEAREST_RADIUS_METERS } from '../../nearest/nearest.constants'
import { NearestRepository } from '../../nearest/nearest.repository'
import { RouteMatrixService, type RouteMatrixEntry } from '../../routing/route-matrix.service'
import { RouteQuotaService } from '../../routing/route-quota.service'
import { PostgisLiveQuery } from '../public/nearby-live.service'
import { LiveDispatchRuntimeHolder } from './runtime.provider'

export const ADMIN_NEAREST_LIMIT = 15

export class AdminNearestDto {
  @IsLatitudeValue()
  latitude!: number

  @IsLongitudeValue()
  longitude!: number
}

export interface DriverPosition {
  towTruckId: number
  latitude: number
  longitude: number
  straightLineMeters: number
  /** Set for a live app position */
  gpsAgeSeconds?: number
}

export interface AdminNearestItemApi {
  driver: AdminDriverApi
  /** Where the distance is measured from */
  position: 'APP' | 'BASE'
  gpsAgeSeconds?: number
  straightLineMeters: number
  roadMeters?: number
  durationSeconds?: number
}

export interface AdminNearestApi {
  items: AdminNearestItemApi[]
  /** False when road figures could not be had (no ORS key, daily budget spent, provider down) */
  routed: boolean
}

/** One position per driver — a live one replaces the base — closest first by straight line. Pure. */
export function mergePositions(base: DriverPosition[], live: DriverPosition[], limit: number): DriverPosition[] {
  const byDriver = new Map(base.map((position) => [position.towTruckId, position]))
  for (const position of live) byDriver.set(position.towTruckId, position)
  return [...byDriver.values()].sort((a, b) => a.straightLineMeters - b.straightLineMeters).slice(0, limit)
}

/** Shortest drive first; anyone without a road figure after them, by straight line. Pure. */
export function rankNearest(items: AdminNearestItemApi[]): AdminNearestItemApi[] {
  return [...items].sort((a, b) => {
    const aTime = a.durationSeconds ?? Number.POSITIVE_INFINITY
    const bTime = b.durationSeconds ?? Number.POSITIVE_INFINITY
    return aTime - bTime || a.straightLineMeters - b.straightLineMeters
  })
}

@Injectable()
export class AdminNearestService {
  private readonly logger = new Logger(AdminNearestService.name)
  private readonly liveQuery = new PostgisLiveQuery()

  constructor(
    private readonly holder: LiveDispatchRuntimeHolder,
    private readonly nearestRepository: NearestRepository,
    private readonly drivers: AdminDriversService,
    private readonly routeMatrix: RouteMatrixService,
    private readonly quota: RouteQuotaService,
  ) {}

  async search(latitude: number, longitude: number): Promise<AdminNearestApi> {
    assertWithinArmenia(latitude, longitude)

    const [base, live] = await Promise.all([
      this.nearestRepository.findNearestCandidates(latitude, longitude, NEAREST_RADIUS_METERS, NEAREST_CANDIDATE_LIMIT),
      this.livePositions(latitude, longitude),
    ])
    const positions = mergePositions(
      base.map((row) => ({ towTruckId: row.id, latitude: row.latitude, longitude: row.longitude, straightLineMeters: row.straightLineMeters })),
      live,
      ADMIN_NEAREST_LIMIT,
    )
    if (positions.length === 0) return { items: [], routed: false }

    const [drivers, matrix] = await Promise.all([
      this.drivers.byIds(positions.map((position) => position.towTruckId)),
      this.roads(latitude, longitude, positions),
    ])

    const items = positions.flatMap((position, index): AdminNearestItemApi[] => {
      const driver = drivers.get(position.towTruckId)
      if (!driver) return []
      const road = matrix?.[index]
      return [
        {
          driver,
          position: position.gpsAgeSeconds === undefined ? 'BASE' : 'APP',
          ...(position.gpsAgeSeconds === undefined ? {} : { gpsAgeSeconds: Math.round(position.gpsAgeSeconds) }),
          straightLineMeters: Math.round(position.straightLineMeters),
          ...(road ? { roadMeters: Math.round(road.meters), durationSeconds: Math.round(road.seconds) } : {}),
        },
      ]
    })
    return { items: rankNearest(items), routed: items.some((item) => item.durationSeconds !== undefined) }
  }

  /** Available app drivers with a usable GPS fix. Never fails the search: without it everyone is at their base. */
  private async livePositions(latitude: number, longitude: number): Promise<DriverPosition[]> {
    try {
      const rt = this.holder.runtime
      const found = await this.liveQuery.find(
        rt.db,
        { latitude, longitude },
        NEAREST_RADIUS_METERS,
        NEAREST_CANDIDATE_LIMIT,
        await rt.settings.get(),
      )
      return found.map((candidate) => ({
        towTruckId: candidate.towTruckId,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        straightLineMeters: candidate.straightLineMeters,
        gpsAgeSeconds: candidate.gpsAgeSeconds,
      }))
    } catch (error) {
      this.logger.warn(`Live positions skipped: ${error instanceof Error ? error.message : String(error)}`)
      return []
    }
  }

  /** One matrix call from the admin share of the ORS key; null means straight lines only */
  private async roads(latitude: number, longitude: number, positions: DriverPosition[]): Promise<(RouteMatrixEntry | null)[] | null> {
    if (!this.quota.hasRemaining('admin')) return null
    this.quota.consume('admin')
    return this.routeMatrix.matrix(
      { latitude, longitude },
      positions.map((position) => ({ latitude: position.latitude, longitude: position.longitude })),
    )
  }
}

@UseGuards(AdminJwtGuard)
@Controller('admin/nearest-drivers')
export class AdminNearestController {
  constructor(private readonly service: AdminNearestService) {}

  /** POST so the customer's position stays out of nginx's access log */
  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  search(@Body() dto: AdminNearestDto): Promise<AdminNearestApi> {
    return this.service.search(dto.latitude, dto.longitude)
  }
}
