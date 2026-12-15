/**
 * Loads the site-wide settings switched in /admin once per request during SSR;
 * the values travel to the browser in the payload. Pages rendered only in the
 * browser (/admin, ssr: false) load them there.
 *
 * Today that is one value: the number the call buttons dial
 * (composables/useCallPhone.ts). Never blocks the page on a failure: no API
 * (mock mode) or an error → the business number.
 */
import { isApiEnabled } from '~/repositories'
import { siteSettingsRepository } from '~/repositories/siteSettings.repository'

export default defineNuxtPlugin(async (nuxtApp) => {
  if (!isApiEnabled()) return
  const callPhone = useCallPhoneState()
  const loaded = useState<boolean>('site-settings-loaded', () => false)
  // Hydrating a server-rendered page: the server already loaded it
  if (import.meta.client && nuxtApp.isHydrating && loaded.value) return
  try {
    const settings = await siteSettingsRepository.get()
    // Anything that is not +374XXXXXXXX means the business number
    callPhone.value = typeof settings.callPhone === 'string' && /^\+374\d{8}$/.test(settings.callPhone) ? settings.callPhone : null
    loaded.value = true
  } catch {
    callPhone.value = null
  }
})
