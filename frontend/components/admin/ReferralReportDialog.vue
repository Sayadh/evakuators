<script setup lang="ts">
import { referralsRepository } from '~/repositories'
import type {
  ReferralPageFilters,
  ReferralReportDriver,
  ReferralReportQuery,
  ReferralRole,
  ReferralSource,
  ReferralStatus,
} from '~/types/referral'
import { extractErrorMessage } from '~/utils/errors'
import { yerevanDateKey } from '~/utils/formatters'
import { reportFileName, reportPeriod, type ReportPeriod, type ReportPeriodChoice } from '~/utils/referralReport'

/**
 * The report starts from the page as it is filtered (2026-12-19): its status,
 * source and side, and the driver — the pressed card or the one the search
 * points at. What the admin sees is what he downloads, and a single driver's
 * file is his history alone, ready to send to him.
 */
const props = defineProps<{ driver: ReferralReportDriver | null; filters: ReferralPageFilters }>()
const open = defineModel<boolean>({ required: true })

const PERIOD_OPTIONS: { value: ReportPeriodChoice; label: string }[] = [
  { value: 'all', label: 'Ամբողջ ժամանակը' },
  { value: 'this-month', label: 'Այս ամիս' },
  { value: 'last-month', label: 'Նախորդ ամիս' },
  { value: 'month', label: 'Այլ ամիս' },
  { value: 'range', label: 'Միջակայք' },
]

/** The page's own status chips, so the dialog never offers a set the page did not show */
const STATUS_OPTIONS: { value: ReferralStatus | ''; label: string }[] = [
  { value: 'unpaid', label: 'Չփակված' },
  { value: 'no-amount', label: 'Գումար չկա' },
  { value: 'paid', label: 'Փակված' },
  { value: '', label: 'Բոլորը' },
]

const SOURCE_LABELS: Record<ReferralSource, string> = { ADMIN: 'Ադմինից', SITE: 'Կայքից', DRIVER: 'Վարորդից' }
const ROLE_LABELS: Record<ReferralRole, string> = {
  executor: 'Մենք ենք փոխանցել նրան',
  referrer: 'Նա է ուղարկել մեզ',
}

const choice = ref<ReportPeriodChoice>('all')
const status = ref<ReferralStatus | ''>('unpaid')
const month = ref('')
const from = ref('')
const to = ref('')
const onlyDriver = ref(true)
const busy = ref(false)
const error = ref('')

// Every opening starts again from the page: a filter changed since the last download wins
watch(open, (isOpen) => {
  if (!isOpen) return
  choice.value = 'all'
  status.value = props.filters.status
  onlyDriver.value = true
  error.value = ''
})

/** Narrowed to one driver, or to the drivers the search matches, or to nobody in particular */
const narrowing = computed<'driver' | 'search' | null>(() =>
  props.driver ? 'driver' : props.filters.search ? 'search' : null,
)

/** The page filters the dialog has no control of, shown so the file is never a surprise */
const appliedFilters = computed(() => {
  const labels: string[] = []
  if (props.filters.source) labels.push(`Աղբյուր՝ ${SOURCE_LABELS[props.filters.source]}`)
  if (props.filters.role && narrowing.value && onlyDriver.value) labels.push(ROLE_LABELS[props.filters.role])
  return labels
})

const resolved = computed(() =>
  reportPeriod(choice.value, { today: yerevanDateKey(new Date()), month: month.value, from: from.value, to: to.value }),
)

function query(period: ReportPeriod | undefined): ReferralReportQuery {
  const narrowed = onlyDriver.value && narrowing.value !== null
  return {
    ...(status.value ? { status: status.value } : {}),
    ...(period ?? {}),
    ...(props.filters.source ? { source: props.filters.source } : {}),
    ...(narrowed && props.driver ? { towTruckId: props.driver.towTruckId } : {}),
    ...(narrowed && !props.driver ? { search: props.filters.search } : {}),
    ...(narrowed && props.filters.role ? { role: props.filters.role } : {}),
  }
}

async function download(): Promise<void> {
  const { period, error: invalid } = resolved.value
  if (invalid) {
    error.value = invalid
    return
  }
  busy.value = true
  error.value = ''
  try {
    const request = query(period ?? undefined)
    const blob = await referralsRepository.exportReport(request)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = reportFileName(period ?? undefined, request.towTruckId)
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
      <AppCheckbox v-if="narrowing === 'driver'" v-model="onlyDriver" :label="`Միայն ${driver!.name}`" />
      <AppCheckbox
        v-else-if="narrowing === 'search'"
        v-model="onlyDriver"
        :label="`Միայն «${filters.search}» որոնմանը համապատասխանող վարորդները`"
      />
      <p v-if="narrowing === 'driver' && onlyDriver" class="report-dialog__hint">
        Ֆայլում կլինի միայն նրա պատմությունը՝ ամսաթիվ, որտեղից → ուր, գումար, վճարելիք և կարգավիճակ։ Կարող եք ուղարկել նրան։
      </p>

      <AppChoiceChips v-model="status" :options="STATUS_OPTIONS" label="Կարգավիճակ" name="report-status" />

      <AppChoiceChips v-model="choice" :options="PERIOD_OPTIONS" label="Ժամանակահատված" name="report-period" />
      <label v-if="choice === 'month'" class="report-dialog__field">
        Ամիսը
        <input v-model="month" type="month" class="report-dialog__input">
      </label>
      <div v-else-if="choice === 'range'" class="report-dialog__range">
        <AppInput v-model="from" type="date" label="Սկիզբ" />
        <AppInput v-model="to" type="date" label="Ավարտ" />
      </div>
      <p v-if="choice !== 'all'" class="report-dialog__hint">Ըստ պատվերի ամսաթվի։</p>

      <p v-if="appliedFilters.length" class="report-dialog__applied">
        Էջի ֆիլտրից՝ <span v-for="label in appliedFilters" :key="label" class="report-dialog__tag">{{ label }}</span>
      </p>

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

  &__applied {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    color: var(--color-text-secondary);
    font-size: 0.8125rem;
  }

  &__tag {
    padding: 2px var(--space-2);
    border-radius: var(--radius-full);
    background: var(--color-bg);
    color: var(--color-text);
  }

  &__error {
    margin: 0;
    color: var(--color-danger);
  }
}
</style>
