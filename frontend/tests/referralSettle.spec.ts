import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// /admin/referrals (2026-12-19): settle a whole side of a driver's account from his card; the 1/7/30-day window
const read = (path: string) => readFileSync(`${__dirname}/../${path}`, 'utf8')

describe('settling from a card', () => {
  const card = read('components/admin/ReferralBalanceCard.vue')
  const page = read('pages/admin/referrals.vue')

  it('offers each button only when that side has something open, and no button inside a button', () => {
    expect(card).toMatch(/v-if="balance\.owesUs > 0"[^>]*@click="\$emit\('settle', 'commission'\)"/)
    expect(card).toMatch(/v-if="balance\.weOwe > 0"[^>]*@click="\$emit\('settle', 'share'\)"/)
    expect(card).toContain('<div class="balance"')
  })

  it('confirms the amount and sends it, so a changed sum is refused rather than settled unseen', () => {
    expect(page).toMatch(/await confirmDialog\([\s\S]*?referralsRepository\.settle\(balance\.towTruckId, side, amount\)/)
    expect(read('repositories/referrals.repository.ts')).toContain("body: { towTruckId, side, expectedAmount }")
  })

  it('both strips can settle', () => {
    expect(page).toContain('@settle="settle(b, $event)"')
    expect(page).toContain('@settle="settle(d, $event)"')
  })
})

describe('the 1 / 7 / 30 day window', () => {
  const page = read('pages/admin/referrals.vue')

  it('sends days with the list query and reloads when it changes', () => {
    expect(page).toContain('days: Number(days.value) as ReferralPeriodDays')
    expect(page).toMatch(/watch\(\[status, source, role, days\]/)
  })

  it('shows the work done in the window', () => {
    for (const field of ['period.orders', 'period.orderTotal', 'period.commission', 'period.shares', 'period.ourNet']) {
      expect(page).toContain(`result.${field}`)
    }
  })
})

describe('correcting where from → where to (2026-12-19)', () => {
  const row = read('components/admin/ReferralRow.vue')

  it('opens in place from a link next to the route, on any row (paid ones too)', () => {
    expect(row).toMatch(/<button type="button" class="referral-row__link referral-row__route-edit" @click="editRoute">/)
    expect(row).not.toMatch(/v-if="[^"]*"[^>]*@click="editRoute"/)
  })

  it('saves both through the route endpoint, and refuses an empty «from»', () => {
    expect(row).toContain('referralsRepository.setRoute(props.referral.id, from, routeTo.value.trim())')
    expect(row).toContain("error.value = 'Նշեք, թե որտեղից է պատվերը'")
    expect(read('repositories/referrals.repository.ts')).toContain('/admin/referrals/${id}/route')
  })
})
