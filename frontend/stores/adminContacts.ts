import { defineStore } from 'pinia'
import { adminRepository } from '~/repositories/admin.repository'
import { isApiEnabled } from '~/repositories/apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { DriverContacts } from '~/utils/driverContacts'

/**
 * Real driver contacts for a signed-in admin browsing the PUBLIC site.
 *
 * Every visitor — an admin included — is served pages where an unpaid driver's
 * phone is the operator's (`utils/driverContacts.ts`). The page renders that
 * way on the server, where the admin session (localStorage) does not exist;
 * this store then asks `POST /admin/tow-trucks/contacts` for the drivers the
 * page actually shows and `useDriverContacts` lays the answers over the cards.
 * The admin sees the operator's number for about a second, then the driver's.
 *
 * ## Batched
 *
 * A listing mounts dozens of cards, each asking for its own driver. Requests
 * made within one short window are sent as ONE call, and a slug already
 * answered or already in flight is never asked again for the life of the page.
 *
 * ## Fails quietly, toward the operator's number
 *
 * A failed or refused call leaves the page exactly as every visitor sees it.
 * A DISPATCHER session is not asked at all — the endpoint is ADMIN-only.
 * Signing out needs nothing here: `useDriverContacts` checks the session on
 * every read and stops applying these the moment it ends.
 */

/** Long enough to collect every card a listing mounts in one pass */
const BATCH_WINDOW_MS = 50
/** Matches the backend's `ADMIN_CONTACTS_MAX_SLUGS` */
const MAX_SLUGS_PER_CALL = 300

// Client-only bookkeeping. Module scope, not state: none of it is ever
// rendered, and on the server `request` returns before touching it.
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
          // Deliberately silent — see "Fails quietly" above. Forget the slugs
          // so a later page (after signing in again) can ask once more.
          for (const slug of chunk) asked.delete(slug)
        }
      }
    },

  },
})
