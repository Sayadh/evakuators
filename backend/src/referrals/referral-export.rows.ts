import { armeniaDateTimeLabel } from '../common/armenia-day'
import type { ReferralWithDriver } from './referrals.repository'

export const REFERRAL_EXPORT_HEADER = [
  'Ամսաթիվ',
  'Վարորդ',
  'Հեռախոս',
  'Որտեղից',
  'Ուր',
  'Աղբյուր',
  'Փոխանցող վարորդ',
  'Գումար, ֏',
  'Միջնորդավճար, ֏',
  'Վճարված',
  'Փոխանցողի բաժին, ֏',
  'Բաժինը վճարված',
]

export const REFERRAL_SETTLEMENT_HEADER = [
  'Վարորդ',
  'Հեռախոս',
  'Վարորդի պարտքը մեզ, ֏',
  'Մեր պարտքը վարորդին, ֏',
  'Արդյունք',
]

const SOURCE_LABELS: Record<ReferralWithDriver['source'], string> = {
  SITE: 'Կայքից',
  ADMIN: 'Ադմինից',
  DRIVER: 'Վարորդից',
}

type Driver = ReferralWithDriver['towTruck']

const driverName = (driver: Driver): string => driver.companyName ?? driver.driverName

const paidLabel = (paidAt: Date | null, owed: number | null): string =>
  owed === null ? '' : paidAt ? armeniaDateTimeLabel(paidAt) : 'Ոչ'

interface Balance {
  driver: Driver
  owesUs: number
  weOwe: number
}

/** What is still open with each driver: the commission they owe us against the referral shares we owe them */
export function referralSettlement(referrals: ReferralWithDriver[]): Balance[] {
  const balances = new Map<number, Balance>()
  const balance = (id: number, driver: Driver): Balance => {
    const existing = balances.get(id)
    if (existing) return existing
    const created = { driver, owesUs: 0, weOwe: 0 }
    balances.set(id, created)
    return created
  }
  for (const referral of referrals) {
    if (referral.commission !== null && !referral.commissionPaidAt) {
      balance(referral.towTruckId, referral.towTruck).owesUs += referral.commission
    }
    if (referral.referrerShare !== null && !referral.referrerSharePaidAt && referral.referrer && referral.referrerTowTruckId) {
      balance(referral.referrerTowTruckId, referral.referrer).weOwe += referral.referrerShare
    }
  }
  return [...balances.values()]
    .filter((entry) => entry.owesUs !== entry.weOwe)
    .sort((a, b) => driverName(a.driver).localeCompare(driverName(b.driver), 'hy'))
}

export function settlementVerdict(owesUs: number, weOwe: number): string {
  const net = owesUs - weOwe
  if (net > 0) return `Վարորդը պետք է վճարի ${net} ֏`
  if (net < 0) return `Ադմինը պետք է վճարի ${-net} ֏`
  return 'Հաշվարկը փակ է'
}

function totalVerdict(net: number): string {
  if (net > 0) return `Ընդհանուր՝ վարորդները պետք է վճարեն ${net} ֏`
  if (net < 0) return `Ընդհանուր՝ ադմինը պետք է վճարի ${-net} ֏`
  return 'Հաշվարկը փակ է'
}

/**
 * One row per referral and a total row, then the settlement: per driver, the
 * commission they still owe against the shares we still owe them, netted.
 */
export function referralExportRows(referrals: ReferralWithDriver[]): string[][] {
  const rows = referrals.map((referral) => [
    armeniaDateTimeLabel(referral.createdAt),
    driverName(referral.towTruck),
    referral.towTruck.phone,
    referral.routeFrom ?? referral.locationName ?? '',
    referral.routeTo ?? '',
    SOURCE_LABELS[referral.source],
    referral.referrer ? `${driverName(referral.referrer)} ${referral.referrer.phone}` : '',
    referral.orderAmount?.toString() ?? '',
    referral.commission?.toString() ?? '',
    paidLabel(referral.commissionPaidAt, referral.commission),
    referral.referrerShare?.toString() ?? '',
    paidLabel(referral.referrerSharePaidAt, referral.referrerShare),
  ])

  const sum = (pick: (referral: ReferralWithDriver) => number): number =>
    referrals.reduce((total, referral) => total + pick(referral), 0)
  const amountTotal = sum((r) => r.orderAmount ?? 0)
  const owedTotal = sum((r) => (r.commissionPaidAt ? 0 : (r.commission ?? 0)))
  const sharesTotal = sum((r) => (r.referrerSharePaidAt ? 0 : (r.referrerShare ?? 0)))
  const total = [
    'Ընդամենը', '', '', '', '', '', '',
    String(amountTotal), String(owedTotal), 'Չվճարված միջնորդավճար',
    String(sharesTotal), 'Չվճարված բաժին',
  ]

  const settlement = referralSettlement(referrals)
  const settlementRows = settlement.map(({ driver, owesUs, weOwe }) => [
    driverName(driver),
    driver.phone,
    String(owesUs),
    String(weOwe),
    settlementVerdict(owesUs, weOwe),
  ])
  const owesUsTotal = settlement.reduce((total, entry) => total + entry.owesUs, 0)
  const weOweTotal = settlement.reduce((total, entry) => total + entry.weOwe, 0)

  return [
    REFERRAL_EXPORT_HEADER,
    ...rows,
    total,
    [],
    ['Հաշվարկ վարորդների հետ'],
    REFERRAL_SETTLEMENT_HEADER,
    ...settlementRows,
    ['Ընդամենը', '', String(owesUsTotal), String(weOweTotal), totalVerdict(owesUsTotal - weOweTotal)],
  ]
}
