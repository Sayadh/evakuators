import { armeniaDateTimeLabel } from '../common/armenia-day'
import type { ReferralWithDriver } from './referrals.repository'

export const REFERRAL_EXPORT_HEADER = [
  'Ամսաթիվ',
  'Վարորդ',
  'Հեռախոս',
  'Որտեղից',
  'Ուր',
  'Աղբյուր',
  'Գումար, ֏',
  'Միջնորդավճար, ֏',
  'Վճարված',
]

/** One row per referral, then a total row: the sum of the amounts and of the commission still owed */
export function referralExportRows(referrals: ReferralWithDriver[]): string[][] {
  const rows = referrals.map((referral) => [
    armeniaDateTimeLabel(referral.createdAt),
    referral.towTruck.companyName ?? referral.towTruck.driverName,
    referral.towTruck.phone,
    referral.routeFrom ?? referral.locationName ?? '',
    referral.routeTo ?? '',
    referral.source === 'SITE' ? 'Կայքից' : 'Ադմինից',
    referral.orderAmount?.toString() ?? '',
    referral.commission?.toString() ?? '',
    referral.commissionPaidAt ? armeniaDateTimeLabel(referral.commissionPaidAt) : 'Ոչ',
  ])

  const amountTotal = referrals.reduce((sum, referral) => sum + (referral.orderAmount ?? 0), 0)
  const owedTotal = referrals.reduce(
    (sum, referral) => sum + (referral.commissionPaidAt ? 0 : (referral.commission ?? 0)),
    0,
  )
  const total = ['Ընդամենը', '', '', '', '', '', String(amountTotal), String(owedTotal), 'Չվճարված միջնորդավճար']

  return [REFERRAL_EXPORT_HEADER, ...rows, total]
}
