<script setup lang="ts">
import { vehicleTypeShortLabel } from '~/constants/vehicles'
import type { AdminDriver } from '~/types/adminDriver'
import { formatDateNumeric } from '~/utils/formatters'
import { formatPrice } from '~/utils/formatPrice'
import { formatLocalPhone, getPhoneHref, getTelegramUrl, getWhatsAppUrl } from '~/utils/formatPhone'

const props = defineProps<{ driver: AdminDriver }>()
const emit = defineEmits<{ refer: [] }>()

const vehicleLine = computed(() => {
  const { brand, model, type, capacityTons } = props.driver.vehicle
  return [[brand, model].filter(Boolean).join(' '), vehicleTypeShortLabel(type), `${capacityTons} տ`].join(' · ')
})

/** dd.mm — the year is always this one or the next, and the pill has to stay short */
const paidUntilShort = computed(() =>
  props.driver.paidUntil ? formatDateNumeric(props.driver.paidUntil).slice(0, 5) : '',
)

const manageHref = computed(() => `/admin?search=${encodeURIComponent(props.driver.phone)}`)
</script>

<template>
  <article class="driver-card" :class="{ 'driver-card--visible': driver.paidUntil }">
    <header class="driver-card__head">
      <h3 class="driver-card__name" :title="driver.driverName">
        {{ driver.companyName ?? driver.driverName }}
      </h3>
      <span
        class="driver-card__state"
        :title="driver.paidUntil ? `Համարը երևում է մինչև ${formatDateNumeric(driver.paidUntil)}` : 'Համարը թաքցված է'"
      >
        <template v-if="driver.paidUntil">● մինչև {{ paidUntilShort }}</template>
        <template v-else>Թաքցված</template>
      </span>
    </header>

    <slot />
    <p class="driver-card__line">{{ vehicleLine }}</p>

    <p class="driver-card__line driver-card__place">
      <AppIcon name="map-pin" :size="13" />
      <span class="driver-card__ellipsis">{{ driver.locationName }}</span>
      <span v-if="driver.serviceAreaCount > 1" class="driver-card__more">+{{ driver.serviceAreaCount - 1 }}</span>
    </p>

    <div class="driver-card__tags">
      <AppStatusBadge :status="driver.appStatus" />
      <span v-if="driver.works24Hours" class="driver-card__tag">24/7</span>
      <span v-if="driver.vehicle.wheelSkates" class="driver-card__tag">Անիվային ռոլիկներ</span>
      <span v-if="driver.isPartner" class="driver-card__tag driver-card__tag--partner">Մեր վարորդ</span>
      <span v-if="driver.commissionDue" class="driver-card__tag driver-card__tag--debt">
        Պարտք՝ {{ formatPrice(driver.commissionDue) }}
      </span>
    </div>

    <div class="driver-card__actions">
      <a :href="getPhoneHref(driver.phone)" class="driver-card__call">
        <AppIcon name="phone" :size="16" />
        {{ formatLocalPhone(driver.phone) }}
      </a>
      <a v-if="driver.whatsapp" :href="getWhatsAppUrl(driver.whatsapp)" class="driver-card__icon" aria-label="WhatsApp">
        <AppIcon name="whatsapp" :size="16" />
      </a>
      <a v-if="driver.telegram" :href="getTelegramUrl(driver.telegram)" class="driver-card__icon" aria-label="Telegram">
        <AppIcon name="telegram" :size="16" />
      </a>
    </div>

    <footer class="driver-card__footer">
      <button type="button" class="driver-card__refer" @click="emit('refer')">Փոխանցել պատվեր</button>
      <NuxtLink
        :to="`/tow-trucks/${driver.slug}`"
        target="_blank"
        class="driver-card__link"
        title="Պրոֆիլ"
        aria-label="Պրոֆիլ"
      >
        <AppIcon name="user" :size="15" />
      </NuxtLink>
      <NuxtLink :to="manageHref" class="driver-card__link" title="Կառավարել" aria-label="Կառավարել">
        <AppIcon name="menu" :size="15" />
      </NuxtLink>
    </footer>
  </article>
</template>

<style scoped lang="scss">
.driver-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);

  &--visible {
    border-left-color: var(--color-success);
  }

  &__head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  &__name {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 0.95rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__state {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: var(--radius-full);
    background: var(--color-bg);
    color: var(--color-text-muted);
    font-size: 0.75rem;
    white-space: nowrap;
  }

  &--visible &__state {
    background: var(--color-success-bg);
    color: var(--color-success);
  }

  &__line {
    margin: 0;
    overflow: hidden;
    color: var(--color-text-secondary);
    font-size: 0.8rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__place {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  &__ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__more {
    flex-shrink: 0;
    color: var(--color-text-muted);
  }

  &__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;

    &:empty {
      display: none;
    }
  }

  &__tag {
    padding: 1px 8px;
    border-radius: var(--radius-full);
    background: var(--color-bg);
    color: var(--color-text-secondary);
    font-size: 0.75rem;

    &--partner {
      background: var(--color-primary);
      color: var(--color-surface);
    }

    &--debt {
      background: var(--color-danger-bg);
      color: var(--color-danger);
    }
  }

  &__actions {
    display: flex;
    gap: 6px;
    margin-top: auto;
    padding-top: 4px;
  }

  &__call,
  &__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 38px;
    border-radius: var(--radius-sm);
    text-decoration: none;
  }

  &__call {
    flex: 1;
    gap: 6px;
    background: var(--color-primary);
    color: var(--color-surface);
    font-weight: 600;
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;

    &:hover {
      background: var(--color-primary-light);
    }
  }

  &__refer {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-success);
    border-radius: var(--radius-sm);
    background: var(--color-success-bg);
    color: var(--color-success);
    font-weight: 600;
    font-size: 0.8rem;
    white-space: nowrap;
    cursor: pointer;

    &:hover {
      background: var(--color-success);
      color: var(--color-surface);
    }
  }

  &__icon {
    width: 38px;
    border: 1px solid var(--color-border);
    color: var(--color-primary);

    &:hover {
      border-color: var(--color-primary);
    }
  }

  &__footer {
    display: flex;
    gap: 6px;
  }

  &__link {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 32px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    color: var(--color-text-secondary);

    &:hover {
      border-color: var(--color-primary);
      color: var(--color-primary);
    }
  }
}
</style>
