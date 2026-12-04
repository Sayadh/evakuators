/**
 * Refused when another truck is ALREADY ACTIVE on the same login phone.
 *
 * `phone` is the sole driver-login key (`findActiveByMainPhone`), and that
 * lookup is a `findFirst`: two active rows sharing one phone means one of the
 * two drivers silently cannot sign in, with nothing to explain it. See
 * `findByMainPhoneAnyStatus` for the full reasoning.
 */
export function reactivationPhoneConflictMessage(phone: string, conflictSlug: string): string {
  return (
    `Այս էվակուատորի հեռախոսահամարով (${phone}) արդեն կա ակտիվ էվակուատոր՝ «${conflictSlug}»։ ` +
    `Նախ փոխիր հեռախոսահամարներից մեկը, հետո ակտիվացրու։`
  )
}
