/**
 * Whether a driver has paid for the period running now. Paying is optional: it
 * only puts the driver's own phone on their card (`ContactVisibilityService`);
 * a driver who never paid, or whose period ended, keeps full access to their
 * dashboard and the app.
 */
export type PaymentStatus = 'paid' | 'unpaid'

/** `paidThrough` — the furthest PAID period end — against "now". `now` is a parameter so tests need no fake clock. */
export function derivePaymentStatus(paidThrough: Date | null, now: Date = new Date()): PaymentStatus {
  return paidThrough !== null && paidThrough.getTime() > now.getTime() ? 'paid' : 'unpaid'
}
