/**
 * The subscription plans a driver can buy, and the ONLY place their prices
 * and durations exist.
 *
 * ## Why constants and not a table
 *
 * Same rule as every other never-changing list in this project (CLAUDE.md
 * § "Core architectural decision: where does data live?"): static data lives
 * as typed constants, dynamic business data lives in Postgres. Plans that
 * change roughly never are static. A `SubscriptionPlan` table would need a
 * migration, a seed, an admin CRUD screen and a "what if the row is missing"
 * branch on every read, to hold rows nobody edits.
 *
 * The one thing that genuinely has to be server-side is the PRICE, and it is:
 * this file is backend-only, `CreateSubscriptionPaymentDto` accepts nothing
 * but a plan code, and `SubscriptionsService` reads amount and duration from
 * here. A client cannot state what it intends to pay — it can only name a
 * plan (see `docs/api-reference.md`).
 *
 * ## Why the code is also the id
 *
 * `ONE_MONTH` already identifies a plan uniquely, forever, and reads in a
 * database row and a Telegram message without a join. A uuid would identify
 * the same constants with a value nobody can recognise.
 */

/**
 * One plan since 2026-12: a month, 5 000 ֏. The four-month plan was retired
 * with the change that made the plan buy the driver's own phone number on the
 * site (tow-trucks/contact-visibility.ts) — a single monthly price is the whole
 * offer, and the code is the only one a driver or an admin can still choose.
 *
 * Rows bought under `FOUR_MONTHS` stay as they are: `planCode` is a plain
 * string column, `durationMonths` was copied onto each row, and nothing reads a
 * stored code back through this union.
 */
export type SubscriptionPlanCode = 'ONE_MONTH'

export interface SubscriptionPlan {
  code: SubscriptionPlanCode
  title: string
  description: string
  durationMonths: number
  /**
   * Whole drams. AMD's minor unit is not used in pricing here, and every other
   * price in this project is already an `Int` (see TowTruck's `price*` columns)
   * — so there is no scaling factor to remember anywhere.
   */
  price: number
  currency: 'AMD'
  /** Per-plan selling points, rendered as a list. Only what is true of the plan. */
  features: string[]
}

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = Object.freeze([
  Object.freeze({
    code: 'ONE_MONTH',
    title: 'Ամսական բաժանորդագրություն',
    description: 'Ձեր հեռախոսահամարը կայքում՝ 1 ամսով',
    durationMonths: 1,
    price: 5000,
    currency: 'AMD',
    features: [
      'Ձեր համարը ձեր քարտում և պրոֆիլում',
      'WhatsApp և Telegram կոճակներ',
      'Զանգերը գալիս են ուղիղ ձեզ',
    ],
  }),
] as SubscriptionPlan[])

/** The accepted `planId` values — what `CreateSubscriptionPaymentDto` validates against. */
export const SUBSCRIPTION_PLAN_CODES: readonly SubscriptionPlanCode[] = SUBSCRIPTION_PLANS.map(
  (plan) => plan.code,
)

/**
 * Plan by code, or `undefined` for anything else.
 *
 * Takes a plain `string` on purpose: the DTO has already rejected unknown
 * codes by the time the service calls this, but a stored `planCode` read back
 * from an old row has no such guarantee — a plan retired later must not make
 * that row unreadable.
 */
export function findSubscriptionPlan(code: string): SubscriptionPlan | undefined {
  return SUBSCRIPTION_PLANS.find((plan) => plan.code === code)
}
