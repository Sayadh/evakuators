import { PaymentKind, Prisma, SubscriptionPaymentStatus } from '@prisma/client'
import { sqlUtc } from '../common/sql-utc'

/**
 * Who the public site lists: an active driver who either works with us on
 * commission or holds a PAID subscription running now.
 *
 * A by-payment-only driver whose period has ended leaves every public read
 * and comes back by itself the moment a payment lands. Nothing is written for
 * either, so there is no sweep to run late and no row to forget to restore.
 * `isActive` stays the admin's switch: it alone stops a sign-in, and this
 * driver must still be able to sign in and pay. Admin reads and the driver's
 * own are exempt. See docs/api-reference.md § "Drivers who work by payment only".
 */
export function paidSubscriptionNow(now: Date): Prisma.SubscriptionPaymentWhereInput {
  return { kind: PaymentKind.SUBSCRIPTION, status: SubscriptionPaymentStatus.PAID, periodEnd: { gt: now } }
}

export function publiclyListed(now: Date): Prisma.TowTruckWhereInput {
  return {
    isActive: true,
    OR: [{ worksOnCommission: true }, { subscriptionPayments: { some: paidSubscriptionNow(now) } }],
  }
}

/** The same rule for raw SQL over `"TowTruck"` aliased `t` */
export function publiclyListedSql(now: Date): Prisma.Sql {
  return Prisma.sql`t."isActive" = true AND (
    t."worksOnCommission" = true
    OR EXISTS (
      SELECT 1 FROM "SubscriptionPayment" p
       WHERE p."towTruckId" = t."id" AND p."kind" = 'SUBSCRIPTION' AND p."status" = 'PAID' AND p."periodEnd" > ${sqlUtc(now)}
    )
  )`
}

/** One driver, from the columns the admin and the driver's own reads already have */
export function isPubliclyListed(
  truck: { isActive: boolean; worksOnCommission: boolean },
  paidThrough: Date | null | undefined,
  now: Date,
): boolean {
  return truck.isActive && (truck.worksOnCommission || (!!paidThrough && paidThrough > now))
}
