import { describe, expect, it } from 'vitest'
import { monthPeriod, reportFileName, reportPeriod, shiftMonth } from '~/utils/referralReport'

const input = { today: '2026-12-13', month: '', from: '', to: '' }

describe('monthPeriod', () => {
  it('runs from the first to the last day of the month', () => {
    expect(monthPeriod('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(monthPeriod('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(monthPeriod('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })

  it('refuses anything that is not a month', () => {
    expect(monthPeriod('')).toBeNull()
    expect(monthPeriod('2026-13')).toBeNull()
    expect(monthPeriod('11.2026')).toBeNull()
  })
})

describe('shiftMonth', () => {
  it('crosses the year', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })
})

describe('reportPeriod', () => {
  it('reads this month and last month from today in Yerevan', () => {
    expect(reportPeriod('this-month', input)).toEqual({ period: { from: '2026-12-01', to: '2026-12-31' } })
    expect(reportPeriod('last-month', input)).toEqual({ period: { from: '2026-11-01', to: '2026-11-30' } })
    expect(reportPeriod('last-month', { ...input, today: '2027-01-02' })).toEqual({ period: { from: '2026-12-01', to: '2026-12-31' } })
  })

  it('sends no period for all time', () => {
    expect(reportPeriod('all', input)).toEqual({})
  })

  it('needs a chosen month', () => {
    expect(reportPeriod('month', input).error).toBeTruthy()
    expect(reportPeriod('month', { ...input, month: '2026-10' })).toEqual({ period: { from: '2026-10-01', to: '2026-10-31' } })
  })

  it('needs both ends of a range, in order', () => {
    expect(reportPeriod('range', { ...input, from: '2026-11-01' }).error).toBeTruthy()
    expect(reportPeriod('range', { ...input, from: '2026-11-30', to: '2026-11-01' }).error).toBeTruthy()
    expect(reportPeriod('range', { ...input, from: '2026-11-05', to: '2026-11-20' })).toEqual({
      period: { from: '2026-11-05', to: '2026-11-20' },
    })
  })
})

describe('reportFileName', () => {
  it('names the file after the period', () => {
    expect(reportFileName({ from: '2026-11-01', to: '2026-11-30' })).toBe('uxxordumner-2026-11-01_2026-11-30.xlsx')
    expect(reportFileName()).toBe('uxxordumner-bolory.xlsx')
  })
})
