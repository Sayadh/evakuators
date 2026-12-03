import { apiFetch } from './apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { AdminDriversResponse } from '~/types/adminDriver'
import type { AdminNearestResponse } from '~/types/adminNearest'
import type { Coordinates } from '~/utils/coordinates'

function authHeader(): Record<string, string> {
  const { token } = useAdminAuthStore()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export const adminDriversRepository = {
  list(query: Record<string, string>): Promise<AdminDriversResponse> {
    return apiFetch<AdminDriversResponse>('/admin/drivers', { query, headers: authHeader() })
  },

  /** POST so the customer's position stays out of access logs */
  nearest(point: Coordinates): Promise<AdminNearestResponse> {
    return apiFetch<AdminNearestResponse>('/admin/nearest-drivers', {
      method: 'POST',
      body: point,
      headers: authHeader(),
    })
  },
}
