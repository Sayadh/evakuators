import { CONTACT_PHONE } from '~/constants/site'

/**
 * Driver contacts on the public site (2026-12).
 *
 * The backend publishes a driver's own number only while they hold a paid
 * subscription; for everyone else every public response already carries the
 * operator's number (`CONTACT_PHONE`) and nothing else — see
 * `backend/src/tow-trucks/contact-visibility.ts`. The browser never decides
 * who is hidden. It does two small things on top:
 *
 * - recognises a masked driver, so the operator's number is not published to
 *   Google as that driver's business phone (`isPlatformPhone`);
 * - lets a signed-in admin see and call the REAL numbers, laid over whatever
 *   the page rendered (`revealContacts`, `stores/adminContacts.ts`).
 *
 * Pure — no Vue, no Nuxt — so it is tested directly.
 */

/** The contact fields a card, profile or free-route driver may carry */
export interface ContactSource {
  slug: string
  phone: string
  secondaryPhone?: string
  whatsapp?: string
  telegram?: string
}

/** One driver's real contacts, as `POST /admin/tow-trucks/contacts` returns them */
export interface DriverContacts {
  slug: string
  phone: string
  secondaryPhone?: string
  whatsapp?: string
  telegram?: string
}

const digits = (value: string): string => value.replace(/\D/g, '')

/**
 * Whether this is the operator's own number — i.e. the backend masked this
 * driver. Compared on digits, so `+374 77 13 54 66` (how the site writes it)
 * and `+37477135466` (how every phone is stored) are the same number.
 */
export function isPlatformPhone(phone: string | undefined | null): boolean {
  return Boolean(phone) && digits(phone!) === digits(CONTACT_PHONE)
}

/**
 * `source` with an admin's real contacts laid over it, or `source` itself
 * when there is nothing to lay over (every visitor, and an admin before the
 * answer arrives).
 *
 * Every contact field is taken from `revealed`, including the ones it lacks:
 * a masked source has no WhatsApp, and the real one may not either — so a
 * missing key on `revealed` must clear the field, not fall back to `source`.
 */
export function revealContacts<T extends ContactSource>(source: T, revealed?: DriverContacts): T {
  if (!revealed || revealed.slug !== source.slug) return source
  const merged: T = { ...source, phone: revealed.phone }
  delete merged.secondaryPhone
  delete merged.whatsapp
  delete merged.telegram
  if (revealed.secondaryPhone) merged.secondaryPhone = revealed.secondaryPhone
  if (revealed.whatsapp) merged.whatsapp = revealed.whatsapp
  if (revealed.telegram) merged.telegram = revealed.telegram
  return merged
}
