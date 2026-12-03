<script setup lang="ts">
import { referralsRepository } from '~/repositories'
import type { AdminDriver } from '~/types/adminDriver'
import type { Referral, ReferralSource } from '~/types/referral'
import { referralPlace } from '~/utils/adminDriverFilters'
import { extractErrorMessage } from '~/utils/errors'
import { buildCityOptions, buildRegionOptions } from '~/utils/geography'
import { parseOrderAmount } from '~/utils/referralCommission'
import { referralMessage } from '~/utils/referralMessage'

const props = defineProps<{
  driver: AdminDriver | null
  /** The page's own filters — usually where the customer is */
  initialRegion: string
  initialPlace: string
}>()

const emit = defineEmits<{ close: [recorded: boolean] }>()

const region = ref('')
const place = ref('')
const source = ref<ReferralSource | ''>('')
const amount = ref('')
const routeFrom = ref('')
const routeTo = ref('')
const saved = ref<Referral | null>(null)
const saving = ref(false)
const error = ref('')

const regionOptions = buildRegionOptions()
const placeOptions = computed(() => buildCityOptions(region.value))
const location = computed(() => referralPlace(region.value, place.value))
const canSave = computed(
  () => location.value !== null && source.value !== '' && (!amount.value.trim() || parseOrderAmount(amount.value) !== null),
)

watch(
  () => props.driver,
  (driver) => {
    if (!driver) return
    region.value = props.initialRegion
    place.value = props.initialPlace
    source.value = ''
    amount.value = ''
    routeFrom.value = ''
    routeTo.value = ''
    saved.value = null
    error.value = ''
  },
)
function selectRegion(value: string): void {
  region.value = value
  place.value = ''
}

async function save(): Promise<void> {
  if (!props.driver || !location.value || source.value === '' || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const orderAmount = parseOrderAmount(amount.value)
    saved.value = await referralsRepository.record({
      towTruckId: props.driver.id,
      locationSlug: location.value.slug,
      locationName: location.value.name,
      locationType: location.value.type,
      source: source.value,
      ...(orderAmount ? { orderAmount } : {}),
      ...(routeFrom.value.trim() ? { routeFrom: routeFrom.value.trim() } : {}),
      ...(routeTo.value.trim() ? { routeTo: routeTo.value.trim() } : {}),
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
    :title="saved ? 'Ուղղորդումը գրանցված է' : 'Ուղղորդել'"
    @update:model-value="emit('close', saved !== null)"
  >
    <ReferralMessage
      v-if="driver && saved"
      :text="referralMessage(saved)"
      :phone="driver.phone"
      :whatsapp="driver.whatsapp"
      :telegram="driver.telegram"
    />
    <div v-else-if="driver" class="referral-dialog">
      <p class="referral-dialog__driver">
        <strong>{{ driver.companyName ?? driver.driverName }}</strong> · {{ driver.phone }}
      </p>
      <div class="referral-dialog__place">
        <AppSelect
          :model-value="region"
          :options="regionOptions"
          label="Որտեղ է հաճախորդը"
          placeholder="Ընտրեք մարզը"
          @update:model-value="selectRegion"
        />
        <AppSelect
          v-model="place"
          :options="placeOptions"
          label="Քաղաք կամ թաղամաս"
          :placeholder="region ? 'Ամբողջ տարածքը' : 'Նախ ընտրեք մարզը'"
          :disabled="!region"
        />
      </div>
      <ReferralTermsFields
        v-model:source="source"
        v-model:amount="amount"
        v-model:route-from="routeFrom"
        v-model:route-to="routeTo"
      />
      <p v-if="error" class="referral-dialog__error" role="alert">{{ error }}</p>
      <AppButton variant="success" block :disabled="!canSave || saving" @click="save">
        {{ saving ? 'Պահպանվում է…' : 'Գրանցել ուղղորդումը' }}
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

  &__place {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }

  &__error {
    margin: 0;
    color: var(--color-danger);
  }
}
</style>
