import type { ReferralReportDriver } from '~/types/referral'

/** The report dialog's period, turned into the two Armenia days the API takes */

export type ReportPeriodChoice = 'this-month' | 'last-month' | 'month' | 'range' | 'all'

export interface ReportPeriod {
  from: string
  to: string
}

export interface ReportPeriodInput {
  /** Today in Yerevan, `YYYY-MM-DD` (`yerevanDateKey`) */
  today: string
  /** `YYYY-MM`, from `<input type="month">` */
  month: string
  from: string
  to: string
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** `2026-11` → `{ from: '2026-11-01', to: '2026-11-30' }` */
export function monthPeriod(month: string): ReportPeriod | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) return null
  const year = Number(match[1])
  const index = Number(match[2])
  if (index < 1 || index > 12) return null
  const lastDay = new Date(Date.UTC(year, index, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${pad(lastDay)}` }
}

/** `2026-01`, -1 → `2025-12` */
export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number]
  const shifted = new Date(Date.UTC(year, index - 1 + by, 1))
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}`
}

/** The period to send, or the reason it cannot be sent yet. No period means all time. */
export function reportPeriod(
  choice: ReportPeriodChoice,
  input: ReportPeriodInput,
): { period?: ReportPeriod; error?: string } {
  const thisMonth = input.today.slice(0, 7)
  if (choice === 'all') return {}
  if (choice === 'this-month') return { period: monthPeriod(thisMonth)! }
  if (choice === 'last-month') return { period: monthPeriod(shiftMonth(thisMonth, -1))! }
  if (choice === 'month') {
    const period = monthPeriod(input.month)
    return period ? { period } : { error: 'Ընտրեք ամիսը' }
  }
  if (!input.from || !input.to) return { error: 'Նշեք և սկիզբը, և ավարտը' }
  if (input.from > input.to) return { error: 'Սկիզբը չի կարող լինել ավարտից հետո' }
  return { period: { from: input.from, to: input.to } }
}

/** `uxxordumner-2026-11-01_2026-11-30.xlsx`, or `uxxordumner-bolory.xlsx` for all time */
export function reportFileName(period?: ReportPeriod, driverId?: number): string {
  return `uxxordumner-${driverId ? `varord-${driverId}-` : ''}${period ? `${period.from}_${period.to}` : 'bolory'}.xlsx`
}

interface ReferralParties {
  towTruckId: number
  driverName: string
  driverPhone: string
  referrer?: { towTruckId: number; name: string; phone: string }
}

/**
 * The one driver the page's search points at, if it points at exactly one —
 * so typing «Հակոբ» narrows the report to Hakob the same way pressing his card
 * does. The same match the backend's search makes (a name contains it, case
 * aside, or the phone contains it), on the side the role picks. Two or more
 * matches, or none: `null`, and the report falls back to the search itself.
 */
export function searchedDriver(
  items: ReferralParties[],
  search: string,
  role: 'executor' | 'referrer' | '',
): ReferralReportDriver | null {
  const needle = search.trim()
  if (!needle) return null
  const lower = needle.toLocaleLowerCase()
  const matches = (name: string, phone: string) => name.toLocaleLowerCase().includes(lower) || phone.includes(needle)
  const found = new Map<number, ReferralReportDriver>()
  for (const item of items) {
    if (role !== 'referrer' && matches(item.driverName, item.driverPhone)) {
      found.set(item.towTruckId, { towTruckId: item.towTruckId, name: item.driverName })
    }
    if (role !== 'executor' && item.referrer && matches(item.referrer.name, item.referrer.phone)) {
      found.set(item.referrer.towTruckId, { towTruckId: item.referrer.towTruckId, name: item.referrer.name })
    }
  }
  return found.size === 1 ? [...found.values()][0]! : null
}
