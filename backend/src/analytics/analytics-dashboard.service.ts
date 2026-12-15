import { Injectable, NotFoundException } from '@nestjs/common'
import { ReferralsRepository } from '../referrals/referrals.repository'
import { ReviewsRepository } from '../reviews/reviews.repository'
import { ContactVisibilityService } from '../tow-trucks/contact-visibility'
import { TowTrucksRepository } from '../tow-trucks/tow-trucks.repository'
import { AnalyticsClock } from './analytics-clock.service'
import { ANALYTICS_SITE_WIDE_CALLER_EVENT_TYPE } from './analytics.constants'
import { AnalyticsPeriod, AnalyticsReviewStatus, SiteEventType } from './analytics.enums'
import {
  toAnalyticsReviewApi,
  toChartPoints,
  toEventTotals,
  toRatingCounters,
  toRatingDistribution,
  toReviewCounters,
  toSiteEventTotals,
} from './analytics.mapper'
import { AnalyticsRepository } from './analytics.repository'
import { SiteAnalyticsRepository } from './site-analytics.repository'
import type {
  AnalyticsChartsApi,
  AnalyticsOverviewApi,
  AnalyticsRatingsApi,
  AnalyticsReviewsApi,
  SiteAnalyticsOverviewApi,
} from './analytics.types'
import { buildDateKeyRange, dateKeyRangeToInstants } from './analytics.utils'

/**
 * The READ half of the module.
 *
 * Every method takes an already-authorised `towTruckId`. That is the core
 * security property of this design: the service has no notion of "the current
 * user", cannot be asked for "all trucks", and physically cannot return data
 * for a truck other than the id it was handed. Deciding *which* id a caller is
 * allowed to pass is the controllers' job — the driver controller reads it from
 * the JWT and never from user input, the admin controller reads it from the URL
 * behind AdminJwtGuard. One service, two authorisation models, zero duplicated
 * aggregation logic.
 */
@Injectable()
export class AnalyticsDashboardService {
  constructor(
    private readonly analyticsRepository: AnalyticsRepository,
    private readonly siteAnalyticsRepository: SiteAnalyticsRepository,
    private readonly reviewsRepository: ReviewsRepository,
    private readonly towTrucksRepository: TowTrucksRepository,
    private readonly clock: AnalyticsClock,
    // Read-only: referrals are written from /admin/drivers, never here.
    private readonly referralsRepository: ReferralsRepository,
    private readonly contactVisibility: ContactVisibilityService,
  ) {}

  /**
   * Site-wide traffic for the admin panel: how many people opened the site, and
   * how many opened the Free Routes page.
   *
   * No `towTruckId` anywhere — this is the one report in the module that isn't
   * scoped to a driver, which is exactly why it is admin-only (see
   * AdminSiteAnalyticsController).
   *
   * `totals` and `uniqueVisitors` answer different questions and the admin
   * panel shows both, same asymmetry as getOverview() above: totals sums the
   * *daily* deduplicated counts (a person returning on three days counts
   * three times — that's "visits"), uniqueVisitors is distinct people across
   * the whole window (that person counts once — that's "reach").
   *
   * `callers` is a third, separate question, answered from a different table:
   * `SiteVisitorDay`/`SiteDailyStat` only ever recorded `SITE_VISIT` and
   * `FREE_ROUTES_VIEW` — a phone click is a per-truck event, written to
   * `AnalyticsVisitorDay`/`AnalyticsDailyStat` instead (see
   * `docs/analytics.md`). Read platform-wide via
   * `countUniqueVisitorsSiteWide`/`sumEventTypeSiteWide` rather than a
   * `towTruckId`-scoped call, which is why it comes from
   * `analyticsRepository`, not `siteAnalyticsRepository`, below.
   */
  async getSiteOverview(period: AnalyticsPeriod): Promise<SiteAnalyticsOverviewApi> {
    const range = this.clock.resolveRange(period)

    const [
      periodRows,
      allTimeRows,
      uniqueVisits,
      uniqueFreeRoutes,
      uniqueCallers,
      totalCalls,
      allTimeTotalCalls,
    ] = await Promise.all([
      this.siteAnalyticsRepository.sumByEventType(range),
      this.siteAnalyticsRepository.sumByEventType(),
      this.siteAnalyticsRepository.countUniqueVisitors(SiteEventType.SITE_VISIT, range),
      this.siteAnalyticsRepository.countUniqueVisitors(SiteEventType.FREE_ROUTES_VIEW, range),
      this.analyticsRepository.countUniqueVisitorsSiteWide(
        ANALYTICS_SITE_WIDE_CALLER_EVENT_TYPE,
        range,
      ),
      this.analyticsRepository.sumEventTypeSiteWide(ANALYTICS_SITE_WIDE_CALLER_EVENT_TYPE, range),
      this.analyticsRepository.sumEventTypeSiteWide(ANALYTICS_SITE_WIDE_CALLER_EVENT_TYPE),
    ])

    return {
      range,
      totals: toSiteEventTotals(periodRows),
      uniqueVisitors: {
        [SiteEventType.SITE_VISIT]: uniqueVisits,
        [SiteEventType.FREE_ROUTES_VIEW]: uniqueFreeRoutes,
      },
      allTimeTotals: toSiteEventTotals(allTimeRows),
      callers: { uniqueCallers, totalCalls, allTimeTotalCalls },
    }
  }

  /**
   * Overview cards + customer activity.
   *
   * Independent queries, issued concurrently:
   *
   * - period totals: one grouped read of the aggregate table
   * - all-time totals: same read without a date filter
   * - review/rating counters: one grouped read of Review
   * - referrals per source, in the period and over all time
   * - whether the card shows the driver's own number (same read as getCharts)
   */
  async getOverview(towTruckId: number, period: AnalyticsPeriod): Promise<AnalyticsOverviewApi> {
    const range = this.clock.resolveRange(period)

    const [periodRows, allTimeRows, reviewStats, referralsInPeriod, referralsAllTime, contactVisible] = await Promise.all([
      this.analyticsRepository.sumByEventType(towTruckId, range),
      this.analyticsRepository.sumByEventType(towTruckId),
      this.reviewsRepository.groupStatsByApproval(towTruckId),
      // A referral at 01:00 Armenia time belongs to that Armenia day, not the UTC one
      this.referralsRepository.countBySource(towTruckId, dateKeyRangeToInstants(range.from, range.to)),
      this.referralsRepository.countBySource(towTruckId),
      this.contactVisibility.isVisible(towTruckId),
    ])

    return {
      range,
      totals: toEventTotals(periodRows),
      allTimeTotals: toEventTotals(allTimeRows),
      reviews: toReviewCounters(reviewStats),
      ratings: toRatingCounters(reviewStats),
      referrals: {
        site: { period: referralsInPeriod.site, allTime: referralsAllTime.site },
        admin: { period: referralsInPeriod.admin, allTime: referralsAllTime.admin },
      },
      contactVisible,
    }
  }


  /**
   * Daily series for the 7/30/90-day charts.
   *
   * The date axis is generated from the range, not from the returned rows, and
   * the mapper zero-fills it — so the frontend chart never has to guess at
   * gaps, and a quiet week renders as a flat line rather than a straight jump
   * between two distant points.
   */
  async getCharts(towTruckId: number, period: AnalyticsPeriod): Promise<AnalyticsChartsApi> {
    const range = this.clock.resolveRange(period)
    const [rows, contactVisible] = await Promise.all([
      this.analyticsRepository.findDailyStats(towTruckId, range),
      this.contactVisibility.isVisible(towTruckId),
    ])

    return {
      range,
      points: toChartPoints(rows, buildDateKeyRange(range.from, range.to)),
      contactVisible,
    }
  }

  /**
   * The driver's own reviews, including ones still awaiting moderation.
   *
   * Deliberately not period-scoped: a review from four months ago is still the
   * driver's current reputation, unlike a page view.
   */
  async getReviews(
    towTruckId: number,
    status: AnalyticsReviewStatus,
    limit: number,
  ): Promise<AnalyticsReviewsApi> {
    const [items, stats] = await Promise.all([
      this.reviewsRepository.findAllByTowTruckId(towTruckId, {
        isApproved: this.toApprovalFilter(status),
        limit,
      }),
      this.reviewsRepository.groupStatsByApproval(towTruckId),
    ])

    return {
      counters: toReviewCounters(stats),
      items: items.map(toAnalyticsReviewApi),
    }
  }

  /** Star distribution 1→5, split confirmed vs pending, plus the same averages */
  async getRatings(towTruckId: number): Promise<AnalyticsRatingsApi> {
    const [stats, buckets] = await Promise.all([
      this.reviewsRepository.groupStatsByApproval(towTruckId),
      this.reviewsRepository.groupByRating(towTruckId),
    ])

    return {
      counters: toRatingCounters(stats),
      distribution: toRatingDistribution(buckets),
    }
  }

  /**
   * Driver entry point: re-checks `isActive` on every call, matching
   * MyTowTruckService/FreeRoutesService. A driver deactivated mid-session holds
   * a technically-valid 30-day JWT, and it must stop working immediately rather
   * than at expiry.
   */
  async assertDriverCanRead(towTruckId: number): Promise<void> {
    const towTruck = await this.towTrucksRepository.findStatusById(towTruckId)
    if (!towTruck) throw new NotFoundException('Ձեր պրոֆիլը չի գտնվել')
    if (!towTruck.isActive) {
      throw new NotFoundException('Ձեր պրոֆիլն ապաակտիվացված է, դիմեք admin-ին')
    }
  }

  /**
   * Admin entry point: existence only. An admin explicitly *should* be able to
   * inspect a deactivated truck's numbers — that history is usually why they
   * deactivated it.
   */
  async assertTowTruckExists(towTruckId: number): Promise<void> {
    const towTruck = await this.towTrucksRepository.findStatusById(towTruckId)
    if (!towTruck) throw new NotFoundException('Էվակուատորը չի գտնվել')
  }

  /** `undefined` means "no filter" — Prisma then omits the isApproved clause */
  private toApprovalFilter(status: AnalyticsReviewStatus): boolean | undefined {
    if (status === AnalyticsReviewStatus.Confirmed) return true
    if (status === AnalyticsReviewStatus.Pending) return false
    return undefined
  }
}
