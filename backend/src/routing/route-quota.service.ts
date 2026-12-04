import { Injectable, Logger } from '@nestjs/common'
import { armeniaDateKey } from '../common/armenia-day'
import { adminSearchDailyShare, ROUTE_ORS_SITE_DAILY_SHARE } from './routing.constants'

/**
 * How many OpenRouteService matrix calls this app has made today, against the
 * real daily cap on the ORS key in use.
 *
 * ## What this replaced
 *
 * An earlier version tracked a per-IP daily ceiling (40/address). It was
 * removed: `req.ip` is not the thing that runs out — the platform's ONE
 * shared ORS budget is — and a per-IP cap set low enough to bite still let a
 * modest number of distinct addresses collectively blow through that shared
 * budget, while a per-IP cap set high enough not to bite protected nothing.
 * This counts the quantity that actually needs protecting: total matrix
 * calls made today, platform-wide. See `ROUTE_ORS_DAILY_QUOTA` and
 * docs/nearest-search.md.
 *
 * ## What happens at the cap: nothing is refused
 *
 * `NearestService` treats "no budget left" exactly like "the matrix call
 * failed" — it skips the call and serves straight-line distances,
 * `routed: false`, the same page state a visitor already sees whenever ORS
 * is unreachable. There is no 429 for this and never was one for a visitor
 * to hit: running out of a shared daily budget is not any one person's doing.
 *
 * ## Counted on attempts, not successes
 *
 * `consume()` is called once per matrix call this app is about to make,
 * before the network request goes out. A call that times out or gets back a
 * 5xx still used up a slot against ORS's own real daily counter, so waiting
 * to see whether the call succeeded before counting it would let the app keep
 * trying past the point ORS has already cut it off.
 *
 * ## Two buckets
 *
 * `site` — visitors' `/evakuator` searches; `admin` — the /admin/nearest
 * search. Separate so a busy day on the website never leaves the operator
 * without road distances (see `ROUTE_ORS_SITE_DAILY_SHARE`).
 *
 * ## In-memory, day is the eviction policy
 *
 * Same shape as `NearestCacheService` and the analytics module: one PM2
 * instance (`instances: 1`), so a process-local counter is a real one, not a
 * partial one. A restart resets it to zero, which is the safe direction to be
 * wrong in — fewer calls will actually have been made than a fresh counter
 * claims, never more.
 */
export type RouteQuotaBucket = 'site' | 'admin'

@Injectable()
export class RouteQuotaService {
  private readonly logger = new Logger(RouteQuotaService.name)
  private readonly limits: Record<RouteQuotaBucket, number> = {
    site: ROUTE_ORS_SITE_DAILY_SHARE,
    admin: adminSearchDailyShare(),
  }
  private currentDateKey = ''
  private calls: Record<RouteQuotaBucket, number> = { site: 0, admin: 0 }

  /** Is there budget left in this bucket for one more matrix call today? Call `consume()` right before the call. */
  hasRemaining(bucket: RouteQuotaBucket, now: Date = new Date()): boolean {
    this.rolloverIfNewDay(now)
    return this.calls[bucket] < this.limits[bucket]
  }

  /** Records one matrix call attempt against today's budget — attempts, because ORS counts them too */
  consume(bucket: RouteQuotaBucket, now: Date = new Date()): void {
    this.rolloverIfNewDay(now)
    this.calls[bucket] += 1
    if (this.calls[bucket] === this.limits[bucket]) {
      this.logger.warn(
        `ORS routing budget for ${bucket} reached (${this.limits[bucket]}/day) — ` +
          'remaining searches today fall back to straight-line distances.',
      )
    }
  }

  limit(bucket: RouteQuotaBucket): number {
    return this.limits[bucket]
  }

  /** Calls made today in this bucket */
  today(bucket: RouteQuotaBucket): number {
    return this.calls[bucket]
  }

  private rolloverIfNewDay(now: Date): void {
    const today = armeniaDateKey(now)
    if (today === this.currentDateKey) return
    this.currentDateKey = today
    this.calls = { site: 0, admin: 0 }
  }
}
