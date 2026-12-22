import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { monthPeriod, reportFileName, reportPeriod, searchedDriver, shiftMonth } from '~/utils/referralReport'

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

describe('searchedDriver — the report follows the search box (2026-12-19)', () => {
  const hakob = { towTruckId: 4, driverName: 'Հակոբ Մաթևոսյան', driverPhone: '+37433000163' }
  const gor = { towTruckId: 5, name: 'Գոռ', phone: '+37491000005' }
  const items = [
    { ...hakob },
    { ...hakob, referrer: gor },
    { towTruckId: 6, driverName: 'Արամ', driverPhone: '+37491000006', referrer: gor },
  ]

  it('finds the one driver a name or a phone points at, on either side', () => {
    expect(searchedDriver(items, 'հակոբ', '')).toEqual({ towTruckId: 4, name: 'Հակոբ Մաթևոսյան' })
    expect(searchedDriver(items, 'Գոռ', '')).toEqual({ towTruckId: 5, name: 'Գոռ' })
    expect(searchedDriver(items, '33000163', '')?.towTruckId).toBe(4)
  })

  it('is nobody when the search matches two drivers, or nothing, or is empty', () => {
    expect(searchedDriver(items, '+3749100000', '')).toBeNull()
    expect(searchedDriver(items, 'Վահե', '')).toBeNull()
    expect(searchedDriver(items, '  ', '')).toBeNull()
  })

  it('looks only at the side the role picks', () => {
    expect(searchedDriver(items, 'Գոռ', 'executor')).toBeNull()
    expect(searchedDriver(items, 'Գոռ', 'referrer')).toEqual({ towTruckId: 5, name: 'Գոռ' })
  })

  it('puts the driver in the file name', () => {
    expect(reportFileName(undefined, 4)).toBe('uxxordumner-varord-4-bolory.xlsx')
  })
})

describe('the report dialog starts from the page filters', () => {
  const dialog = readFileSync(`${__dirname}/../components/admin/ReferralReportDialog.vue`, 'utf8')
  const page = readFileSync(`${__dirname}/../pages/admin/referrals.vue`, 'utf8')

  it('gets the driver and the filters from the page, and resets to them on every opening', () => {
    expect(page).toContain(':driver="reportDriver" :filters="pageFilters"')
    expect(dialog).toMatch(/watch\(open[\s\S]*?status\.value = props\.filters\.status/)
  })

  it('sends the source, and the side and driver only when narrowed', () => {
    expect(dialog).toContain('props.filters.source ? { source: props.filters.source }')
    expect(dialog).toContain('narrowed && props.driver ? { towTruckId: props.driver.towTruckId }')
    expect(dialog).toContain('narrowed && !props.driver ? { search: props.filters.search }')
  })
})
