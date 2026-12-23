<script setup lang="ts">
import type { ReferralBalance, ReferralSettleSide } from '~/types/referral'
import { formatLocalPhone, getWhatsAppUrl } from '~/utils/formatPhone'
import { formatPrice } from '~/utils/formatPrice'

/** One driver who hands us jobs: the jobs each way and who owes whom */
const props = defineProps<{ balance: ReferralBalance; selected?: boolean; busy?: boolean }>()
/** `settle`: «he paid everything» (commission) or «we paid him everything» (share) — the page confirms */
defineEmits<{ open: []; settle: [side: ReferralSettleSide] }>()

/** A driver who never sent us a job (most of the «owe us» list): his empty side is noise */
const hasReferrerSide = computed(() => props.balance.sent > 0 || props.balance.weOwe > 0)

/**
 * Falls back to the main phone, because a driver who left the WhatsApp field
 * empty at registration is almost always reachable on it anyway — unlike the
 * public card, which may only publish what he filled in himself.
 */
const whatsappUrl = computed(() => getWhatsAppUrl(props.balance.whatsapp || props.balance.phone))

const verdict = computed(() => {
  const { net } = props.balance
  if (net > 0) return { text: `Վարորդը պետք է վճարի ${formatPrice(net)}`, tone: 'in' }
  if (net < 0) return { text: `Մենք պետք է վճարենք ${formatPrice(-net)}`, tone: 'out' }
  return { text: 'Հաշվարկը փակ է', tone: 'even' }
})
</script>

<template>
  <!-- A div around two kinds of button: the card itself filters the list, the
       actions below settle his account — a button inside a button is invalid HTML.
       The WhatsApp link sits over the card rather than inside it for the same
       reason: an anchor nested in a button is invalid too. -->
  <div class="balance" :class="{ 'balance--selected': selected }">
  <a
    :href="whatsappUrl"
    target="_blank"
    rel="noopener"
    class="balance__whatsapp"
    :aria-label="`WhatsApp ${balance.name}`"
  >
    <AppIcon name="whatsapp" :size="16" />
  </a>
  <button type="button" class="balance__open" :aria-pressed="selected" @click="$emit('open')">
    <span class="balance__who">
      <strong>{{ balance.name }}</strong>
      <span>{{ formatLocalPhone(balance.phone) }}</span>
    </span>
    <span class="balance__counts">
      <span><b>{{ balance.received }}</b> մենք ենք փոխանցել</span>
      <span v-if="hasReferrerSide"><b>{{ balance.sent }}</b> նա է ուղարկել</span>
    </span>
    <span class="balance__money">
      <span>Նրա պարտքը մեզ <b>{{ formatPrice(balance.owesUs) }}</b></span>
      <span v-if="hasReferrerSide">Մեր պարտքը նրան <b>{{ formatPrice(balance.weOwe) }}</b></span>
    </span>
    <span class="balance__verdict" :class="`balance__verdict--${verdict.tone}`">{{ verdict.text }}</span>
  </button>
  <div v-if="balance.owesUs > 0 || balance.weOwe > 0" class="balance__actions">
    <AppButton v-if="balance.owesUs > 0" size="sm" variant="success" :disabled="busy" @click="$emit('settle', 'commission')">
      Նա վճարեց ամբողջը
    </AppButton>
    <AppButton v-if="balance.weOwe > 0" size="sm" variant="outline" :disabled="busy" @click="$emit('settle', 'share')">
      Մենք տվեցինք ամբողջը
    </AppButton>
  </div>
  </div>
</template>

<style scoped lang="scss">
.balance {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);

  &:hover,
  &:focus-within {
    border-color: var(--color-primary);
  }

  /* Column flex, so in a strip of unequal cards the verdict lines up at the bottom */
  &__open {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  /* Over the card, clear of the name, so a long company name wraps before it */
  &__whatsapp {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-success);
    text-decoration: none;

    &:hover {
      border-color: var(--color-success);
    }
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);

    > * {
      flex: 1 1 auto;
    }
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

  &__who {
    padding-right: 36px;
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
    margin-top: auto;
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
