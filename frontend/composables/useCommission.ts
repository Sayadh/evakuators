import { referralsRepository } from '~/repositories'
import type { CommissionQuote, CommissionRule } from '~/types/referral'

const QUOTE_DEBOUNCE_MS = 250

/** The current commission rule, read once per page from the backend — the only place it is decided */
export function useCommissionRule(): Ref<CommissionRule | null> {
  const rule = useState<CommissionRule | null>('commission-rule', () => null)
  onMounted(() => {
    if (!rule.value) void referralsRepository.commissionRule().then((value) => (rule.value = value)).catch(() => undefined)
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
