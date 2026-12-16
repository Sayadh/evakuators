<script setup lang="ts">
import type { SelectOption } from '~/types/common'

interface Props {
  modelValue: string
  options: SelectOption[]
  label?: string
  placeholder?: string
  disabled?: boolean
  error?: string
  /**
   * Short helper text rendered between the label and the field — for
   * explaining what a field means, not for validation (that's `error`).
   * Wired to the select via `aria-describedby` so screen readers announce it.
   */
  hint?: string
  /**
   * Accessible name when there is no visible `label` (e.g. the sort select,
   * whose text label is hidden on phones). A select with no name at all is
   * announced as just "combo box" and fails Lighthouse's label audit.
   */
  ariaLabel?: string
}

const props = withDefaults(defineProps<Props>(), {
  label: undefined,
  placeholder: undefined,
  disabled: false,
  error: undefined,
  hint: undefined,
  ariaLabel: undefined,
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const id = useId()

const { t } = useI18n()

/**
 * Every caller that means something specific by "choose one" already passes
 * its own `placeholder` (see `LocationSearch.vue`) — this is only the generic
 * fallback for the few that don't, and it has to come from `t()` rather than
 * a prop default: a prop default is evaluated once, outside any component's
 * `setup()`, so a literal string there cannot reach `useI18n()` and cannot
 * change when the visitor's language does.
 */
const effectivePlaceholder = computed(() => props.placeholder ?? t('common.selectPlaceholder'))

/** The placeholder is the selected option only when no real option carries the value (some callers use `''` for "all"). */
const showsPlaceholder = computed(() => !props.options.some((option) => option.value === props.modelValue))

function onChange(event: Event): void {
  emit('update:modelValue', (event.target as HTMLSelectElement).value)
}
</script>

<template>
  <div class="app-select">
    <label v-if="label" :for="id" class="app-select__label">
      {{ label }}
      <slot name="label-suffix" />
    </label>
    <p v-if="hint" :id="`${id}-hint`" class="app-select__hint">{{ hint }}</p>
    <div class="app-select__wrap">
      <select
        :id="id"
        class="app-select__field"
        :class="{ 'app-select__field--placeholder': !modelValue }"
        :value="modelValue"
        :disabled="disabled"
        :aria-describedby="hint ? `${id}-hint` : undefined"
        :aria-label="label ? undefined : ariaLabel"
        @change="onChange"
      >
        <!-- `selected` as well as the select's `:value`: Vue's SSR prints
             `value` as an attribute on <select>, which HTML ignores, so
             without it the server HTML shows the placeholder until hydration. -->
        <option value="" disabled :selected="showsPlaceholder">{{ effectivePlaceholder }}</option>
        <option
          v-for="option in props.options"
          :key="option.value"
          :value="option.value"
          :selected="option.value === modelValue"
        >
          {{ option.label }}
        </option>
      </select>
      <AppIcon name="chevron-down" :size="18" class="app-select__chevron" />
    </div>
    <p v-if="error" class="app-select__error">{{ error }}</p>
  </div>
</template>

<style scoped lang="scss">
.app-select {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);

  &__label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--color-text);
  }

  &__hint {
    margin: 0;
    font-size: 0.82rem;
    color: var(--color-text-muted);
  }

  &__wrap {
    position: relative;
  }

  &__field {
    width: 100%;
    padding: var(--space-3) var(--space-6) var(--space-3) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    font-size: 1rem;
    font-family: inherit;
    color: var(--color-text);
    appearance: none;
    cursor: pointer;
    transition: border-color var(--transition);

    &:hover:not(:disabled) {
      border-color: var(--color-primary);
    }

    &:disabled {
      background: var(--color-bg);
      cursor: not-allowed;
    }

    &--placeholder {
      color: var(--color-text-muted);
    }
  }

  &__chevron {
    position: absolute;
    right: var(--space-3);
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-text-muted);
    pointer-events: none;
  }

  &__error {
    margin: 0;
    font-size: 0.82rem;
    color: var(--color-danger);
  }
}
</style>
