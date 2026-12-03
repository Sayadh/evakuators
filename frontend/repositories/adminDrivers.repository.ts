import { apiFetch } from './apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { AdminDriversResponse } from '~/types/adminDriver'

function authHeader(): Record<string, string> {
  const { token } = useAdminAuthStore()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export const adminDriversRepository = {
  list(query: Record<string, string>): Promise<AdminDriversResponse> {
    return apiFetch<AdminDriversResponse>('/admin/drivers', { query, headers: authHeader() })
  },
}
