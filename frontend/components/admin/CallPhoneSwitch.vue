<script setup lang="ts">
/**
 * «Զանգերի համար» (2026-12-15): which number the site's CALL buttons dial —
 * the business number (default) or a second line set aside for handling
 * calls. Only the call buttons and unpaid drivers' cards follow it; the
 * footer, /contact, legal pages and Google's data keep the business number.
 * Backend: call-phone/call-phone.service.ts. Applies within ~10 s (the
 * nearest-search cache may show the old number on driver cards for up to 5 min).
 */
import { CONTACT_PHONE } from '~/constants/site'
import { siteSettingsRepository, type AdminCallPhone } from '~/repositories/siteSettings.repository'
import { armenianPhoneInputValue, formatIntlPhone } from '~/utils/formatPhone'
import { formatDateTimeNumeric } from '~/utils/formatters'
import { apiErrorText } from '~/utils/opsDispatchLabels'

const PHONE_PATTERN = /^\+374\d{8}$/

const state = ref<AdminCallPhone | null>(null)
const draft = ref('')
const loading = ref(true)
const saving = ref(false)
const error = ref<string | null>(null)
const draftError = ref<string | null>(null)

const secondaryLabel = computed(() => (state.value?.secondary ? formatIntlPhone(state.value.secondary) : 'մուտքագրված չէ'))
const draftChanged = computed(() => draft.value !== (state.value?.secondary ?? ''))

function onDraftInput(value: string) {
  draft.value = armenianPhoneInputValue(value)
  draftError.value = null
}

function sync(value: AdminCallPhone) {
  state.value = value
  draft.value = value.secondary ?? ''
}

async function load() {
  loading.value = true
  error.value = null
  try {
    sync(await siteSettingsRepository.getCallPhone())
  } catch (e) {
    error.value = apiErrorText(e, 'Կարգավորումը բեռնել չհաջողվեց։')
  } finally {
    loading.value = false
  }
}

async function save(body: { useSecondary: boolean; secondary?: string | null }) {
  saving.value = true
  error.value = null
  try {
    sync(await siteSettingsRepository.setCallPhone(body))
  } catch (e) {
    error.value = apiErrorText(e, 'Պահպանել չհաջողվեց։')
  } finally {
    saving.value = false
  }
}

async function choose(useSecondary: boolean) {
  if (!state.value || state.value.useSecondary === useSecondary || saving.value) return
  if (useSecondary && !state.value.secondary) {
    draftError.value = 'Նախ մուտքագրեք և պահպանեք երկրորդ համարը'
    return
  }
  const number = useSecondary ? formatIntlPhone(state.value.secondary!) : CONTACT_PHONE
  const ok = await confirmDialog({
    title: useSecondary ? 'Միացնե՞լ երկրորդ համարը' : 'Վերադարձնե՞լ հիմնական համարը',
    message:
      `Կայքի բոլոր «Զանգահարել» կոճակները և չվճարած վարորդների քարտերը կզանգեն ${number}։ ` +
      'Footer-ը, «Կապ» էջը և մնացած տեղերը կմնան հիմնական համարով։ Կգործի մի քանի վայրկյանում։',
    confirmLabel: useSecondary ? 'Միացնել' : 'Վերադարձնել',
    cancelLabel: 'Ոչ',
  })
  if (ok) await save({ useSecondary })
}

async function saveNumber() {
  if (!state.value || saving.value) return
  const value = draft.value.trim()
  draftError.value = null
  if (value === '' && state.value.useSecondary) {
    draftError.value = 'Միացված համարը ջնջել չի կարելի. նախ վերադարձրեք հիմնականը'
    return
  }
  if (value !== '' && !PHONE_PATTERN.test(value)) {
    draftError.value = 'Համարը պետք է լինի այս ձևաչափով՝ +37491000001'
    return
  }
  if (value === CONTACT_PHONE.replace(/\s/g, '')) {
    draftError.value = 'Երկրորդ համարը չի կարող նույնը լինել, ինչ հիմնականը'
    return
  }
  // Changing the number that is live right now changes every call button: say so first
  if (state.value.useSecondary) {
    const ok = await confirmDialog({
      title: 'Փոխե՞լ միացված համարը',
      message: `Կայքի զանգի կոճակներն անմիջապես կզանգեն ${formatIntlPhone(value)}։`,
      confirmLabel: 'Փոխել',
      cancelLabel: 'Ոչ',
    })
    if (!ok) return
  }
  await save({ useSecondary: state.value.useSecondary, secondary: value === '' ? null : value })
}

onMounted(load)
</script>

<template>
  <div class="call-phone">
    <LoadingSkeleton v-if="loading" variant="text" :count="2" />
    <template v-else-if="state">
      <div class="call-phone__options" role="radiogroup" aria-label="Զանգերի համար">
        <button
          type="button"
          role="radio"
          class="call-phone__option"
          :class="{ on: !state.useSecondary }"
          :aria-checked="!state.useSecondary"
          :disabled="saving"
          @click="choose(false)"
        >
          <strong>
            Հիմնական <AppBadge v-if="!state.useSecondary" variant="success">Միացված է</AppBadge>
          </strong>
          <span class="call-phone__number">{{ CONTACT_PHONE }}</span>
          <span>Բիզնեսի համարը։ Լռելյայն։</span>
        </button>
        <button
          type="button"
          role="radio"
          class="call-phone__option"
          :class="{ on: state.useSecondary }"
          :aria-checked="state.useSecondary"
          :disabled="saving"
          @click="choose(true)"
        >
          <strong>
            Երկրորդ <AppBadge v-if="state.useSecondary" variant="success">Միացված է</AppBadge>
          </strong>
          <span class="call-phone__number">{{ secondaryLabel }}</span>
          <span>Միայն զանգի կոճակներում և չվճարած վարորդների քարտերում։</span>
        </button>
      </div>

      <form class="call-phone__edit" @submit.prevent="saveNumber">
        <AppInput
          :model-value="draft"
          type="tel"
          label="Երկրորդ համարը"
          placeholder="+374XXXXXXXX"
          :error="draftError ?? undefined"
          @update:model-value="onDraftInput"
        />
        <AppButton type="submit" variant="outline" :disabled="saving || !draftChanged">Պահպանել համարը</AppButton>
      </form>

      <p v-if="state.updatedAt" class="call-phone__meta">Փոխվել է՝ {{ formatDateTimeNumeric(state.updatedAt) }}</p>
    </template>
    <p v-if="error" class="call-phone__error" role="alert">
      {{ error }}
      <AppButton v-if="!state" variant="ghost" size="sm" type="button" @click="load">Կրկին փորձել</AppButton>
    </p>
  </div>
</template>

<style scoped lang="scss">
.call-phone {
  display: grid;
  gap: var(--space-3);

  &__options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--space-3);
  }

  &__option {
    display: grid;
    gap: 4px;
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

  & &__number {
    font-size: 1.1rem;
    font-weight: 700;
    color: var(--color-text);
  }

  &__edit {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-2);

    > :first-child {
      flex: 1 1 220px;
      max-width: 320px;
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
