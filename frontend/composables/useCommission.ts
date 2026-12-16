import { referralsRepository } from '~/repositories'
import type { CommissionQuote, CommissionRule } from '~/types/referral'

const QUOTE_DEBOUNCE_MS = 250

/**
 * One request for the whole page, however many rows ask at once (2026-12-16):
 * every row mounts in the same tick, before the first answer could fill the
 * shared state, so each used to send its own request.
 */
let ruleRequest: Promise<void> | null = null

/** The current commission rule, read once per page from the backend — the only place it is decided */
export function useCommissionRule(): Ref<CommissionRule | null> {
  const rule = useState<CommissionRule | null>('commission-rule', () => null)
  onMounted(() => {
    if (rule.value || ruleRequest) return
    ruleRequest = referralsRepository
      .commissionRule()
      .then((value) => {
        rule.value = value
      })
      .catch(() => undefined)
      .finally(() => {
        ruleRequest = null
      })
  })
  return rule
}

/** The backend's commission for a typed amount, refreshed as the amount changes */
export function useCommissionQuote(amount: Ref<number | null>): Ref<CommissionQuote | null> {
  const quote = ref<CommissionQuote | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  let request = 0
  watch(
    amount,
    (value) => {
      clearTimeout(timer)
      quote.value = null
      if (!value) return
      const current = ++request
      timer = setTimeout(() => {
        void referralsRepository
          .quoteCommission(value)
          .then((result) => {
            if (current === request) quote.value = result
          })
          .catch(() => undefined)
      }, QUOTE_DEBOUNCE_MS)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => clearTimeout(timer))
  return quote
}
