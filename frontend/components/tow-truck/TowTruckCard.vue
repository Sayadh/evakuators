<script setup lang="ts">
import type { TowTruckCard } from '~/types/towTruck'
import { formatStartingPrice } from '~/utils/formatPrice'
import { getTowTruckRoute } from '~/utils/routeHelpers'

interface Props {
  towTruck: TowTruckCard
  /**
   * The first card of a listing at the top of the page (2026-12-16,
   * PageSpeed): on a phone its photo IS the Largest Contentful Paint, and
   * `loading="lazy"` made the browser wait for layout before even requesting
   * it. Only one card per page should set this — `fetchpriority="high"` on
   * everything is the same as on nothing.
   */
  priority?: boolean
}

const props = withDefaults(defineProps<Props>(), { priority: false })

// WhatsApp is deliberately NOT offered here — only on the full profile
// (TowTruckContactActions.vue). The card is a lightweight teaser shown to
// every visitor at once; a driver's messaging channel is the kind of detail
// that belongs on their own page, not broadcast on every listing card.
const { phoneHref, onPhoneClick } = usePhoneActions(() => props.towTruck)

const { t, locale } = useI18n()
const { vehicleTypeLabel, capacityText } = useCatalogLabels()
const areaName = useAreaName()
const locationName = useLocationName()

const displayName = computed(() => props.towTruck.companyName ?? props.towTruck.driverName)

const mainAreas = computed(() =>
  props.towTruck.serviceAreas
    .slice(0, 3)
    .map((area) => areaName(area))
    .join(', '),
)

// works24Hours is the authoritative signal (see utils/schemaOrg.ts's
// toSchemaOpeningHours for the same pattern): the backend's workingHours
// string is Armenian-only for the 24/7 case, so it must not be rendered raw
// on ru/en pages. Non-24/7 hours are the driver's own free text and stay
// untranslated, like their name.
const hoursLabel = computed(() =>
  props.towTruck.works24Hours ? t('common.hours24') : props.towTruck.workingHours,
)
</script>

<template>
  <article class="truck-card">
    <div class="truck-card__media">
      <!-- The platform vouching for this driver, on the photo rather than in
           the text: scanning a grid of cards is looking, not reading, and a
           mark next to the name was only found once the name had been read.
           No wording — the tick is the whole message — but `title` and
           `aria-label` keep it for a hover and a screen reader, on the wrapper
           because AppIcon renders its svg `aria-hidden`. -->
      <span
        v-if="towTruck.isPartner"
        class="truck-card__partner"
        role="img"
        :aria-label="t('common.partnerBadge')"
        :title="t('common.partnerBadge')"
      >
        <AppIcon name="check" :size="13" />
      </span>

      <NuxtLinkLocale :to="getTowTruckRoute(towTruck.slug)" tabindex="-1">
        <NuxtImg
          v-if="towTruck.images[0]"
          :src="towTruck.images[0]"
          :alt="
            t('card.imageAlt', {
              name: displayName,
              vehicle: `${towTruck.vehicle.brand} ${towTruck.vehicle.model}`,
            })
          "
          class="truck-card__image"
          width="400"
          height="225"
          :loading="priority ? 'eager' : 'lazy'"
          :fetchpriority="priority ? 'high' : undefined"
          format="webp"
        />
        <!-- Registration requires a photo and the dashboard can't remove the
             last one, so this should be unreachable — but an <img> with an
             undefined src renders as a broken-image icon, which is a much
             worse failure than a neutral placeholder if it ever happens. -->
        <span v-else class="truck-card__image truck-card__image--empty" aria-hidden="true">
          <AppIcon name="truck" :size="40" />
        </span>
      </NuxtLinkLocale>
    </div>

    <div class="truck-card__body">
      <div class="truck-card__title">
        <h3 class="truck-card__name">
          <NuxtLinkLocale :to="getTowTruckRoute(towTruck.slug)">{{ displayName }}</NuxtLinkLocale>
        </h3>
        <AppStatusBadge :status="towTruck.appStatus" />
      </div>

      <ul class="truck-card__specs">
        <li>
          <AppIcon name="truck" :size="15" />
          {{ towTruck.vehicle.brand }} {{ towTruck.vehicle.model }} ·
          <strong class="truck-card__vehicle-type">{{
            vehicleTypeLabel(towTruck.vehicle.type)
          }}</strong>
        </li>
        <li>
          <AppIcon name="weight" :size="15" />
          {{ capacityText(towTruck.vehicle.capacityTons) }}
        </li>
        <li v-if="hoursLabel">
          <AppIcon name="clock" :size="15" />
          {{ hoursLabel }}
        </li>
        <!-- Deliberately louder than its neighbours: on a city page the list is
             ordered so the drivers BASED here come first (see sortTowTrucks),
             and that ordering is invisible unless the base is easy to read. -->
        <li class="truck-card__base">
          <AppIcon name="map" :size="17" />
          {{ t('card.base', { place: locationName(towTruck.location) }) }}
        </li>
        <li v-if="mainAreas">
          <AppIcon name="map-pin" :size="15" />
          {{ t('card.serves', { areas: mainAreas }) }}
        </li>
      </ul>

      <p v-if="towTruck.startingPrice" class="truck-card__price">
        {{ formatStartingPrice(towTruck.startingPrice, locale) }}
      </p>

      <div class="truck-card__actions">
        <a
          :href="phoneHref"
          class="truck-card__call"
          :aria-label="t('card.callAria', { name: displayName })"
          @click="onPhoneClick"
        >
          <AppIcon name="phone" :size="18" />
          {{ t('card.call') }}
        </a>
        <AppButton
          :to="getTowTruckRoute(towTruck.slug)"
          variant="outline"
          size="sm"
          class="truck-card__view"
        >
          {{ t('card.viewDetails') }}
        </AppButton>
      </div>
    </div>
  </article>
</template>

<style scoped lang="scss">
.truck-card {
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  transition: box-shadow var(--transition);

  &:hover {
    box-shadow: var(--shadow-md);
  }

  &__media {
    position: relative;
  }

  &__image {
    width: 100%;
    aspect-ratio: 16 / 9;
    object-fit: cover;

    &--empty {
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-bg);
      color: var(--color-text-muted);
    }
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    flex: 1;
  }

  &__title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  &__name {
    margin: 0;
    font-size: 1.08rem;

    a {
      color: var(--color-text);

      &:hover {
        color: var(--color-primary-light);
      }
    }
  }

  /**
   * Sits over the top-right of the photo. Solid green with a white tick, not a
   * tinted overlay: it has to hold up over a bright sky and over a dark truck
   * alike, and only a filled shape does that at this size. The ring adds the
   * separation a shadow alone does not give against a busy photo.
   */
  &__partner {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
    z-index: 2;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--color-success);
    color: #fff;
    // A thinner ring at this size: 2px around a 22px circle reads as a second
    // shape rather than as separation from the photo.
    box-shadow:
      0 0 0 1.5px rgba(255, 255, 255, 0.92),
      0 1px 4px rgba(16, 30, 46, 0.22);
    // The whole photo is one link; the mark must not swallow a tap meant for it.
    pointer-events: none;
  }

  &__specs {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);

    li {
      display: flex;
      align-items: flex-start;
      gap: var(--space-2);
      font-size: 0.88rem;
      line-height: 1.5;
      color: var(--color-text-secondary);

      svg {
        flex-shrink: 0;
        margin-top: 3px;
        color: var(--color-text-muted);
      }
    }
  }

  /** The vehicle type (e.g. "Հարթակով էվակուատոր") — bold so it reads as the
   * headline fact of the first spec line, not just another word in it. */
  &__vehicle-type {
    font-weight: 700;
    color: var(--color-text);
  }

  /**
   * The driver's own base — the fact the city listings are now ordered by, so
   * it reads a step louder than the rest of the meta list.
   *
   * 0.88rem + 2px = 0.88rem + 0.125rem at the 16px root this project uses. Kept
   * as a `calc` on the inherited size rather than a hard-coded 1.005rem so it
   * still tracks if the list's own size is ever changed, and so the "+2px" the
   * change was asked for stays legible in the source.
   *
   * Written as a descendant pair rather than a bare `&__base` because the rule
   * it has to beat is `&__specs li` — one class plus one element — which a
   * single class selector loses to. This is `.truck-card__specs
   * .truck-card__base`, two classes, so it wins on specificity rather than on
   * source order, and stays winning if the block is ever moved.
   *
   * (This selector previously read `&__meta &__base` — `&__meta` does not
   * exist anywhere in this component, so the rule never matched and the base
   * line rendered as plain text despite the intent above. Fixed to
   * `&__specs`, the list's real class.)
   */
  &__specs &__base {
    font-size: calc(0.88rem + 2px);
    font-weight: 700;
    color: var(--color-text);

    svg {
      color: var(--color-primary);
    }
  }

  &__price {
    margin: 0;
    font-weight: 700;
    color: var(--color-text);
  }

  /* 2 rows: [Զանգահարել] / [Դիտել մանրամասները] */
  &__actions {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-2);
    margin-top: auto;
  }

  &__view {
    grid-column: 1 / -1;
  }

  &__call {
    min-width: 0;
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
      background: var(--color-success-hover);
      color: #fff;
    }
  }
}
</style>
