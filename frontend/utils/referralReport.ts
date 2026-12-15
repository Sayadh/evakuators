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
export function reportFileName(period?: ReportPeriod): string {
  return `uxxordumner-${period ? `${period.from}_${period.to}` : 'bolory'}.xlsx`
}
