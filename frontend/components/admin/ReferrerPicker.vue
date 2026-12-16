<script setup lang="ts">
import { adminDriversRepository } from '~/repositories'
import type { AdminDriver } from '~/types/adminDriver'
import { extractErrorMessage } from '~/utils/errors'
import { formatLocalPhone } from '~/utils/formatPhone'

/**
 * Picks a driver by name or phone — the one who handed a job to us, or (with
 * `label`) the one we gave it to.
 */
const props = withDefaults(defineProps<{ excludeId?: number | null; label?: string }>(), {
  excludeId: null,
  label: 'Ո՞ր վարորդն է փոխանցել',
})
const selected = defineModel<AdminDriver | null>({ required: true })

const SEARCH_DEBOUNCE_MS = 300
const MAX_RESULTS = 8

const search = ref('')
const results = ref<AdminDriver[]>([])
const loading = ref(false)
const error = ref('')

let timer: ReturnType<typeof setTimeout> | undefined
let requestId = 0

watch(search, (value) => {
  clearTimeout(timer)
  const query = value.trim()
  if (!query) {
    results.value = []
    return
  }
  timer = setTimeout(() => void find(query), SEARCH_DEBOUNCE_MS)
})

async function find(query: string): Promise<void> {
  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const { items } = await adminDriversRepository.list({ search: query })
    if (current === requestId) {
      results.value = items.filter((driver) => driver.id !== props.excludeId).slice(0, MAX_RESULTS)
    }
  } catch (cause) {
    if (current === requestId) error.value = extractErrorMessage(cause, 'Որոնել չհաջողվեց։')
  } finally {
    if (current === requestId) loading.value = false
  }
}

function pick(driver: AdminDriver): void {
  selected.value = driver
  search.value = ''
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="referrer-picker">
    <div v-if="selected" class="referrer-picker__selected">
      <span>
        <strong>{{ selected.companyName ?? selected.driverName }}</strong> · {{ formatLocalPhone(selected.phone) }}
      </span>
      <button type="button" class="referrer-picker__link" @click="selected = null">Փոխել</button>
    </div>
    <template v-else>
      <AppInput v-model="search" :label="label" placeholder="Անուն կամ հեռախոս" />
      <p v-if="error" class="referrer-picker__error" role="alert">{{ error }}</p>
      <p v-else-if="loading" class="referrer-picker__muted">Որոնվում է…</p>
      <p v-else-if="search.trim() && results.length === 0" class="referrer-picker__muted">Վարորդ չի գտնվել</p>
      <ul v-if="results.length" class="referrer-picker__results">
        <li v-for="driver in results" :key="driver.id">
          <button type="button" class="referrer-picker__option" @click="pick(driver)">
            <strong>{{ driver.companyName ?? driver.driverName }}</strong>
            <span>{{ formatLocalPhone(driver.phone) }} · {{ driver.locationName }}</span>
          </button>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped lang="scss">
.referrer-picker {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);

  &__selected {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-primary);
    border-radius: var(--radius-sm);
  }

  &__link {
    border: none;
    background: none;
    color: var(--color-text-secondary);
    text-decoration: underline;
    cursor: pointer;
  }

  &__results {
    max-height: 240px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    list-style: none;
  }

  &__option {
    display: flex;
    flex-direction: column;
    width: 100%;
    padding: var(--space-2) var(--space-3);
    border: none;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
    text-align: left;
    cursor: pointer;

    span {
      color: var(--color-text-secondary);
      font-size: 0.85rem;
    }

    &:hover,
    &:focus-visible {
      background: var(--color-bg);
    }
  }

  &__muted {
    margin: 0;
    color: var(--color-text-secondary);
  }

  &__error {
    margin: 0;
    color: var(--color-danger);
  }
}
</style>
