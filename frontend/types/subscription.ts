/**
 * Mirrors the backend's `SubscriptionPlanApi` / `SubscriptionPaymentApi`
 * (backend/src/subscriptions/subscription.types.ts). Like every other pair in
 * this monorepo, nothing enforces the match at compile time — the two projects
 * share no code (CLAUDE.md § "Monorepo layout").
 */

/** `id` is the plan's code — the value sent back as `planId`. See backend/src/subscriptions/subscription-plans.ts */
/** One plan since 2026-12 — mirrors backend `subscription-plans.ts` */
export type SubscriptionPlanCode = 'ONE_MONTH'

export interface SubscriptionPlan {
  id: SubscriptionPlanCode
  code: SubscriptionPlanCode
  title: string
  description: string
  durationMonths: number
  /** Whole drams */
  price: number
  currency: string
  features: string[]
}

/**
 * PENDING is the only status anything produces today: pressing «Վճարել»
 * records the intent to buy, no money moves, and nothing is granted — there
 * is no payment provider wired up yet.
 */
export type SubscriptionPaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED'

export interface SubscriptionPayment {
  id: number
  /** Echoed back by the API, which derived it from the JWT — the client never sends it */
  towTruckId: number
  planCode: string
  planTitle: string
  amount: number
  currency: string
  durationMonths: number
  /** ISO datetime */
  periodStart: string
  /** ISO datetime */
  periodEnd: string
  status: SubscriptionPaymentStatus
  /** ISO datetime */
  createdAt: string
}

/**
 * Mirrors backend AdminPendingPaymentApi — one completed payment in the review
 * queue, with who made it. Either product: the subscription fields are present
 * only on a subscription, the placement fields only on a placement, and
 * `planTitle` reads right for both.
 */
export interface AdminPendingPayment {
  id: number
  towTruckId: number
  /** WALLET_TOPUP: money into the driver-app wallet (2026-11-12) — only an amount */
  kind: 'SUBSCRIPTION' | 'PROMOTION' | 'WALLET_TOPUP'
  planTitle: string
  amount: number
  currency: string
  status: SubscriptionPaymentStatus
  /** ISO datetime */
  createdAt: string
  planCode?: string
  durationMonths?: number
  periodStart?: string
  periodEnd?: string
  promotionDays?: number
  promotionScope?: 'HOME' | 'AREA'
  driver: {
    id: number
    name: string
    companyName?: string
    phone: string
  }
}

/** Mirrors backend MySubscriptionStatusApi — what the dashboard decides its gate from */
export interface MySubscriptionStatus {
  status: 'unpaid' | 'paid' | 'due-soon' | 'overdue'
  /** ISO datetime — how far this driver is covered. Undefined = never confirmed. */
  paidUntil?: string
  /** Whole days until `paidUntil`, floored, never negative */
  daysLeft: number
  /**
   * True when the dashboard must show nothing but the payment block.
   *
   * Two independent reasons, and only one of them is billing: an expired
   * subscription (suppressed entirely while `paymentsEnabled` is false — there
   * is no paywall without a way to pay) and DEACTIVATION, which is an admin's
   * decision and locks regardless. So this is NOT always false when
   * `paymentsEnabled` is false.
   */
  locked: boolean
  /**
   * Whether this deployment can take payments at all — false when the backend
   * has no Idram merchant credentials.
   *
   * The whole driver-facing side of subscriptions is hidden while this is
   * false: no «Վճարումներ» block, no reminder dialog, no lock. Asking a driver
   * to pay through a gateway that is not reachable is worse than asking
   * nothing, and the backend refuses nothing in that state either (see
   * SubscriptionActiveGuard), so the two always agree.
   */
  paymentsEnabled: boolean
  /**
   * Whether the public site shows this driver's OWN phone right now — a paid
   * subscription that has not run out. False: every visitor is given the
   * operator's number instead (backend `tow-trucks/contact-visibility.ts`).
   * Money only, unlike `status`, which also counts an admin's deadline.
   */
  contactVisible: boolean
  /**
   * Whether this driver is still listed on the site, and why not.
   *
   * Only `UNPAID` can ever be seen: every other deactivation is refused at
   * login, so that driver never holds a token to ask with.
   */
  isActive: boolean
  deactivationReason?: 'UNPAID' | 'OTHER'
}

/**
 * Where to send the driver, and what to send, to start a payment — mirrors
 * backend PaymentGatewayFormApi.
 *
 * Absent when the environment has no merchant credentials, which is a working
 * deploy that simply cannot take card payments yet.
 */
export interface PaymentGatewayForm {
  provider: string
  action: string
  fields: Record<string, string>
}

/** A created payment, plus the handoff that starts it */
export interface CreatedSubscriptionPayment extends SubscriptionPayment {
  gateway?: PaymentGatewayForm
}

/** Mirrors backend DeactivationReason — why an admin took a driver off the site */
export type DeactivationReason = 'UNPAID' | 'OTHER'
