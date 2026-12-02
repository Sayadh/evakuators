import { BadRequestException, ConflictException, Inject, Injectable, Logger, forwardRef } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { armeniaDateLabel } from '../common/armenia-day'
import type { AppConfig } from '../config/configuration'
import { UNKNOWN_PLAN_MESSAGE } from './dto/create-subscription-payment.dto'
import { renewalPeriod, subscriptionPeriod } from './subscription-period'
import { isInSubscriptionRollout, parseSubscriptionRollout } from './subscription-rollout'
import type { SubscriptionRollout } from './subscription-rollout'
import { findSubscriptionPlan, SUBSCRIPTION_PLANS } from './subscription-plans'
import { toSubscriptionPaymentApi, toSubscriptionPlanApi } from './subscription.mapper'
import { derivePaymentStatus, isLockedOut, PAYMENT_DUE_SOON_WITHIN_DAYS } from './subscription-status'
import type {
  CreatedSubscriptionPaymentApi,
  MySubscriptionStatusApi,
  SubscriptionPaymentApi,
  SubscriptionPlansApi,
} from './subscription.types'
import { IdramService } from '../idram/idram.service'
import { TowTrucksRepository } from '../tow-trucks/tow-trucks.repository'
import { ListingRestorationService } from './listing-restoration.service'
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

/**
 * Refuses a driver who is comfortably covered — the guard against paying
 * twice by accident, on the button and here.
 *
 * ## Why `'paid'` and not "any coverage at all"
 *
 * The refusal is keyed on the STATUS, so it lifts by itself inside the
 * `due-soon` window (`PAYMENT_DUE_SOON_WITHIN_DAYS`, 5 days). That window is
 * already the one where the dashboard tells a driver to pay, so the rule reads
 * as one sentence: you can pay exactly when we are asking you to.
 *
 * Blocking on `paidUntil > now` instead would mean nobody could ever renew
 * BEFORE running out — every driver would have to lapse, get locked out, and
 * pay from behind the paywall, once a month, forever. Guarding against a
 * double payment is not worth manufacturing a monthly outage for everyone.
 *
 * ## Creation only, never confirmation
 *
 * This refuses to START a payment. It must never refuse to CREDIT one: by the
 * time a confirmation arrives the money has moved, and the only honest thing
 * to do with a real payment is extend the driver's coverage (`renewalPeriod`).
 * Refusing there would take someone's money and give them nothing.
 */
function alreadyCoveredMessage(paidUntil: Date | null): string {
  const until = paidUntil ? ` մինչև ${armeniaDateLabel(paidUntil)}` : ''
  return (
    `Ձեր բաժանորդագրությունն արդեն ակտիվ է${until}։ ` +
    `Նոր վճարում կարող եք կատարել ժամկետի ավարտից ${PAYMENT_DUE_SOON_WITHIN_DAYS} օր առաջ`
  )
}

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name)

  constructor(
    private readonly subscriptionsRepository: SubscriptionsRepository,
    // Read for the deactivation half of getMyStatus. The write that puts a
    // paid driver back on the site now lives in `ListingRestorationService`,
    // because the admin's cash-payment path has to do exactly the same thing
    // and a copy would be a copy that drifts.
    private readonly towTrucksRepository: TowTrucksRepository,
    private readonly listingRestoration: ListingRestorationService,
    // forwardRef: a real cycle, declared rather than broken. Creating a
    // payment needs the provider's handoff form, and the provider's callback
    // needs confirmPayment() here — the alternative is a second round trip
    // from the browser, or a copy of the confirmation rules on the Idram side.
    @Inject(forwardRef(() => IdramService))
    private readonly idram: IdramService,
    config: ConfigService,
  ) {
    this.rollout = parseSubscriptionRollout(
      config.getOrThrow<AppConfig['subscriptions']>('subscriptions').pilotTowTruckIds,
    )
  }

  /**
   * Who the driver-facing side is switched on for — see
   * `subscription-rollout.ts`. Read once at construction: it is env, it cannot
   * change without a restart, and `getMyStatus` runs on every dashboard load.
   */
  private readonly rollout: SubscriptionRollout

  /** Synchronous on purpose — the plans are constants, there is nothing to await (see subscription-plans.ts) */
  listPlans(): SubscriptionPlansApi {
    return { items: SUBSCRIPTION_PLANS.map(toSubscriptionPlanApi) }
  }

  listMyPayments(towTruckId: number): Promise<SubscriptionPaymentApi[]> {
    return this.subscriptionsRepository
      .findOwn(towTruckId)
      .then((payments) => payments.map(toSubscriptionPaymentApi))
  }

  /**
   * Where this driver stands, for the dashboard's gate.
   *
   * Computed here rather than sent as raw payments for the frontend to reduce:
   * the rule that decides "locked" is the same one `SubscriptionActiveGuard`
   * enforces at the API, and a second copy of it in the browser is how the two
   * end up disagreeing about whether someone may edit their profile.
   */
  async getMyStatus(towTruckId: number): Promise<MySubscriptionStatusApi> {
    const [coverage, towTruck] = await Promise.all([
      this.subscriptionsRepository.findCoverage([towTruckId]),
      this.towTrucksRepository.findStatusById(towTruckId),
    ])
    const coveredUntil = coverage.get(towTruckId)?.coveredUntil ?? null
    const paidThrough = coverage.get(towTruckId)?.paidThrough ?? null
    const status = derivePaymentStatus(coveredUntil)
    // Both halves, exactly as SubscriptionActiveGuard computes them: a
    // gateway to pay through, and this driver being inside the rollout. If
    // these two ever diverge, a driver sees a paywall the API does not
    // enforce — or, far worse, the reverse.
    const paymentsEnabled =
      this.idram.isConfigured && isInSubscriptionRollout(this.rollout, towTruckId)

    return {
      status,
      // Named `paidUntil` on the wire since before deadlines existed. From
      // the driver's side the question it answers is unchanged — "what is my
      // date" — and renaming it would break the dashboard for a word.
      paidUntil: coveredUntil?.toISOString(),
      daysLeft: daysUntil(coveredUntil),
      // Two independent reasons to lock, and only one of them is about money.
      //
      // The expiry half is gated on `paymentsEnabled` for the same reason
      // SubscriptionActiveGuard is: with no gateway there is no way to pay, so
      // a lock would be a dead end — and the backfill makes every driver who
      // predates this feature read as `overdue` on the deploy that ships it.
      //
      // Deactivation is NOT gated. A deactivated driver is off the site
      // whatever their period says, that is an admin's decision rather than a
      // billing state, and the dashboard has the same one thing to offer them
      // either way.
      locked: (paymentsEnabled && isLockedOut(status)) || towTruck?.isActive === false,
      paymentsEnabled,
      // Money only — the same rule the public site applies (contact-visibility.ts)
      contactVisible: paidThrough !== null && paidThrough.getTime() > Date.now(),
      isActive: towTruck?.isActive ?? false,
      deactivationReason: towTruck?.deactivationReason ?? undefined,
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

    await this.listingRestoration.afterPayment(payment.towTruckId)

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

    const coverage = await this.subscriptionsRepository.findCoverage([towTruckId])
    // Money, not coverage (2026-12). The plan buys the driver's phone on the
    // site, and an admin's deadline does not put it there
    // (tow-trucks/contact-visibility.ts) — so a deadline set further ahead than
    // the warning window must not stop a driver from paying for the number
    // they cannot see. What this still refuses is paying twice: real money
    // with more than the warning window left. A renewal inside that window
    // stacks onto `paidThrough` in `confirm`, so paying early loses nothing.
    const paidThrough = coverage.get(towTruckId)?.paidThrough ?? null
    if (derivePaymentStatus(paidThrough) === 'paid') {
      throw new ConflictException(alreadyCoveredMessage(paidThrough))
    }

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
