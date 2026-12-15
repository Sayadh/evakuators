import { CONTACT_PHONE } from '~/constants/site'

/**
 * The backend gives every unpaid driver the operator's number; the browser
 * only recognises that (`isPlatformPhone`) and lays an admin's real contacts
 * over it (`revealContacts`). See backend `tow-trucks/contact-visibility.ts`.
 */

export interface ContactSource {
  slug: string
  phone: string
  secondaryPhone?: string
  whatsapp?: string
  telegram?: string
}

/** As returned by `POST /admin/tow-trucks/contacts` */
export type DriverContacts = ContactSource

const digits = (value: string): string => value.replace(/\D/g, '')

/**
 * `platformPhones`: every number that means "the operator" right now — the
 * business number, plus the call line while /admin points the call buttons at
 * a second number (`useCallPhone().platformPhones`). The backend masks unpaid
 * cards with whichever is active.
 */
export function isPlatformPhone(
  phone: string | undefined | null,
  platformPhones: readonly string[] = [CONTACT_PHONE],
): boolean {
  if (!phone) return false
  const own = digits(phone)
  return platformPhones.some((platform) => digits(platform) === own)
}

/** Every contact field comes from `revealed`; a field it lacks is cleared, not kept from `source`. */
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
