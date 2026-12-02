import { defineStore } from 'pinia'
import { adminRepository } from '~/repositories/admin.repository'
import { isApiEnabled } from '~/repositories/apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { DriverContacts } from '~/utils/driverContacts'

/**
 * Real driver contacts for an ADMIN browsing the public site. Requests from one
 * page are batched into one call; a failure leaves the operator's number in place.
 */

const BATCH_WINDOW_MS = 50
/** Backend `ADMIN_CONTACTS_MAX_SLUGS` */
const MAX_SLUGS_PER_CALL = 300

const queued = new Set<string>()
const asked = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined

export const useAdminContactsStore = defineStore('adminContacts', {
  state: () => ({
    bySlug: {} as Record<string, DriverContacts>,
  }),
  actions: {
    request(slug: string): void {
      if (!import.meta.client || !slug || asked.has(slug)) return
      if (!isApiEnabled()) return
      if (useAdminAuthStore().role !== 'ADMIN') return

      asked.add(slug)
      queued.add(slug)
      if (timer === undefined) timer = setTimeout(() => void this.flush(), BATCH_WINDOW_MS)
    },

    async flush(): Promise<void> {
      timer = undefined
      const slugs = [...queued]
      queued.clear()

      for (let start = 0; start < slugs.length; start += MAX_SLUGS_PER_CALL) {
        const chunk = slugs.slice(start, start + MAX_SLUGS_PER_CALL)
        try {
          const contacts = await adminRepository.getDriverContacts(chunk)
          for (const item of contacts) this.bySlug[item.slug] = item
        } catch {
          for (const slug of chunk) asked.delete(slug)
        }
      }
    },
  },
})
