import { armeniaDateLabel, armeniaDateTimeLabel } from '../common/armenia-day'
import type { ReferralStatus } from './dto/referral-updates.dto'
import type { ReferralWithDriver } from './referrals.repository'
import type { ReferralRole } from './referrals.types'

/** What the report was asked for — printed at the top so a saved file explains itself */
export interface ReferralReportScope {
  /** Armenia calendar days, both included; absent = all time */
  period?: { from: string; to: string }
  /** Absent = every status */
  status?: ReferralStatus
  /** One driver's account only */
  towTruckId?: number
  /** Only jobs of this source */
  source?: ReferralWithDriver['source']
  /** Only this side of the driver's account */
  role?: ReferralRole
  /** The page's search: only the drivers it matches get an account */
  search?: string
}

type Driver = ReferralWithDriver['towTruck']

/**
 * One driver's account. A job another driver sent us lives in two accounts:
 * the commission in the executor's, the share in the referrer's — so no money
 * is ever counted twice.
 */
export interface DriverAccount {
  towTruckId: number
  driver: Driver
  /** Jobs the admin gave him: he owes the commission */
  executed: ReferralWithDriver[]
  /** Jobs he sent the admin: the admin owes his share */
  sent: ReferralWithDriver[]
  /** Commission he has not paid yet */
  owesAdmin: number
  /** Shares the admin has not paid him yet */
  adminOwes: number
}

const SOURCE_LABELS: Record<ReferralWithDriver['source'], string> = {
  SITE: 'Կայք',
  ADMIN: 'Ադմին',
  DRIVER: 'Վարորդ',
}

const STATUS_LABELS: Record<ReferralStatus, string> = {
  unpaid: 'Չփակված',
  'no-amount': 'Գումար չկա',
  paid: 'Փակված',
}

const ROLE_LABELS: Record<ReferralRole, string> = {
  executor: 'Ադմինը ուղարկել է վարորդին',
  referrer: 'Վարորդն ուղարկել է ադմինին',
}

export const sourceLabel = (scope: ReferralReportScope): string | null => (scope.source ? SOURCE_LABELS[scope.source] : null)
export const roleLabel = (scope: ReferralReportScope): string | null => (scope.role ? ROLE_LABELS[scope.role] : null)

/**
 * The same match the list's search makes in SQL (`ReferralsRepository`
 * referralWhere): a name contains it, case aside, or the phone contains it.
 * The rows are already narrowed to jobs where SOME party matches; this keeps
 * the other party of those jobs (a referrer, the executor) out of the report.
 */
export function driverMatches(search: string): (driver: Driver) => boolean {
  const needle = search.toLocaleLowerCase()
  return (driver) =>
    driver.driverName.toLocaleLowerCase().includes(needle) ||
    (driver.companyName?.toLocaleLowerCase().includes(needle) ?? false) ||
    driver.phone.includes(search)
}

export const driverName = (driver: Driver): string => driver.companyName ?? driver.driverName

const dayLabel = (key: string): string => key.split('-').reverse().join('.')

export const periodLabel = (scope: ReferralReportScope): string =>
  scope.period ? `${dayLabel(scope.period.from)} – ${dayLabel(scope.period.to)}` : 'Ամբողջ ժամանակը'

export const statusLabel = (scope: ReferralReportScope): string => (scope.status ? STATUS_LABELS[scope.status] : 'Բոլորը')

const unpaid = (amount: number | null, paidAt: Date | null): number => (amount !== null && !paidAt ? amount : 0)

/**
 * A job survives the «Չփակված» filter while EITHER side is still open, because
 * one list row carries both. A report sheet carries one side, so without this
 * the closed side is printed too — a commission already paid, on the executor's
 * sheet of an unpaid-only report. «Փակված» and «Գումար չկա» need no such rule:
 * both sides of those jobs agree by construction.
 */
const sideIsOpen = (amount: number | null, paidAt: Date | null): boolean => amount !== null && paidAt === null

export function driverAccounts(
  referrals: ReferralWithDriver[],
  towTruckId?: number,
  include: (driver: Driver) => boolean = () => true,
  status?: ReferralStatus,
): DriverAccount[] {
  const accounts = new Map<number, DriverAccount>()
  const accountFor = (id: number, driver: Driver): DriverAccount | null => {
    if (towTruckId !== undefined && id !== towTruckId) return null
    if (!include(driver)) return null
    const existing = accounts.get(id)
    if (existing) return existing
    const created: DriverAccount = { towTruckId: id, driver, executed: [], sent: [], owesAdmin: 0, adminOwes: 0 }
    accounts.set(id, created)
    return created
  }
  const keeps = (amount: number | null, paidAt: Date | null): boolean => status !== 'unpaid' || sideIsOpen(amount, paidAt)
  for (const referral of referrals) {
    const executor = accountFor(referral.towTruckId, referral.towTruck)
    if (executor && keeps(referral.commission, referral.commissionPaidAt)) {
      executor.executed.push(referral)
      executor.owesAdmin += unpaid(referral.commission, referral.commissionPaidAt)
    }
    if (referral.referrer && referral.referrerTowTruckId) {
      const referrer = accountFor(referral.referrerTowTruckId, referral.referrer)
      if (referrer && keeps(referral.referrerShare, referral.referrerSharePaidAt)) {
        referrer.sent.push(referral)
        referrer.adminOwes += unpaid(referral.referrerShare, referral.referrerSharePaidAt)
      }
    }
  }
  // An account whose every job was filtered out above would be an empty sheet
  return [...accounts.values()]
    .filter((account) => account.executed.length > 0 || account.sent.length > 0)
    .sort((a, b) => driverName(a.driver).localeCompare(driverName(b.driver), 'hy'))
}

/** Written to the driver, for his own sheet */
export function driverVerdict(owesAdmin: number, adminOwes: number): string {
  const net = owesAdmin - adminOwes
  if (net > 0) return `Դու պետք է վճարես ադմինին ${net} ֏`
  if (net < 0) return `Ադմինը պետք է վճարի քեզ ${-net} ֏`
  return 'Հաշվարկը փակ է'
}

/** Written to the admin, for the summary sheet */
export function adminVerdict(owesAdmin: number, adminOwes: number): string {
  const net = owesAdmin - adminOwes
  if (net > 0) return `Վարորդը պետք է վճարի ${net} ֏`
  if (net < 0) return `Ադմինը պետք է վճարի ${-net} ֏`
  return 'Հաշվարկը փակ է'
}

/** The summary sheet's last line, over every driver */
export function totalVerdict(owesAdmin: number, adminOwes: number): string {
  const net = owesAdmin - adminOwes
  if (net > 0) return `Վարորդները պետք է վճարեն ${net} ֏`
  if (net < 0) return `Ադմինը պետք է վճարի ${-net} ֏`
  return 'Հաշվարկը փակ է'
}

export interface JobRow {
  sentAt: string
  route: string
  source: string
  orderAmount: number | null
  /** The commission he owes, or the share he is owed */
  due: number | null
  status: string
  state: 'paid' | 'open' | 'no-amount'
}

const routeOf = (referral: ReferralWithDriver): string =>
  [referral.routeFrom ?? referral.locationName, referral.routeTo].filter(Boolean).join(' → ')

function jobRow(referral: ReferralWithDriver, due: number | null, paidAt: Date | null, paidWord: string): JobRow {
  const state = referral.orderAmount === null || due === null ? 'no-amount' : paidAt ? 'paid' : 'open'
  return {
    sentAt: armeniaDateTimeLabel(referral.createdAt),
    route: routeOf(referral),
    source: SOURCE_LABELS[referral.source],
    orderAmount: referral.orderAmount,
    due,
    status: state === 'no-amount' ? 'Գումար չկա' : state === 'paid' ? `${paidWord} ${armeniaDateLabel(paidAt!)}` : `Չ${paidWord.toLowerCase()}`,
    state,
  }
}

/** A job the admin gave the driver: what he owes for it */
export const executedJob = (referral: ReferralWithDriver): JobRow =>
  jobRow(referral, referral.commission, referral.commissionPaidAt, 'Վճարված')

/** A job the driver sent the admin: his share. Who did it is not his business. */
export const sentJob = (referral: ReferralWithDriver): JobRow =>
  jobRow(referral, referral.referrerShare, referral.referrerSharePaidAt, 'Տրված')
