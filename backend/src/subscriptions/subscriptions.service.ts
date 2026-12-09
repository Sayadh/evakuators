import { BadRequestException, Inject, Injectable, Logger, forwardRef } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { AppConfig } from '../config/configuration'
import { UNKNOWN_PLAN_MESSAGE } from './dto/create-subscription-payment.dto'
import { renewalPeriod, subscriptionPeriod } from './subscription-period'
import { findSubscriptionPlan, SUBSCRIPTION_PLANS } from './subscription-plans'
import { toSubscriptionPaymentApi, toSubscriptionPlanApi } from './subscription.mapper'
import { derivePaymentStatus } from './subscription-status'
import { isPubliclyListed } from '../tow-trucks/public-listing'
import type {
  CreatedSubscriptionPaymentApi,
  MySubscriptionStatusApi,
  SubscriptionPaymentApi,
  SubscriptionPlansApi,
} from './subscription.types'
import { IdramService } from '../idram/idram.service'
import { SubscriptionsRepository, isSubscriptionPayment } from './subscriptions.repository'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Whole days from now until `until`, floored and never negative — what the
 * dashboard's warning counts down ("5 days left"). Null coverage and a date
 * already past both read as 0, which is what a driver with nothing left has.
 */
function daysUntil(until: Date | null): number {
  if (until === null) return 0
  return Math.max(0, Math.floor((until.getTime() - Date.now()) / DAY_MS))
}

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name)
  private readonly contactsPaidOnly: boolean

  constructor(
    private readonly subscriptionsRepository: SubscriptionsRepository,
    // forwardRef: a real cycle, declared rather than broken. Creating a
    // payment needs the provider's handoff form, and the provider's callback
    // needs confirmPayment() here.
    @Inject(forwardRef(() => IdramService))
    private readonly idram: IdramService,
    config: ConfigService,
  ) {
    this.contactsPaidOnly = config.getOrThrow<AppConfig['contactsPaidOnly']>('contactsPaidOnly')
  }

  /** Synchronous on purpose — the plans are constants, there is nothing to await (see subscription-plans.ts) */
  listPlans(): SubscriptionPlansApi {
    return { items: SUBSCRIPTION_PLANS.map(toSubscriptionPlanApi) }
  }

  listMyPayments(towTruckId: number): Promise<SubscriptionPaymentApi[]> {
    return this.subscriptionsRepository
      .findOwn(towTruckId)
      .then((payments) => payments.map(toSubscriptionPaymentApi))
  }

  /** Whether the site shows this driver's own phone, and until when */
  async getMyStatus(towTruckId: number): Promise<MySubscriptionStatusApi> {
    const [coverage, terms] = await Promise.all([
      this.subscriptionsRepository.findCoverage([towTruckId]),
      this.subscriptionsRepository.findListingTerms(towTruckId),
    ])
    const paidThrough = coverage.get(towTruckId)?.paidThrough ?? null
    const worksOnCommission = terms?.worksOnCommission ?? true
    return {
      contactVisible: !this.contactsPaidOnly || derivePaymentStatus(paidThrough) === 'paid',
      paidUntil: paidThrough?.toISOString(),
      daysLeft: daysUntil(paidThrough),
      paymentsEnabled: this.idram.isConfigured,
      worksOnCommission,
      listedOnSite: terms ? isPubliclyListed(terms, paidThrough, new Date()) : false,
    }
  }

  /**
   * The ONE place a payment becomes PAID.
   *
   * Three callers today and more later — an admin confirming a request, an
   * admin recording money that arrived offline, and Idram's own callback —
   * and they must not each grow their own version of this. What is easy to
   * get subtly different, and expensive when it is:
   *
   * - the period is RECOMPUTED here, never taken from the row (that value was
   *   a quote — see `renewalPeriod`);
   * - it EXTENDS live coverage instead of restarting it, so a driver who pays
   *   early is not punished for it;
   * - the PENDING → PAID move is guarded on the current status inside a single
   *   statement, so two confirmations racing produce one paid month, not two.
   *
   * Returns null when the row was already decided — which the caller must
   * treat as information, not an error: for a gateway retry it means "already
   * done, say OK", and for an admin it means "someone got here first".
   */
  async confirmPayment(
    paymentId: number,
    source?: { provider: string; transactionId: string },
  ): Promise<SubscriptionPaymentApi | null> {
    const payment = await this.subscriptionsRepository.findById(paymentId)
    if (!payment) return null
    // A bill number alone says nothing about what was bought. A placement is
    // confirmed by `PromotionsService`, which grants days at the top of a page
    // rather than months of access — reaching this method with one would mean
    // the caller routed it wrong, so it is refused rather than guessed at.
    if (!isSubscriptionPayment(payment)) return null

    // The coverage read, the date arithmetic and the write all happen inside
    // one transaction, serialised per driver — see the comment on
    // `confirm()`. Doing them here, as three round trips, let two
    // confirmations for one driver both read the same `paidUntil` and both
    // grant the same period: two payments, one month of coverage.
    const confirmed = await this.subscriptionsRepository.confirm(
      paymentId,
      payment.towTruckId,
      payment.durationMonths,
      renewalPeriod,
      source,
    )
    if (!confirmed) return null
    const period = { start: confirmed.periodStart, end: confirmed.periodEnd }

    this.logger.warn(
      `Subscription payment #${paymentId} confirmed for TowTruck #${payment.towTruckId}: ` +
        `${payment.planCode}, ${payment.amount} ${payment.currency}, covered until ` +
        `${period.end.toISOString()}${source ? ` (${source.provider} ${source.transactionId})` : ''}`,
    )

    return toSubscriptionPaymentApi(confirmed)
  }

  /**
   * Records that this driver wants this plan. **No money moves here** — there
   * is no payment provider wired up yet, so the row is PENDING and grants
   * nothing (see SubscriptionPaymentStatus in schema.prisma).
   *
   * `towTruckId` comes from the JWT, never from the body — the caller cannot
   * even express a request to pay on someone else's behalf. Price and duration
   * come from `subscription-plans.ts` and are COPIED onto the row, so a later
   * price change cannot rewrite what this driver was quoted.
   *
   * Nothing here deduplicates a double-press into one row. Two identical
   * PENDING rows cost nothing and grant nothing, and real idempotency needs a
   * key that only the payment provider can supply (its transaction id) — so
   * it belongs with that step, not as a guess made now. The dashboard button
   * is disabled while the request is in flight, which is what actually stops
   * the common case.
   */
  async createPayment(towTruckId: number, planId: string): Promise<CreatedSubscriptionPaymentApi> {
    const plan = findSubscriptionPlan(planId)
    // Defense in depth: CreateSubscriptionPaymentDto's @IsIn has already
    // rejected anything else. This exists so the service is still safe when
    // called from somewhere that isn't that controller.
    if (!plan) throw new BadRequestException(UNKNOWN_PLAN_MESSAGE)

    const period = subscriptionPeriod(new Date(), plan.durationMonths)
    const payment = await this.subscriptionsRepository.create(towTruckId, {
      planCode: plan.code,
      amount: plan.price,
      currency: plan.currency,
      durationMonths: plan.durationMonths,
      periodStart: period.start,
      periodEnd: period.end,
    })

    this.logger.log(
      `Subscription payment #${payment.id} requested by TowTruck #${towTruckId}: ${plan.code}, ${plan.price} ${plan.currency} (PENDING)`,
    )
    return {
      ...toSubscriptionPaymentApi(payment),
      // The row exists BEFORE the driver is handed over, and that ordering is
      // required rather than convenient: the provider's first callback asks
      // whether this bill is a real order, and there would be nothing to
      // answer with otherwise.
      gateway: this.idram.paymentForm(payment.id, plan.price, plan.title),
    }
  }
}
