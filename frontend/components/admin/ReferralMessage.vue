<script setup lang="ts">
import { formatLocalPhone, getPhoneHref, getTelegramUrl, normalizePhone } from '~/utils/formatPhone'

/** The finished referral as a message for the driver: copy it, or open the driver's chat with it */
const props = defineProps<{
  text: string
  phone: string
  whatsapp?: string
  telegram?: string
}>()

const copied = ref(false)

const whatsappHref = computed(() =>
  props.whatsapp
    ? `https://wa.me/${normalizePhone(props.whatsapp).replace('+', '')}?text=${encodeURIComponent(props.text)}`
    : null,
)

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.text)
  } catch {
    const area = document.createElement('textarea')
    area.value = props.text
    document.body.append(area)
    area.select()
    document.execCommand('copy')
    area.remove()
  }
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <div class="referral-message">
    <pre class="referral-message__text">{{ text }}</pre>
    <div class="referral-message__actions">
      <AppButton size="sm" @click="copy">{{ copied ? 'Պատճենված է ✓' : 'Պատճենել' }}</AppButton>
      <AppButton v-if="whatsappHref" size="sm" variant="success" :href="whatsappHref">
        <AppIcon name="whatsapp" :size="16" /> WhatsApp
      </AppButton>
      <AppButton v-if="telegram" size="sm" variant="outline" :href="getTelegramUrl(telegram)">
        <AppIcon name="telegram" :size="16" /> Telegram
      </AppButton>
      <AppButton size="sm" variant="outline" :href="getPhoneHref(phone)">
        <AppIcon name="phone" :size="16" /> {{ formatLocalPhone(phone) }}
      </AppButton>
    </div>
    <p v-if="telegram" class="referral-message__hint">Telegram-ում տեքստը տեղադրեք ձեռքով՝ նախ սեղմելով «Պատճենել»։</p>
  </div>
</template>

<style scoped lang="scss">
.referral-message {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  &__text {
    margin: 0;
    padding: var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    font-family: inherit;
    font-size: 0.9rem;
    white-space: pre-wrap;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  &__hint {
    margin: 0;
    color: var(--color-text-secondary);
    font-size: 0.8rem;
  }
}
</style>
