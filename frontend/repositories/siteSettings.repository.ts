/**
 * Site-wide settings — backend site-settings module. `get` is public (every
 * page reads it during SSR); everything else is ADMIN only.
 */
import { apiFetch } from './apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'

export interface PublicSiteSettings {
  /** `+374XXXXXXXX` the call buttons dial; optional for an API that predates it */
  callPhone?: string
}

/** Mirrors backend `CallPhoneState` (call-phone.service.ts) */
export interface AdminCallPhone {
  useSecondary: boolean
  secondary: string | null
  active: string
  updatedAt: string | null
}

/** Mirrors backend `AdminContactsModeApi` (site-settings.controller.ts) */
export interface AdminContactsMode {
  /** true: only paying drivers' own numbers are public; false: everyone's */
  paidOnly: boolean
  /** `env` until an admin switches it; then `admin` */
  source: 'admin' | 'env'
  updatedAt: string | null
  envDefault: boolean
  /** Active drivers without a running paid subscription — "paid only" hides their number */
  unpaidActiveDrivers: number
}

export const siteSettingsRepository = {
  get() {
    return apiFetch<PublicSiteSettings>('/site-settings')
  },
  getCallPhone() {
    return apiFetch<AdminCallPhone>('/admin/site-settings/call-phone', {
      headers: useAdminAuthStore().authHeader as Record<string, string>,
    })
  },
  /** `secondary` omitted keeps the stored number */
  setCallPhone(body: { useSecondary: boolean; secondary?: string | null }) {
    return apiFetch<AdminCallPhone>('/admin/site-settings/call-phone', {
      method: 'PUT',
      headers: useAdminAuthStore().authHeader as Record<string, string>,
      body,
    })
  },
  getContactsMode() {
    return apiFetch<AdminContactsMode>('/admin/site-settings/contacts', {
      headers: useAdminAuthStore().authHeader as Record<string, string>,
    })
  },
  setContactsMode(paidOnly: boolean) {
    return apiFetch<AdminContactsMode>('/admin/site-settings/contacts', {
      method: 'PUT',
      headers: useAdminAuthStore().authHeader as Record<string, string>,
      body: { paidOnly },
    })
  },
}
