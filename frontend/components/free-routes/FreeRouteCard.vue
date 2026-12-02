<script setup lang="ts">
import type { FreeRoute } from '~/types/freeRoute'
import { useDriverContacts } from '~/composables/useDriverContacts'
import { trackPhoneClick } from '~/utils/analytics'
import { formatDepartureRange } from '~/utils/formatters'
import { getPhoneHref } from '~/utils/formatPhone'
import { formatRouteLocation } from '~/utils/freeRouteLocation'
import { getTowTruckRoute } from '~/utils/routeHelpers'

interface Props {
  route: FreeRoute
}

const props = defineProps<Props>()

const { t, locale } = useI18n()
const { vehicleTypeLabel } = useCatalogLabels()

const startLabel = computed(() =>
  formatRouteLocation(props.route.startRegionSlug, props.route.startCitySlug, locale.value),
)
const endLabel = computed(() =>
  formatRouteLocation(props.route.endRegionSlug, props.route.endCitySlug, locale.value),
)
const vehicleLabel = computed(() => vehicleTypeLabel(props.route.driver.vehicleType))
// The operator's number for a driver who has not paid; the driver's own for a
// signed-in admin (useDriverContacts).
const driverContacts = useDriverContacts(() => props.route.driver)
const phoneHref = computed(() => getPhoneHref(driverContacts.value.phone))

function onPhoneClick(): void {
  trackPhoneClick(props.route.driver.slug)
}
</script>

<template>
  <article class="route-card">
    <NuxtLinkLocale :to="getTowTruckRoute(route.driver.slug)" class="route-card__link">
      <div class="route-card__path">
        <span class="route-card__place">
          <AppIcon name="map-pin" :size="15" />
          {{ startLabel }}
        </span>
        <AppIcon name="arrow-right" :size="16" class="route-card__arrow" />
        <span class="route-card__place">
          <AppIcon name="map-pin" :size="15" />
          {{ endLabel }}
        </span>
      </div>

      <p class="route-card__time">
        <AppIcon name="clock" :size="15" />
        {{ formatDepartureRange(route.departureAt, route.estimatedArrivalAt, locale) }}
      </p>

      <p v-if="route.description" class="route-card__note">{{ route.description }}</p>

      <div class="route-card__driver">
        <AppIcon name="user" :size="15" />
        <span>{{ route.driver.name }}</span>
        <span class="route-card__vehicle">· {{ vehicleLabel }}</span>
      </div>
    </NuxtLinkLocale>

    <a :href="phoneHref" class="route-card__call" @click="onPhoneClick">
      <AppIcon name="phone" :size="18" />
      {{ t('card.call') }}
    </a>
  </article>
</template>

<style scoped lang="scss">
.route-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  padding: var(--space-4);
  transition: box-shadow var(--transition);

  &:hover {
    box-shadow: var(--shadow-md);
  }

  &__link {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    color: var(--color-text);
  }

  &__path {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    font-weight: 700;
  }

  &__place {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);

    svg {
      color: var(--color-text-muted);
    }
  }

  &__arrow {
    color: var(--color-accent);
    flex-shrink: 0;
  }

  &__time {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    font-size: 0.88rem;
    color: var(--color-text-secondary);

    svg {
      color: var(--color-text-muted);
    }
  }

  &__note {
    margin: 0;
    font-size: 0.88rem;
    color: var(--color-text-secondary);
  }

  &__driver {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    font-size: 0.88rem;

    svg {
      color: var(--color-text-muted);
    }
  }

  &__vehicle {
    color: var(--color-text-muted);
  }

  &__call {
    /* Pinned to the bottom of the card, not to the end of the text above it.
       These cards sit in a grid, so a row stretches every card to the tallest
       one in it — and the content genuinely varies: one route has a
       description, another's time range wraps onto two lines because it
       crosses midnight. Without this the button lands at a different height in
       every card of the row, and the one thing a reader is aiming for is the
       one thing that keeps moving. Same line, same reason, as
       `truck-card__actions`. */
    margin-top: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--color-success);
    color: #fff;
    font-weight: 700;
    transition: background var(--transition);

    &:hover {
      background: #178a49;
      color: #fff;
    }
  }
}
</style>
