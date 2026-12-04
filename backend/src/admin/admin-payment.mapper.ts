import { derivePaymentStatus, type PaymentStatus } from '../subscriptions/subscription-status'

/**
 * The `/admin/payments` list shape.
 *
 * The status itself is no longer decided here: it comes from
 * `subscriptions/subscription-status.ts`, off the END of the driver's paid
 * subscription period, because a day-count since "last marked" cannot express
 * a 4-month plan (that file's doc comment has the full argument). This module
 * is now just the projection the admin page reads.
 */
export { derivePaymentStatus }
export type { PaymentStatus }

/**
 * What the subscriptions side knows about one driver, as
 * `AdminService.listTowTruckPayments` assembles it.
 */
export interface DriverPaymentCoverage {
  /** Furthest `periodEnd` among this driver's PAID payments — `null` if none was ever confirmed */
  paidThrough: Date | null
  /** `periodStart` of the most recently confirmed payment — the "last paid" column */
  lastPaidAt: Date | null
  /** Requests still waiting for someone to confirm or cancel them */
  pendingCount: number
}

/**
 * Admin-list shape for `/admin/payments` — deliberately narrow. That page
 * shows who, their phone, whether they're covered and until when, so this
 * mirrors `AdminTowTruckSummary` in spirit but carries none of its
 * vehicle/coverage/Telegram fields; see `TowTrucksRepository.findAllForPayments`
 * for the matching lean query.
 */
export interface AdminPaymentSummary {
  id: number
  driverName: string
  companyName?: string
  phone: string
  /** ISO datetime — the end of this driver's paid period; undefined if they never paid */
  paidUntil?: string
  /** ISO datetime — when the last confirmed payment's period began. */
  lastPaidAt?: string
  /**
   * Requests this driver has made that nobody has acted on. Shown as a badge
   * so the admin can see there is something to decide without opening the
   * pending queue — and deliberately NOT part of `status`: a request is not a
   * payment, and counting it as one is exactly how a driver ends up marked
   * paid for money that never arrived.
   */
  pendingCount: number
  status: PaymentStatus
}

/** `now` is a parameter so a whole page is judged against one instant, and tests need no fake clock */
export function toAdminPaymentSummary(
  truck: {
    id: number
    driverName: string
    companyName: string | null
    phone: string
  },
  coverage: DriverPaymentCoverage,
  now: Date = new Date(),
): AdminPaymentSummary {
  return {
    id: truck.id,
    driverName: truck.driverName,
    companyName: truck.companyName ?? undefined,
    phone: truck.phone,
    paidUntil: coverage.paidThrough?.toISOString(),
    lastPaidAt: coverage.lastPaidAt?.toISOString(),
    pendingCount: coverage.pendingCount,
    status: derivePaymentStatus(coverage.paidThrough, now),
  }
}
