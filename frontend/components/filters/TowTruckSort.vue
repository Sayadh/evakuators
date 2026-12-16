<script setup lang="ts">
import { useTowTruckFiltersStore } from '~/stores/towTruckFilters'
import { SORT_OPTIONS } from '~/constants/sort'
import { SortOption } from '~/types/enums'

const store = useTowTruckFiltersStore()

const sortValue = computed({
  get: () => store.sort as string,
  set: (value: string) => store.setSort(value as SortOption),
})

const { t } = useI18n()

/** The Armenian labels on `SORT_OPTIONS` stay the fallback — see `useCatalogLabels`. */
const SORT_LABEL_KEYS: Record<SortOption, string> = {
  [SortOption.Recommended]: 'sort.recommended',
  [SortOption.Price]: 'sort.lowestPrice',
}

const options = computed(() =>
  SORT_OPTIONS.map((option) => ({
    value: option.value as string,
    label: t(SORT_LABEL_KEYS[option.value] ?? '') || option.label,
  })),
)
</script>

<template>
  <div class="sort">
    <span class="sort__label">{{ t('sort.label') }}</span>
    <AppSelect
      v-model="sortValue"
      :options="options"
      :aria-label="t('sort.label')"
      class="sort__select"
    />
  </div>
</template>

<style scoped lang="scss">
.sort {
  display: flex;
  align-items: center;
  gap: var(--space-2);

  &__label {
    font-size: 0.9rem;
    color: var(--color-text-secondary);
    white-space: nowrap;

    @media (max-width: 479px) {
      display: none;
    }
  }

  &__select {
    min-width: 200px;
  }
}
</style>
