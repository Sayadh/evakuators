<script setup lang="ts">
import type { TowTruckCard } from '~/types/towTruck'

/** Static copy lives in i18n/locales */
const { t } = useI18n()

interface Props {
  towTrucks: TowTruckCard[]
  pending?: boolean
  skeletonCount?: number
  /** 'grid' (default, responsive 1/2/3 columns) or 'stack' (always a single column) */
  layout?: 'grid' | 'stack'
  /**
   * A visually hidden `<h2>` above the cards, for pages where the cards'
   * `<h3>` names would otherwise follow the page's `<h1>` directly — a
   * skipped heading level, which screen-reader navigation and Lighthouse
   * both flag. Leave it unset where the page already has its own `<h2>`.
   */
  heading?: string
  /** Load the first card's photo eagerly at high priority — see TowTruckCard's `priority`. */
  prioritizeFirst?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  pending: false,
  skeletonCount: 6,
  layout: 'grid',
  heading: undefined,
  prioritizeFirst: false,
})

const listClass = computed(() => (props.layout === 'stack' ? 'card-stack' : 'card-grid'))
</script>

<template>
  <div>
    <h2 v-if="heading" class="visually-hidden">{{ heading }}</h2>
    <div v-if="pending" :class="listClass">
      <LoadingSkeleton variant="card" :count="skeletonCount" />
    </div>

    <div v-else-if="towTrucks.length > 0" :class="listClass">
      <TowTruckCard
        v-for="(truck, index) in towTrucks"
        :key="truck.id"
        :tow-truck="truck"
        :priority="prioritizeFirst && index === 0"
      />
    </div>

    <slot v-else name="empty">
      <EmptyState
        :title="t('list.emptyTitle')"
        :description="t('list.emptyText')"
      />
    </slot>
  </div>
</template>
