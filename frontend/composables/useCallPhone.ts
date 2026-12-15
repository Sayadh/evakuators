import { CONTACT_PHONE } from '~/constants/site'
import { formatIntlPhone, getPhoneHref } from '~/utils/formatPhone'

/**
 * The number the site's CALL buttons dial (2026-12-15), switched in /admin
 * («Զանգերի համար»). The business number `CONTACT_PHONE` is the default and is
 * what every other place on the site says (footer, /contact, legal pages,
 * schema.org) — only the buttons a visitor presses to call us follow this.
 * An unpaid driver's card carries the same number; the backend puts it there.
 *
 * One `useState`, filled once per request by plugins/site-settings.ts during
 * SSR and carried to the browser in the payload — so the server and the
 * browser render the same number. `null` (mock mode, an older API, a failed
 * read) means the business number.
 */
export function useCallPhoneState() {
  return useState<string | null>('site-call-phone', () => null)
}

export function useCallPhone() {
  const state = useCallPhoneState()
  const phone = computed(() => (state.value ? formatIntlPhone(state.value) : CONTACT_PHONE))
  return {
    /** Display form, e.g. «+374 77 13 54 66» */
    phone,
    href: computed(() => getPhoneHref(phone.value)),
    /**
     * Every number that means "the operator" on a driver's card — the business
     * number and the current call line. See `isPlatformPhone`.
     */
    platformPhones: computed<string[]>(() => (state.value ? [CONTACT_PHONE, state.value] : [CONTACT_PHONE])),
  }
}
