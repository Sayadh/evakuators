import { apiFetch } from './apiClient'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type {
  CommissionQuote,
  CommissionRule,
  NewReferral,
  Referral,
  ReferralBalance,
  ReferralReportQuery,
  ReferralSettleSide,
  ReferralSource,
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
  balances(): Promise<ReferralBalance[]> {
    return apiFetch<ReferralBalance[]>('/admin/referrals/balances', { headers: authHeader() })
  },

  /** Drivers we handed jobs to who still owe us commission, biggest debt first */
  debtors(): Promise<ReferralBalance[]> {
    return apiFetch<ReferralBalance[]>('/admin/referrals/debtors', { headers: authHeader() })
  },

  /** The report dialog's choices, as an .xlsx: a summary sheet, then a sheet per driver */
  exportReport(query: ReferralReportQuery): Promise<Blob> {
    return apiFetch<Blob>('/admin/referrals/export.xlsx', {
      query,
      headers: authHeader(),
      responseType: 'blob',
    })
  },

  /** Re-assign: who did it, its source, who handed it to us (2026-12-16). Refused once money is paid. */
  setParties(id: number, body: { towTruckId: number; source: ReferralSource; referrerTowTruckId?: number }): Promise<Referral> {
    return apiFetch<Referral>(`/admin/referrals/${id}/parties`, { method: 'PATCH', body, headers: authHeader() })
  },

  /** Call the job off — it then counts nowhere (2026-12-16). Refused once money is paid. */
  cancel(id: number): Promise<{ cancelled: true }> {
    return apiFetch<{ cancelled: true }>(`/admin/referrals/${id}/cancel`, { method: 'POST', headers: authHeader() })
  },

  /** Sets aside every job still waiting for an amount; jobs with an amount stay */
  archiveWithoutAmount(): Promise<{ archived: number }> {
    return apiFetch<{ archived: number }>('/admin/referrals/archive-no-amount', { method: 'POST', headers: authHeader() })
  },

  /** Where from → where to; an empty `routeTo` clears it */
  setRoute(id: number, routeFrom: string, routeTo: string): Promise<Referral> {
    return apiFetch<Referral>(`/admin/referrals/${id}/route`, {
      method: 'PATCH',
      body: { routeFrom, routeTo },
      headers: authHeader(),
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

  /** Every open commission he owes us, or share we owe him, marked paid — refused (409) if the sum changed */
  settle(towTruckId: number, side: ReferralSettleSide, expectedAmount: number): Promise<{ count: number; amount: number }> {
    return apiFetch<{ count: number; amount: number }>('/admin/referrals/settle', {
      method: 'POST',
      body: { towTruckId, side, expectedAmount },
      headers: authHeader(),
    })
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
