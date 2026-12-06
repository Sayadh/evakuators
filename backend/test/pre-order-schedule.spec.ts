import { describe, expect, it } from 'vitest'
import { MAX_SCHEDULE_DAYS, scheduleLabel, scheduleSchema } from '../src/live-dispatch/pre-orders/pre-orders'

describe('pre-order schedule', () => {
  const ok = (from: string, to: string) => scheduleSchema.safeParse({ from, to }).success

  it('takes one day or a span of days', () => {
    expect(ok('2026-12-10', '2026-12-10')).toBe(true)
    expect(ok('2026-12-10', '2026-12-14')).toBe(true)
  })

  it('refuses a span that ends before it starts, an impossible date, or too long a span', () => {
    expect(ok('2026-12-14', '2026-12-10')).toBe(false)
    expect(ok('2026-02-30', '2026-03-01')).toBe(false)
    expect(ok('2026-12-1', '2026-12-02')).toBe(false)
    expect(ok('2026-12-01', '2026-12-31')).toBe(true)
    expect(MAX_SCHEDULE_DAYS).toBe(31)
    expect(ok('2026-12-01', '2027-01-01')).toBe(false)
  })

  it('reads as a short day or span for the push', () => {
    expect(scheduleLabel('2026-12-10', '2026-12-10')).toBe('10.12')
    expect(scheduleLabel('2026-12-30', '2027-01-02')).toBe('30.12–02.01')
    expect(scheduleLabel(null, null)).toBeNull()
  })
})
