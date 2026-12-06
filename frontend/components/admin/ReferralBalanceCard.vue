<script setup lang="ts">
import type { ReferralBalance } from '~/types/referral'
import { formatLocalPhone } from '~/utils/formatPhone'
import { formatPrice } from '~/utils/formatPrice'

/** One driver who hands us jobs: the jobs each way and who owes whom */
const props = defineProps<{ balance: ReferralBalance; selected?: boolean }>()
defineEmits<{ open: [] }>()

const verdict = computed(() => {
  const { net } = props.balance
  if (net > 0) return { text: `Վարորդը պետք է վճարի ${formatPrice(net)}`, tone: 'in' }
  if (net < 0) return { text: `Մենք պետք է վճարենք ${formatPrice(-net)}`, tone: 'out' }
  return { text: 'Հաշվարկը փակ է', tone: 'even' }
})
</script>

<template>
  <button type="button" class="balance" :class="{ 'balance--selected': selected }" :aria-pressed="selected" @click="$emit('open')">
    <span class="balance__who">
      <strong>{{ balance.name }}</strong>
      <span>{{ formatLocalPhone(balance.phone) }}</span>
    </span>
    <span class="balance__counts">
      <span><b>{{ balance.received }}</b> մենք ենք փոխանցել</span>
      <span><b>{{ balance.sent }}</b> նա է ուղարկել</span>
    </span>
    <span class="balance__money">
      <span>Նրա պարտքը մեզ <b>{{ formatPrice(balance.owesUs) }}</b></span>
      <span>Մեր պարտքը նրան <b>{{ formatPrice(balance.weOwe) }}</b></span>
    </span>
    <span class="balance__verdict" :class="`balance__verdict--${verdict.tone}`">{{ verdict.text }}</span>
  </button>
</template>

<style scoped lang="scss">
.balance {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    border-color: var(--color-primary);
  }

  &--selected {
    border: 2px solid var(--color-primary);
    box-shadow: 0 0 0 3px rgba(20, 48, 79, 0.12);
  }

  &__who,
  &__counts,
  &__money {
    display: grid;
    gap: 2px;
  }

  &__who span,
  &__counts,
  &__money {
    color: var(--color-text-secondary);
    font-size: 0.875rem;
  }

  &__counts b,
  &__money b {
    color: var(--color-text);
  }

  &__verdict {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    font-weight: 700;

    &--in {
      background: var(--color-success-bg);
      color: var(--color-success);
    }

    &--out {
      background: var(--color-danger-bg);
      color: var(--color-danger);
    }

    &--even {
      background: var(--color-bg);
      color: var(--color-text-secondary);
    }
  }
}
</style>
