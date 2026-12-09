import type {
  PaymentKind,
  PromotionScope,
  SubscriptionPaymentStatus,
} from '@prisma/client'
import type { SubscriptionPlanCode } from './subscription-plans'

/** One plan as the driver's dashboard receives it — `id` is the plan code, see subscription-plans.ts */
export interface SubscriptionPlanApi {
  id: SubscriptionPlanCode
  code: SubscriptionPlanCode
  title: string
  description: string
  durationMonths: number
  price: number
  currency: string
  features: string[]
}

/** `GET /my/subscription-plans` — wrapped in `items` so the list can gain metadata without a breaking change */
export interface SubscriptionPlansApi {
  items: SubscriptionPlanApi[]
}

/**
 * One payment as its own driver sees it.
 *
 * `towTruckId` is echoed back deliberately even though the caller is that
 * driver: it is the value the API derived from the JWT, and showing it is how
 * a client can tell it never had to send one.
 */
export interface SubscriptionPaymentApi {
  id: number
  towTruckId: number
  planCode: string
  /** The plan's title at display time, or the bare code if that plan has since been retired */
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
 * One pending request as the admin's queue shows it — the payment, plus just
 * enough of the driver to know who is asking without a second request.
 */
export interface AdminPendingPaymentApi {
  id: number
  towTruckId: number
  /** Which product — the queue shows both, since both are money that arrived */
  kind: PaymentKind
  /**
   * What was bought, as a person reads it: the plan's title for a
   * subscription, «Առաջխաղացում · <product> · N օր» for a placement.
   */
  planTitle: string
  amount: number
  currency: string
  status: SubscriptionPaymentStatus
  /** ISO datetime */
  createdAt: string

  /** SUBSCRIPTION only */
  planCode?: string
  durationMonths?: number
  periodStart?: string
  periodEnd?: string

  /** PROMOTION only */
  promotionDays?: number
  promotionScope?: PromotionScope

  driver: {
    id: number
    name: string
    companyName?: string
    phone: string
  }
}

/** What «Հաստատել» answers with — the row it ticked off, either kind */
export type AdminReviewedPaymentApi = Omit<AdminPendingPaymentApi, 'driver'>

/** `GET /my/subscription-payments/status` — what the dashboard's payments block needs */
export interface MySubscriptionStatusApi {
  /** Whether the site shows the driver's own phone — a PAID period running now */
  contactVisible: boolean
  /** ISO datetime — end of the paid period. Undefined = never paid. */
  paidUntil?: string
  /** Whole days until `paidUntil`, floored, never negative */
  daysLeft: number
  /** Whether this deployment can take payments (Idram credentials set) */
  paymentsEnabled: boolean
  /** False: the driver works by the monthly payment only — see TowTruck.worksOnCommission */
  worksOnCommission: boolean
  /** Whether the site lists the driver now; false for a by-payment-only driver whose period is over */
  listedOnSite: boolean
}

/**
 * Everything the browser needs to hand the driver over to the payment
 * provider: where to POST, and what to POST.
 *
 * Sent as data rather than rendered markup — the browser has to do the POST
 * itself (that is what carries the driver to Idram's page), and a blob of HTML
 * built on the server would be both harder to test and a needless place for
 * markup to go wrong.
 *
 * Absent when the environment has no merchant credentials: that is a working
 * deploy which simply cannot take card payments yet, and the dashboard shows
 * the request as recorded instead of redirecting anywhere.
 */
export interface PaymentGatewayFormApi {
  provider: string
  action: string
  fields: Record<string, string>
}

/** A created payment, plus the handoff that starts it (when a provider is configured) */
export interface CreatedSubscriptionPaymentApi extends SubscriptionPaymentApi {
  gateway?: PaymentGatewayFormApi
}
