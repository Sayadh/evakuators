import { apiFetch } from './apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type {
  CommissionQuote,
  CommissionRule,
  NewReferral,
  Referral,
  ReferralBalance,
  ReferralsQuery,
  ReferralsResponse,
} from '~/types/referral'

function authHeader(): Record<string, string> {
  const { token } = useAdminAuthStore()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export const referralsRepository = {
  /** Pressed after the driver agreed on the phone — the count has to mean work given, not numbers dialled */
  record(input: NewReferral): Promise<Referral> {
    return apiFetch<Referral>('/admin/referrals', { method: 'POST', body: { ...input }, headers: authHeader() })
  },

  list(query: ReferralsQuery): Promise<ReferralsResponse> {
    return apiFetch<ReferralsResponse>('/admin/referrals', { query, headers: authHeader() })
  },

  /** Drivers who hand us jobs: jobs each way and the open balance */
  balances(search?: string): Promise<ReferralBalance[]> {
    return apiFetch<ReferralBalance[]>('/admin/referrals/balances', { query: search ? { search } : {}, headers: authHeader() })
  },

  /** The same filters as `list`, as an Excel-ready CSV with a total row */
  exportCsv(query: ReferralsQuery): Promise<Blob> {
    return apiFetch<Blob>('/admin/referrals/export.csv', {
      query,
      headers: authHeader(),
      responseType: 'blob',
    })
  },

  setAmount(id: number, orderAmount: number): Promise<Referral> {
    return apiFetch<Referral>(`/admin/referrals/${id}/amount`, {
      method: 'PATCH',
      body: { orderAmount },
      headers: authHeader(),
    })
  },

  /** The commission the backend's rule gives this price — the dialog's preview */
  quoteCommission(amount: number): Promise<CommissionQuote> {
    return apiFetch<CommissionQuote>('/admin/referrals/commission', { query: { amount }, headers: authHeader() })
  },

  commissionRule(): Promise<CommissionRule> {
    return apiFetch<CommissionRule>('/admin/referrals/commission-rule', { headers: authHeader() })
  },

  /** We settled the referring driver's share */
  setReferrerPaid(id: number, paid: boolean): Promise<Referral> {
    return apiFetch<Referral>(`/admin/referrals/${id}/referrer-paid`, {
      method: 'PATCH',
      body: { paid },
      headers: authHeader(),
    })
  },

  setPaid(id: number, paid: boolean): Promise<Referral> {
    return apiFetch<Referral>(`/admin/referrals/${id}/paid`, {
      method: 'PATCH',
      body: { paid },
      headers: authHeader(),
    })
  },
}
