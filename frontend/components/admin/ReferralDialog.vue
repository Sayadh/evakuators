<script setup lang="ts">
import { referralsRepository } from '~/repositories'
import type { AdminDriver } from '~/types/adminDriver'
import type { Referral, ReferralSource } from '~/types/referral'
import { referralPlace } from '~/utils/adminDriverFilters'
import { extractErrorMessage } from '~/utils/errors'
import { parseOrderAmount } from '~/utils/referralCommission'
import { referralMessage } from '~/utils/referralMessage'

const props = defineProps<{
  driver: AdminDriver | null
  /** The page's filters — filed as the referral's place when one is chosen */
  initialRegion: string
  initialPlace: string
}>()

const emit = defineEmits<{ close: [recorded: boolean] }>()

const source = ref<ReferralSource>('ADMIN')
const referrer = ref<AdminDriver | null>(null)
const amount = ref('')
const routeFrom = ref('')
const routeTo = ref('')
const saved = ref<Referral | null>(null)
const rule = useCommissionRule()
const saving = ref(false)
const error = ref('')

const canSave = computed(
  () =>
    routeFrom.value.trim() !== '' &&
    (source.value !== 'DRIVER' || referrer.value !== null) &&
    (!amount.value.trim() || parseOrderAmount(amount.value) !== null),
)

watch(
  () => props.driver,
  (driver) => {
    if (!driver) return
    source.value = 'ADMIN'
    referrer.value = null
    amount.value = ''
    routeFrom.value = ''
    routeTo.value = ''
    saved.value = null
    error.value = ''
  },
)

async function save(): Promise<void> {
  if (!props.driver || !canSave.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const place = referralPlace(props.initialRegion, props.initialPlace)
    const orderAmount = parseOrderAmount(amount.value)
    saved.value = await referralsRepository.record({
      towTruckId: props.driver.id,
      ...(place ? { locationSlug: place.slug, locationName: place.name, locationType: place.type } : {}),
      source: source.value,
      ...(source.value === 'DRIVER' && referrer.value ? { referrerTowTruckId: referrer.value.id } : {}),
      routeFrom: routeFrom.value.trim(),
      ...(routeTo.value.trim() ? { routeTo: routeTo.value.trim() } : {}),
      ...(orderAmount ? { orderAmount } : {}),
    })
  } catch (cause) {
    error.value = extractErrorMessage(cause, 'Գրանցել չհաջողվեց։')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal
    :model-value="driver !== null"
    :title="saved ? 'Պատվերը գրանցված է' : 'Փոխանցել պատվեր'"
    @update:model-value="emit('close', saved !== null)"
  >
    <ReferralMessage
      v-if="driver && saved"
      :text="referralMessage(saved, rule)"
      :phone="driver.phone"
      :whatsapp="driver.whatsapp"
      :telegram="driver.telegram"
    />
    <div v-else-if="driver" class="referral-dialog">
      <p class="referral-dialog__driver">
        <strong>{{ driver.companyName ?? driver.driverName }}</strong> · {{ driver.phone }}
      </p>
      <ReferralTermsFields
        v-model:source="source"
        v-model:referrer="referrer"
        v-model:amount="amount"
        v-model:route-from="routeFrom"
        v-model:route-to="routeTo"
        :driver-id="driver.id"
      />
      <p v-if="error" class="referral-dialog__error" role="alert">{{ error }}</p>
      <AppButton variant="success" block :disabled="!canSave || saving" @click="save">
        {{ saving ? 'Պահպանվում է…' : 'Գրանցել պատվերը' }}
      </AppButton>
    </div>
  </AppModal>
</template>

<style scoped lang="scss">
.referral-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  &__driver {
    margin: 0;
  }

  &__error {
    margin: 0;
    color: var(--color-danger);
  }
}
</style>
