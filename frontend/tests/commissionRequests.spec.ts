import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

/**
 * /admin/referrals once fired one commission request per row on load — ~200 at
 * once, most refused with 429. Pinned as source text (docs/testing.md: no
 * component runtime here).
 */
describe('the referrals page asks for commission figures sparingly (2026-12-16)', () => {
  it('a row asks for a quote only while its amount field is open', () => {
    expect(read('../components/admin/ReferralRow.vue')).toContain(
      'useCommissionQuote(computed(() => (editing.value ? parsedAmount.value : null)))',
    )
  })

  it('the commission rule is one shared request, not one per row', () => {
    const composable = read('../composables/useCommission.ts')
    expect(composable).toContain('if (rule.value || ruleRequest) return')
  })
})
