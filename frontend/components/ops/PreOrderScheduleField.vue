<script setup lang="ts">
import { formatDayRange } from '~/utils/formatters'
import { preOrderScheduleBody, preOrderScheduleProblem, type PreOrderScheduleState } from '~/utils/preOrderSchedule'

/** When the pre-order's job is planned: one day, or the first and last day of a span */
const props = defineProps<{ today: string; triedSubmit: boolean }>()
const schedule = defineModel<PreOrderScheduleState>({ required: true })

const SPAN_OPTIONS = [
  { value: 'day', label: 'Մեկ օր' },
  { value: 'range', label: 'Օրերի միջակայք' },
]

const problem = computed(() => preOrderScheduleProblem(schedule.value, props.today))
const summary = computed(() => {
  if (problem.value) return ''
  const { from, to } = preOrderScheduleBody(schedule.value)
  return formatDayRange(from, to)
})
const error = computed(() => (props.triedSubmit ? (problem.value ?? '') : ''))
</script>

<template>
  <fieldset class="schedule">
    <legend class="schedule__legend">Ե՞րբ է պետք*</legend>
    <AppChoiceChips v-model="schedule.span" :options="SPAN_OPTIONS" name="pre-order-span" />
    <div class="schedule__dates">
      <AppInput
        v-model="schedule.from"
        type="date"
        :min="today"
        :label="schedule.span === 'day' ? 'Օրը' : 'Առաջին օրը'"
      />
      <AppInput
        v-if="schedule.span === 'range'"
        v-model="schedule.to"
        type="date"
        :min="schedule.from || today"
        label="Վերջին օրը"
      />
    </div>
    <p v-if="error" class="schedule__error" role="alert">{{ error }}</p>
    <p v-else-if="summary" class="schedule__summary">Վարորդները կտեսնեն՝ <strong>{{ summary }}</strong></p>
  </fieldset>
</template>

<style scoped lang="scss">
.schedule {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  border: none;

  &__legend {
    margin-bottom: var(--space-1);
    padding: 0;
    font-weight: 600;
  }

  &__dates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 260px));
    gap: var(--space-3);
  }

  &__error {
    margin: 0;
    color: var(--color-danger, #b42318);
  }

  &__summary {
    margin: 0;
    color: var(--color-text-secondary);
  }
}
</style>
