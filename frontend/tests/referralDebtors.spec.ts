import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// /admin/referrals second strip (2026-12-19): drivers we handed jobs to who still owe us
const read = (path: string) => readFileSync(`${__dirname}/../${path}`, 'utf8')

describe('referrals page: the «owe us» strip', () => {
  const page = read('pages/admin/referrals.vue')

  it('loads the debtors with the list and the referrers', () => {
    expect(page).toContain('referralsRepository.debtors()')
    expect(read('repositories/referrals.repository.ts')).toContain("'/admin/referrals/debtors'")
  })

  it('renders them with the same card, and a card filters the list below', () => {
    expect(page).toMatch(/v-for="d in debtors"[\s\S]*?@open="openDriver\(d\)"/)
  })

  it('hides the empty referrer side on a driver who never sent us a job', () => {
    const card = read('components/admin/ReferralBalanceCard.vue')
    expect(card).toContain('v-if="hasReferrerSide"')
  })
})
