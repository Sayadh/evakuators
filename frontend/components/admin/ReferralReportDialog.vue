<script setup lang="ts">
import { referralsRepository } from '~/repositories'
import type { ReferralBalance, ReferralReportStatus } from '~/types/referral'
import { extractErrorMessage } from '~/utils/errors'
import { yerevanDateKey } from '~/utils/formatters'
import { reportFileName, reportPeriod, type ReportPeriodChoice } from '~/utils/referralReport'

/** `driver`: the driver the page is looking at — the report can then be his account only */
const props = defineProps<{ driver: ReferralBalance | null }>()
const open = defineModel<boolean>({ required: true })

const PERIOD_OPTIONS: { value: ReportPeriodChoice; label: string }[] = [
  { value: 'this-month', label: 'Այս ամիս' },
  { value: 'last-month', label: 'Նախորդ ամիս' },
  { value: 'month', label: 'Այլ ամիս' },
  { value: 'range', label: 'Միջակայք' },
  { value: 'all', label: 'Ամբողջ ժամանակը' },
]

const STATUS_OPTIONS = [
  { value: 'open', label: 'Չփակված' },
  { value: 'paid', label: 'Փակված' },
  { value: '', label: 'Բոլորը' },
]

const choice = ref<ReportPeriodChoice>('this-month')
const status = ref<ReferralReportStatus | ''>('open')
const month = ref('')
const from = ref('')
const to = ref('')
const onlyDriver = ref(true)
const busy = ref(false)
const error = ref('')

watch(open, (isOpen) => {
  if (!isOpen) return
  onlyDriver.value = true
  error.value = ''
})

const resolved = computed(() =>
  reportPeriod(choice.value, { today: yerevanDateKey(new Date()), month: month.value, from: from.value, to: to.value }),
)

async function download(): Promise<void> {
  const { period, error: invalid } = resolved.value
  if (invalid) {
    error.value = invalid
    return
  }
  busy.value = true
  error.value = ''
  try {
    const blob = await referralsRepository.exportReport({
      ...(status.value ? { status: status.value } : {}),
      ...(period ?? {}),
      ...(props.driver && onlyDriver.value ? { towTruckId: props.driver.towTruckId } : {}),
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = reportFileName(period)
    link.click()
    URL.revokeObjectURL(url)
    open.value = false
  } catch (cause) {
    error.value = extractErrorMessage(cause, 'Հաշվետվությունը ներբեռնել չհաջողվեց։')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AppModal v-model="open" title="Ներբեռնել հաշվետվություն">
    <div class="report-dialog">
      <AppChoiceChips v-model="choice" :options="PERIOD_OPTIONS" label="Ժամանակահատված" name="report-period" />
      <label v-if="choice === 'month'" class="report-dialog__field">
        Ամիսը
        <input v-model="month" type="month" class="report-dialog__input">
      </label>
      <div v-else-if="choice === 'range'" class="report-dialog__range">
        <AppInput v-model="from" type="date" label="Սկիզբ" />
        <AppInput v-model="to" type="date" label="Ավարտ" />
      </div>
      <p class="report-dialog__hint">Ըստ պատվերի ամսաթվի։</p>

      <AppChoiceChips v-model="status" :options="STATUS_OPTIONS" label="Կարգավիճակ" name="report-status" />
      <p v-if="status === 'open'" class="report-dialog__hint">Ներառում է նաև առանց գումարի պատվերները՝ նշումով։</p>

      <AppCheckbox v-if="driver" v-model="onlyDriver" :label="`Միայն ${driver.name}`" />

      <p v-if="error" class="report-dialog__error" role="alert">{{ error }}</p>
      <AppButton block :disabled="busy" @click="download">
        {{ busy ? 'Ներբեռնվում է…' : 'Ներբեռնել' }}
      </AppButton>
    </div>
  </AppModal>
</template>

<style scoped lang="scss">
.report-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  &__field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 0.875rem;
  }

  &__input {
    height: 40px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }

  &__range {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }

  &__hint {
    margin: 0;
    color: var(--color-text-secondary);
    font-size: 0.8125rem;
  }

  &__error {
    margin: 0;
    color: var(--color-danger);
  }
}
</style>
