import { apiFetch } from './apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { NewReferral, Referral, ReferralsResponse, ReferralStatus } from '~/types/referral'

function authHeader(): Record<string, string> {
  const { token } = useAdminAuthStore()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export const referralsRepository = {
  /** Pressed after the driver agreed on the phone — the count has to mean work given, not numbers dialled */
  record(input: NewReferral): Promise<Referral> {
    return apiFetch<Referral>('/admin/dispatch/referrals', { method: 'POST', body: { ...input }, headers: authHeader() })
  },

  list(query: { status?: ReferralStatus; search?: string }): Promise<ReferralsResponse> {
    return apiFetch<ReferralsResponse>('/admin/dispatch/referrals', { query, headers: authHeader() })
  },

  /** The same filters as `list`, as an Excel-ready CSV with a total row */
  exportCsv(query: { status?: ReferralStatus; search?: string }): Promise<Blob> {
    return apiFetch<Blob>('/admin/dispatch/referrals/export.csv', {
      query,
      headers: authHeader(),
      responseType: 'blob',
    })
  },

  setAmount(id: number, orderAmount: number): Promise<Referral> {
    return apiFetch<Referral>(`/admin/dispatch/referrals/${id}/amount`, {
      method: 'PATCH',
      body: { orderAmount },
      headers: authHeader(),
    })
  },

  setPaid(id: number, paid: boolean): Promise<Referral> {
    return apiFetch<Referral>(`/admin/dispatch/referrals/${id}/paid`, {
      method: 'PATCH',
      body: { paid },
      headers: authHeader(),
    })
  },
}
