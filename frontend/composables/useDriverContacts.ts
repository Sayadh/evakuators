import { computed, onMounted, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useAdminAuthStore } from '~/stores/adminAuth'
import { useAdminContactsStore } from '~/stores/adminContacts'
import { revealContacts, type ContactSource } from '~/utils/driverContacts'

/**
 * The contacts to show for one driver: what the API sent, or the real ones for
 * an admin. Asked on mount so the first client render matches SSR.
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
    if (adminAuth.role !== 'ADMIN') return value
    return revealContacts(value, store.bySlug[value.slug])
  })
}
