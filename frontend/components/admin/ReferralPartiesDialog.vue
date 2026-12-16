<script setup lang="ts">
import { referralsRepository } from '~/repositories'
import type { AdminDriver } from '~/types/adminDriver'
import type { Referral, ReferralSource } from '~/types/referral'
import { extractErrorMessage } from '~/utils/errors'

/**
 * Fix a job logged against the wrong hands (2026-12-16): the driver we gave it
 * to, where it came from, and — for «Վարորդից» — the driver who handed it to
 * us. Saves in place, so a mistake never means cancelling and logging anew.
 * The backend recomputes the money for the new hands and refuses once any of
 * it is paid; this dialog is only opened before that.
 */
const props = defineProps<{ referral: Referral }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [] }>()

const SOURCE_OPTIONS = [
  { value: 'ADMIN', label: 'Ադմինից' },
  { value: 'SITE', label: 'Կայքից' },
  { value: 'DRIVER', label: 'Վարորդից' },
]

/** Only the fields the picker shows — the row carries no full driver card */
function asDriver(id: number, name: string, phone: string): AdminDriver {
  return { id, driverName: name, phone, locationName: '' } as AdminDriver
}

const executor = ref<AdminDriver | null>(null)
const referrer = ref<AdminDriver | null>(null)
const source = ref<ReferralSource>('ADMIN')
const saving = ref(false)
const error = ref('')

// Fresh from the row every time the dialog opens, so a cancelled edit leaves nothing behind
watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    const r = props.referral
    executor.value = asDriver(r.towTruckId, r.driverName, r.driverPhone)
    referrer.value = r.referrer ? asDriver(r.referrer.towTruckId, r.referrer.name, r.referrer.phone) : null
    source.value = r.source
    error.value = ''
  },
  { immediate: true },
)

const problem = computed(() => {
  if (!executor.value) return 'Ընտրեք վարորդին, ում փոխանցել ենք'
  if (source.value === 'DRIVER' && !referrer.value) return 'Ընտրեք պատվերը փոխանցած վարորդին'
  if (source.value === 'DRIVER' && referrer.value?.id === executor.value.id) {
    return 'Վարորդը չի կարող պատվերը փոխանցել ինքն իրեն'
  }
  return ''
})

const unchanged = computed(
  () =>
    executor.value?.id === props.referral.towTruckId &&
    source.value === props.referral.source &&
    (source.value !== 'DRIVER' || referrer.value?.id === props.referral.referrer?.towTruckId),
)

async function save(): Promise<void> {
  if (problem.value || unchanged.value || saving.value || !executor.value) return
  saving.value = true
  error.value = ''
  try {
    await referralsRepository.setParties(props.referral.id, {
      towTruckId: executor.value.id,
      source: source.value,
      ...(source.value === 'DRIVER' && referrer.value ? { referrerTowTruckId: referrer.value.id } : {}),
    })
    open.value = false
    emit('saved')
  } catch (cause) {
    error.value = extractErrorMessage(cause, 'Պահպանել չհաջողվեց։')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal v-model="open" title="Խմբագրել փոխանցումը">
    <div class="parties">
      <ReferrerPicker v-model="executor" label="Ո՞ր վարորդին ենք փոխանցել" />

      <div class="parties__source">
        <span class="parties__label">Որտեղի՞ց է եկել</span>
        <AppChoiceChips v-model="source" :options="SOURCE_OPTIONS" name="referral-edit-source" />
      </div>

      <ReferrerPicker v-if="source === 'DRIVER'" v-model="referrer" :exclude-id="executor?.id ?? null" />

      <p v-if="referral.orderAmount !== undefined" class="parties__note">
        Միջնորդավճարը և փոխանցողի բաժինը կվերահաշվարկվեն նոր տվյալներով։
      </p>
      <p v-if="problem" class="parties__muted">{{ problem }}</p>
      <p v-if="error" class="parties__error" role="alert">{{ error }}</p>

      <div class="parties__actions">
        <AppButton variant="ghost" type="button" :disabled="saving" @click="open = false">Չեղարկել</AppButton>
        <AppButton variant="primary" type="button" :disabled="saving || !!problem || unchanged" @click="save">
          Պահպանել
        </AppButton>
      </div>
    </div>
  </AppModal>
</template>

<style scoped lang="scss">
.parties {
  display: grid;
  gap: var(--space-4);

  &__source {
    display: grid;
    gap: var(--space-2);
  }

  &__label {
    font-size: 0.9rem;
    font-weight: 600;
  }

  &__note,
  &__muted {
    margin: 0;
    font-size: 0.85rem;
    color: var(--color-text-secondary);
  }

  &__error {
    margin: 0;
    color: var(--color-danger, #b42318);
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
}
</style>
