<script setup lang="ts">
import { vehicleTypeShortLabel } from '~/constants/vehicles'
import type { AdminDriver } from '~/types/adminDriver'
import { formatDateNumeric } from '~/utils/formatters'
import { getPhoneHref, getTelegramUrl, getWhatsAppUrl } from '~/utils/formatPhone'

const props = defineProps<{ driver: AdminDriver }>()

const vehicleLine = computed(() => {
  const { brand, model, type, capacityTons } = props.driver.vehicle
  return [[brand, model].filter(Boolean).join(' '), vehicleTypeShortLabel(type), `${capacityTons} տ`].join(' · ')
})

const manageHref = computed(() => `/admin?search=${encodeURIComponent(props.driver.phone)}`)
</script>

<template>
  <article class="driver-card">
    <header class="driver-card__head">
      <div class="driver-card__who">
        <h3 class="driver-card__name">{{ driver.companyName ?? driver.driverName }}</h3>
        <p v-if="driver.companyName" class="driver-card__muted">{{ driver.driverName }}</p>
        <p class="driver-card__muted">{{ vehicleLine }}</p>
      </div>
      <AppBadge :variant="driver.paidUntil ? 'success' : 'neutral'" class="driver-card__contact">
        <template v-if="driver.paidUntil">Համարը երևում է · մինչև {{ formatDateNumeric(driver.paidUntil) }}</template>
        <template v-else>Համարը թաքցված է</template>
      </AppBadge>
    </header>

    <p class="driver-card__place">
      <AppIcon name="map-pin" :size="14" />
      {{ driver.locationName }}
      <span v-if="driver.serviceAreaCount > 1" class="driver-card__muted">
        · սպասարկում է {{ driver.serviceAreaCount }} տարածք
      </span>
    </p>

    <div class="driver-card__badges">
      <AppStatusBadge :status="driver.appStatus" />
      <AppBadge v-if="driver.works24Hours" variant="accent">24/7</AppBadge>
      <AppBadge v-if="driver.isPartner" variant="primary">Մեր վարորդ</AppBadge>
    </div>

    <div class="driver-card__actions">
      <AppButton :href="getPhoneHref(driver.phone)" class="driver-card__call">
        <AppIcon name="phone" :size="18" />
        {{ driver.phone }}
      </AppButton>
      <AppButton
        v-if="driver.whatsapp"
        :href="getWhatsAppUrl(driver.whatsapp)"
        variant="outline"
        aria-label="WhatsApp"
      >
        <AppIcon name="whatsapp" :size="18" />
      </AppButton>
      <AppButton
        v-if="driver.telegram"
        :href="getTelegramUrl(driver.telegram)"
        variant="outline"
        aria-label="Telegram"
      >
        <AppIcon name="telegram" :size="18" />
      </AppButton>
    </div>

    <footer class="driver-card__footer">
      <a v-if="driver.secondaryPhone" :href="getPhoneHref(driver.secondaryPhone)">
        Երկրորդ համար՝ {{ driver.secondaryPhone }}
      </a>
      <span class="driver-card__links">
        <NuxtLink :to="`/tow-trucks/${driver.slug}`" target="_blank">Պրոֆիլ</NuxtLink>
        <NuxtLink :to="manageHref">Կառավարել</NuxtLink>
      </span>
    </footer>
  </article>
</template>

<style scoped lang="scss">
.driver-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);

  &__head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: var(--space-2);
  }

  &__name {
    margin: 0;
    font-size: 1rem;
  }

  &__muted {
    margin: 0;
    font-size: 0.875rem;
    color: var(--color-text-secondary);
  }

  &__contact {
    flex-shrink: 0;
  }

  &__place {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-wrap: wrap;
    margin: 0;
    font-size: 0.875rem;
  }

  &__badges {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);

    &:empty {
      display: none;
    }
  }

  &__actions {
    display: flex;
    gap: var(--space-2);
  }

  &__call {
    flex: 1;
  }

  &__footer {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-2);
    font-size: 0.875rem;
  }

  &__links {
    display: flex;
    gap: var(--space-3);
    margin-left: auto;
  }
}
</style>
