<script setup lang="ts">
import type { AdminDriver } from '~/types/adminDriver'
import type { ReferralSource } from '~/types/referral'
import { formatPrice } from '~/utils/formatPrice'
import { parseOrderAmount } from '~/utils/referralCommission'

/** Where the job came from and what it was worth — shared by every referral dialog */
defineProps<{ driverId: number }>()
const source = defineModel<ReferralSource>('source', { required: true })
const referrer = defineModel<AdminDriver | null>('referrer', { required: true })
const amount = defineModel<string>('amount', { required: true })
const routeFrom = defineModel<string>('routeFrom', { required: true })
const routeTo = defineModel<string>('routeTo', { required: true })

const SOURCE_OPTIONS = [
  { value: 'ADMIN', label: 'Ադմինից' },
  { value: 'SITE', label: 'Կայքից' },
  { value: 'DRIVER', label: 'Վարորդից' },
]

const parsedAmount = computed(() => parseOrderAmount(amount.value))
const quote = useCommissionQuote(parsedAmount)
const amountError = computed(() =>
  amount.value.trim() && parsedAmount.value === null ? 'Գրեք ամբողջ թիվ դրամով' : '',
)
</script>

<template>
  <div class="referral-terms">
    <div class="referral-terms__route">
      <AppInput v-model="routeFrom" label="Որտեղից" placeholder="Հասցե կամ վայր" />
      <AppInput v-model="routeTo" label="Ուր" placeholder="Հասցե կամ վայր" />
    </div>
    <div>
      <p class="referral-terms__label">Որտեղի՞ց է պատվերը</p>
      <AppChoiceChips v-model="source" :options="SOURCE_OPTIONS" name="referral-source" />
      <p class="referral-terms__hint">
        Կայքից՝ եթե հաճախորդը զանգել է այս վարորդի քարտից։ Վարորդից՝ եթե պատվերը մեզ է փոխանցել մեկ այլ վարորդ։
      </p>
    </div>
    <ReferrerPicker v-if="source === 'DRIVER'" v-model="referrer" :exclude-id="driverId" />
    <AppInput
      v-model="amount"
      label="Պատվերի գումարը, ֏"
      type="number"
      placeholder="Կարող եք լրացնել հետո"
      :error="amountError"
    />
    <p v-if="quote" class="referral-terms__commission">
      Միջնորդավճար՝ <strong>{{ formatPrice(quote.commission) }}</strong>
      ({{ quote.commissionPercent !== undefined ? `${quote.commissionPercent}%` : 'ֆիքսված' }})
      <template v-if="source === 'DRIVER'">
        <br>Փոխանցողին՝ <strong>{{ formatPrice(quote.referrerShare) }}</strong>,
        մեզ՝ <strong>{{ formatPrice(quote.commission - quote.referrerShare) }}</strong>
      </template>
    </p>
  </div>
</template>

<style scoped lang="scss">
.referral-terms {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  &__label {
    margin: 0 0 var(--space-1);
    font-weight: 600;
  }

  &__hint {
    margin: var(--space-1) 0 0;
    color: var(--color-text-secondary);
    font-size: 0.85rem;
  }

  &__route {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }

  &__commission {
    margin: 0;
  }
}
</style>
