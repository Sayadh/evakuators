import type { TowTruckContactable } from '~/types/towTruck'
import { useDriverContacts } from '~/composables/useDriverContacts'
import { trackPhoneClick, trackTelegramClick, trackWhatsAppClick } from '~/utils/analytics'
import { getPhoneHref, getTelegramUrl, getWhatsAppUrl } from '~/utils/formatPhone'
import { trackMetaPixelContact } from '~/utils/trackMetaPixelContact'

/**
 * Call / WhatsApp / Telegram links plus the tracking that goes with them.
 *
 * This is the single place every contact action in the app funnels through
 * (profile page, mobile sticky bar, cards), which is exactly why the analytics
 * calls live here and not in the components: a new place to press "call" gets
 * counted automatically, and there is no way to add a contact button that
 * silently isn't tracked.
 *
 * Each handler fires up to three independent trackers, on purpose:
 * - `utils/analytics.ts` — external product analytics (GA/Matomo), keyed by slug
 * - `useAnalyticsTracking` — this driver's own dashboard counters, keyed by id,
 *   deduplicated to once per visitor per calendar day (see docs/analytics.md)
 * - `trackMetaPixelContact` — Meta's `Contact` ad-conversion event, WhatsApp
 *   only (not Telegram: no ad campaign optimizes on it today). NOT phone:
 *   `plugins/meta-pixel.client.ts` already tracks every `tel:` link click
 *   itself, via a single document-level listener (`trackContact`), so
 *   calling `trackMetaPixelContact` here too for `onPhoneClick` would send
 *   Meta two `Contact` events for the same one click. WhatsApp has no such
 *   listener — its link isn't a `tel:` href — so it still needs firing
 *   here. Already a no-op unless the Pixel actually loaded — see that file.
 */
export function usePhoneActions(source: MaybeRefOrGetter<TowTruckContactable>) {
  const analytics = useAnalyticsTracking()
  // What the API sent — the operator's number for a driver who has not paid —
  // or, for a signed-in admin, the driver's real contacts (useDriverContacts).
  // Every link below reads this, so a new contact button gets both for free.
  const truck = useDriverContacts(source)
  const phoneHref = computed(() => getPhoneHref(truck.value.phone))

  const secondaryPhoneHref = computed(() =>
    truck.value.secondaryPhone ? getPhoneHref(truck.value.secondaryPhone) : null,
  )

  const whatsappUrl = computed(() => (truck.value.whatsapp ? getWhatsAppUrl(truck.value.whatsapp) : null))

  const telegramUrl = computed(() => (truck.value.telegram ? getTelegramUrl(truck.value.telegram) : null))

  return {
    /** The contacts actually shown — for a component that prints the number itself */
    contacts: truck,
    phoneHref,
    secondaryPhoneHref,
    whatsappUrl,
    telegramUrl,
    onPhoneClick: (): void => {
      const value = toValue(source)
      trackPhoneClick(value.slug)
      analytics.trackPhoneClick(value.id)
      // No Meta Pixel call here on purpose — see the doc comment above:
      // the plugin's own document-level tel: listener already covers it.
    },
    onWhatsAppClick: (): void => {
      const value = toValue(source)
      trackWhatsAppClick(value.slug)
      analytics.trackWhatsAppClick(value.id)
      trackMetaPixelContact(value.slug)
    },
    onTelegramClick: (): void => {
      const value = toValue(source)
      trackTelegramClick(value.slug)
      analytics.trackTelegramClick(value.id)
    },
  }
}
