<script setup lang="ts">
/**
 * «Վարորդների համարները կայքում» (2026-12-15): whose phone the public cards
 * show, switched without a deploy. Backend: ContactsModeService; the env's
 * CONTACTS_PAID_ONLY is only the default until someone picks here.
 *
 * - «Միայն վճարողներինը» — an unpaid driver's card shows our number, and the
 *   operator gets «📞 Զանգ վարորդի քարտից» in Telegram.
 * - «Բոլորինը» — every driver's own number; nobody calls us from a card.
 *
 * Applies on the backend within ~10 s; the nearest-search cache may keep the
 * old numbers for up to 5 minutes.
 */
import { siteSettingsRepository, type AdminContactsMode } from '~/repositories/siteSettings.repository'
import { formatCount, formatDateTimeNumeric } from '~/utils/formatters'
import { apiErrorText } from '~/utils/opsDispatchLabels'

const mode = ref<AdminContactsMode | null>(null)
const loading = ref(true)
const saving = ref(false)
const error = ref<string | null>(null)

const OPTIONS: { paidOnly: boolean; title: string; text: string }[] = [
  {
    paidOnly: true,
    title: 'Միայն վճարողներինը',
    text: 'Վճարած վարորդի քարտին՝ իր համարը։ Մնացածի քարտին՝ մեր համարը, և ամեն զանգից Telegram-ով գալիս է՝ ում քարտից է։',
  },
  {
    paidOnly: false,
    title: 'Բոլորինը',
    text: 'Բոլոր վարորդների քարտերին՝ իրենց համարը, վճարած թե ոչ։ Քարտերից զանգերը մեզ չեն գալիս։',
  },
]

async function load() {
  loading.value = true
  error.value = null
  try {
    mode.value = await siteSettingsRepository.getContactsMode()
  } catch (e) {
    error.value = apiErrorText(e, 'Կարգավորումը բեռնել չհաջողվեց։')
  } finally {
    loading.value = false
  }
}

async function choose(paidOnly: boolean) {
  if (!mode.value || mode.value.paidOnly === paidOnly || saving.value) return
  const hidden = mode.value.unpaidActiveDrivers
  const ok = await confirmDialog(
    paidOnly
      ? {
          title: 'Թողնե՞լ միայն վճարողների համարները',
          message:
            `${formatCount(hidden)} ակտիվ վարորդ չի վճարել. նրանց համարները կանհետանան կայքից, ` +
            'և քարտերին կերևա մեր համարը։ Փոփոխությունը կգործի մի քանի վայրկյանում։',
          confirmLabel: 'Այո, միայն վճարողներինը',
          cancelLabel: 'Ոչ',
        }
      : {
          title: 'Բացե՞լ բոլոր վարորդների համարները',
          message:
            `${formatCount(hidden)} չվճարած վարորդի համարը կերևա կայքում, և նրանց քարտերից զանգերը ` +
            'կգնան ուղիղ իրենց, ոչ թե մեզ։ Փոփոխությունը կգործի մի քանի վայրկյանում։',
          confirmLabel: 'Այո, բոլորինը',
          cancelLabel: 'Ոչ',
        },
  )
  if (!ok) return
  saving.value = true
  error.value = null
  try {
    mode.value = await siteSettingsRepository.setContactsMode(paidOnly)
  } catch (e) {
    error.value = apiErrorText(e, 'Պահպանել չհաջողվեց։')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="contacts-mode">
    <LoadingSkeleton v-if="loading" variant="text" :count="2" />
    <template v-else-if="mode">
      <div class="contacts-mode__options" role="radiogroup" aria-label="Վարորդների համարները կայքում">
        <button
          v-for="option in OPTIONS"
          :key="String(option.paidOnly)"
          type="button"
          role="radio"
          class="contacts-mode__option"
          :class="{ on: mode.paidOnly === option.paidOnly }"
          :aria-checked="mode.paidOnly === option.paidOnly"
          :disabled="saving"
          @click="choose(option.paidOnly)"
        >
          <strong>
            {{ option.title }}
            <AppBadge v-if="mode.paidOnly === option.paidOnly" variant="success">Միացված է</AppBadge>
          </strong>
          <span>{{ option.text }}</span>
        </button>
      </div>
      <p class="contacts-mode__meta">
        Չվճարած ակտիվ վարորդներ՝ <strong>{{ formatCount(mode.unpaidActiveDrivers) }}</strong>
        <template v-if="mode.source === 'admin' && mode.updatedAt"> · Փոխվել է՝ {{ formatDateTimeNumeric(mode.updatedAt) }}</template>
        <template v-else> · Հիմա գործում է սերվերի լռելյայն կարգավորումը</template>
      </p>
    </template>
    <p v-if="error" class="contacts-mode__error" role="alert">
      {{ error }}
      <AppButton v-if="!mode" variant="ghost" size="sm" type="button" @click="load">Կրկին փորձել</AppButton>
    </p>
  </div>
</template>

<style scoped lang="scss">
.contacts-mode {
  display: grid;
  gap: var(--space-2);

  &__options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: var(--space-3);
  }

  &__option {
    display: grid;
    gap: 6px;
    text-align: left;
    padding: var(--space-3) var(--space-4);
    border: 2px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    font: inherit;
    cursor: pointer;
    transition: border-color var(--transition), background var(--transition);

    strong {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      font-size: 1rem;
    }
    span {
      font-size: 0.85rem;
      color: var(--color-text-secondary);
    }
    &:hover:not(:disabled) {
      border-color: var(--color-primary);
    }
    &.on {
      border-color: var(--color-primary);
      background: var(--color-primary-bg, #e8eef6);
    }
    &:disabled {
      cursor: progress;
    }
  }

  &__meta {
    margin: 0;
    font-size: 0.85rem;
    color: var(--color-text-secondary);
  }
  &__error {
    margin: 0;
    color: var(--color-danger, #b42318);
  }
}
</style>
