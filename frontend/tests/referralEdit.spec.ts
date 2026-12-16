import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

/** Re-assigning and cancelling a referral (2026-12-16), pinned as source text (docs/testing.md) */
describe('a referral can be fixed instead of logged anew', () => {
  const row = read('../components/admin/ReferralRow.vue')
  const dialog = read('../components/admin/ReferralPartiesDialog.vue')

  it('offers edit and cancel only while none of its money has moved', () => {
    expect(row).toContain('const canChange = computed(() => !paid.value && !sharePaid.value)')
    expect(row).toMatch(/<template v-if="canChange">[\s\S]*Խմբագրել[\s\S]*Չեղարկել պատվերը/)
  })

  it('asks before cancelling, in the danger style', () => {
    expect(row).toMatch(/confirmDialog\(\{[\s\S]*danger: true/)
  })

  it('sends the referrer only for «from a driver», and refuses a driver handing a job to himself', () => {
    expect(dialog).toContain("...(source.value === 'DRIVER' && referrer.value ? { referrerTowTruckId: referrer.value.id } : {})")
    expect(dialog).toContain('Վարորդը չի կարող պատվերը փոխանցել ինքն իրեն')
  })
})
