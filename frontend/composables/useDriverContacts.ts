import { computed, onMounted, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useAdminAuthStore } from '~/stores/adminAuth'
import { useAdminContactsStore } from '~/stores/adminContacts'
import { revealContacts, type ContactSource } from '~/utils/driverContacts'

/**
 * The contacts to show and dial for one driver: what the public API sent, or —
 * for a signed-in admin — the driver's real ones once they arrive
 * (`stores/adminContacts.ts`).
 *
 * The ask happens on mount, never during SSR: the server has no admin session
 * to ask with, and the first client render must match the server's, so the
 * real numbers can only ever appear after hydration.
 */
export function useDriverContacts<T extends ContactSource>(source: MaybeRefOrGetter<T>) {
  const store = useAdminContactsStore()
  const adminAuth = useAdminAuthStore()

  onMounted(() => {
    watch(
      () => toValue(source).slug,
      (slug) => store.request(slug),
      { immediate: true },
    )
  })

  return computed(() => {
    const value = toValue(source)
    // Re-checked on every read, so signing out hides the real numbers at once
    // rather than on the next page.
    if (adminAuth.role !== 'ADMIN') return value
    return revealContacts(value, store.bySlug[value.slug])
  })
}
