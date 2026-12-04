import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import { toAdminPaymentSummary } from '../src/admin/admin-payment.mapper'
import { derivePaymentStatus } from '../src/subscriptions/subscription-status'

const NOW = new Date('2026-08-29T12:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000
const inDays = (days: number): Date => new Date(NOW.getTime() + days * DAY_MS)

describe('derivePaymentStatus', () => {
  it('is "unpaid" when no payment was ever confirmed', () => {
    expect(derivePaymentStatus(null, NOW)).toBe('unpaid')
  })

  it('is "paid" while the period runs, to its last instant', () => {
    expect(derivePaymentStatus(inDays(30), NOW)).toBe('paid')
    expect(derivePaymentStatus(new Date(NOW.getTime() + 1), NOW)).toBe('paid')
  })

  it('is "unpaid" again the moment the period ends — there is no overdue state', () => {
    expect(derivePaymentStatus(NOW, NOW)).toBe('unpaid')
    expect(derivePaymentStatus(inDays(-365), NOW)).toBe('unpaid')
  })
})

describe('toAdminPaymentSummary', () => {
  const truck = {
    id: 4,
    driverName: 'Արամ Պետրոսյան',
    companyName: null,
    phone: '+37491000001',
  }

  it('projects coverage into the row the admin page reads', () => {
    const summary = toAdminPaymentSummary(truck, {
      paidThrough: inDays(20),
      lastPaidAt: inDays(-10),
      pendingCount: 0,
    }, NOW)

    expect(summary).toMatchObject({
      id: 4,
      driverName: 'Արամ Պետրոսյան',
      phone: '+37491000001',
      status: 'paid',
      pendingCount: 0,
    })
    expect(summary.paidUntil).toBe(inDays(20).toISOString())
    expect(summary.companyName).toBeUndefined()
  })

  it('is "unpaid" — not "paid" — for a driver whose only request is still pending', () => {
    // The property that keeps the page honest: a request is not a payment.
    const summary = toAdminPaymentSummary(truck, {
      paidThrough: null,
      lastPaidAt: null,
      pendingCount: 1,
    }, NOW)
    expect(summary.status).toBe('unpaid')
    expect(summary.pendingCount).toBe(1)
  })
})

