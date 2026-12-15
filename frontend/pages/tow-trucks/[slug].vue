<script setup lang="ts">
import { useRecentlyViewedStore } from '~/stores/recentlyViewed'
import { SITE_NAME } from '~/constants/site'
import { trackTowTruckView } from '~/utils/analytics'
import { useDriverContacts } from '~/composables/useDriverContacts'
import { isPlatformPhone } from '~/utils/driverContacts'
import { getPhoneHref } from '~/utils/formatPhone'
import { getTowTruckRoute } from '~/utils/routeHelpers'
import { buildTowTruckBusinessSchema } from '~/utils/schemaOrg'
import { buildLocationSeo } from '~/utils/seoContent'
import { localizedWherePhrase, type PlaceKind } from '~/i18n/placeNames'
import { displayBaseName } from '~/utils/primaryArea'

definePageMeta({ middleware: 'inactive-tow-truck' })

const route = useRoute()
const slug = route.params.slug as string

const { data: towTruck } = await useTowTruck(slug)
const { t, locale } = useI18n()

if (!towTruck.value) {
  throw createError({ statusCode: 404, statusMessage: t('towTruckPage.notFound'), fatal: true })
}

const truck = towTruck.value

const contacts = useDriverContacts(truck)

const { data: region } = await useRegion(truck.location.regionSlug ?? '')
const { data: reviews, pending: reviewsPending } = await useTowTruckReviews(truck.id)

const { forTowTruck } = useBreadcrumbs()
const breadcrumbs = forTowTruck(truck, region.value?.name)

const displayName = truck.companyName ?? truck.driverName
const { capacityText, serviceLabel } = useCatalogLabels()

const locationSlug = truck.location.districtSlug ?? truck.location.citySlug
const locationKind: PlaceKind = truck.location.districtSlug ? 'district' : 'city'
const baseName = displayBaseName(truck.location)
const wherePhrase = locationSlug
  ? localizedWherePhrase(locationKind, locationSlug, baseName, locale.value)
  : baseName

// Only append a real, driver-confirmed hours sentence — never a placeholder.
// Working hours are driver-entered free text and stay untranslated, like the
// driver's own name — see the review author/text handling in ReviewForm.
// works24Hours is the authoritative signal though (see utils/schemaOrg.ts's
// toSchemaOpeningHours for the same pattern): the backend's workingHours
// string is Armenian-only for the 24/7 case, so it must not leak raw into
// ru/en meta descriptions.
const hoursSuffix = locale.value === 'hy' ? '։' : '.'
const hoursLabel = truck.works24Hours ? t('common.hours24') : truck.workingHours
const hoursSentence = hoursLabel ? ` ${hoursLabel}${hoursSuffix}` : ''

useSeoMetaData({
  title: t('towTruckPage.metaTitle', { name: displayName, place: wherePhrase, site: SITE_NAME }),
  description: t('towTruckPage.metaDescription', {
    name: displayName,
    vehicle: `${truck.vehicle.brand} ${truck.vehicle.model}`,
    capacity: capacityText(truck.vehicle.capacityTons),
    hours: hoursSentence,
    phone: truck.phone,
  }),
  keywords: locationSlug
    ? buildLocationSeo(baseName, locationSlug, locale.value, locationKind).keywords
    : undefined,
  path: getTowTruckRoute(truck.slug),
  image: truck.images[0],
})

// An unpaid card carries the operator's number — the business one or the call
// line set in /admin; neither may become this driver's business phone or note
const { platformPhones } = useCallPhone()

useJsonLd([buildTowTruckBusinessSchema(truck, reviews.value, locale.value, serviceLabel, platformPhones.value)])

const { trackPageView } = useAnalyticsTracking()

onMounted(() => {
  useRecentlyViewedStore().add(truck.slug)
  // External product analytics (GA/Matomo abstraction)…
  trackTowTruckView(truck.slug)
  // …and this driver's own dashboard counter. onMounted, not setup: a PAGE_VIEW
  // is a real browser opening the page, so it must not fire during SSR or on a
  // prerender/crawl. Deduplicated server-side to once per visitor per Armenia
  // calendar day, so a reload or an in-page navigation back here won't inflate
  // the number (see docs/analytics.md).
  trackPageView(truck.id)
})
</script>

<template>
  <div v-if="towTruck" class="container profile">
    <AppBreadcrumbs :items="breadcrumbs" />

    <div class="profile__layout">
      <div class="profile__main">
        <TowTruckGallery
          :images="towTruck.images"
          :alt="t('towTruckPage.galleryAlt', { name: displayName, brand: towTruck.vehicle.brand, model: towTruck.vehicle.model })"
        />

        <section class="profile__card profile__head">
          <div class="profile__head-top">
            <h1 class="profile__name">{{ displayName }}</h1>
            <AppBadge v-if="towTruck.works24Hours" variant="accent">24/7</AppBadge>
          <AppStatusBadge :status="towTruck.appStatus" />
          </div>
          <p v-if="towTruck.companyName" class="profile__driver">
            {{ t('towTruckPage.driverLabel', { name: towTruck.driverName }) }}
          </p>
          <p v-if="hoursLabel" class="profile__hours">
            <AppIcon name="clock" :size="18" />
            <span>{{ hoursLabel }}</span>
          </p>
          <p class="profile__description">{{ towTruck.description }}</p>
        </section>

        <TowTruckInfo :vehicle="towTruck.vehicle" class="profile__card" />
        <TowTruckServices :services="towTruck.services" class="profile__card" />
        <TowTruckServiceAreas
          :areas="towTruck.serviceAreas"
          :serves-all-armenia="towTruck.servesAllArmenia"
          class="profile__card"
        />
        <TowTruckPricing :pricing="towTruck.pricing" class="profile__card" />
        <TowTruckReviews :reviews="reviews" :pending="reviewsPending" class="profile__card" />
        <ReviewForm :tow-truck-id="towTruck.id" class="profile__card" />
      </div>

      <aside class="profile__aside">
        <div class="profile__contact-card">
          <p class="profile__contact-label">{{ t('towTruckPage.contactLabel') }}</p>
          <p class="profile__phone">{{ contacts.phone }}</p>
          <a
            v-if="contacts.secondaryPhone"
            :href="getPhoneHref(contacts.secondaryPhone)"
            class="profile__secondary-phone"
          >
            <AppIcon name="phone" :size="14" />
            {{ t('towTruckPage.secondaryPhoneLabel', { phone: contacts.secondaryPhone }) }}
          </a>
          <TowTruckContactActions :tow-truck="towTruck" />
          <p v-if="!isPlatformPhone(contacts.phone, platformPhones)" class="profile__contact-note">
            {{ t('towTruckPage.contactNote') }}
          </p>
        </div>

        <!-- Compact variant, under the contact card rather than above it: this
             driver's number is why the visitor opened this page, and the offer
             to look for a closer one belongs after it, not in front of it. -->
        <NearestTowTrucksCta variant="inline" class="profile__nearest" />
      </aside>
    </div>

    <SimilarTowTrucks :tow-truck="towTruck" class="profile__similar" />

    <div class="profile__sticky-bar">
      <TowTruckContactActions :tow-truck="towTruck" compact />
    </div>
  </div>
</template>

<style scoped lang="scss">
.profile {
  padding-bottom: calc(var(--space-8) + var(--space-6));

  @media (min-width: 1024px) {
    padding-bottom: var(--space-6);
  }

  &__layout {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-5);

    @media (min-width: 1024px) {
      grid-template-columns: 1fr 340px;
      align-items: start;
    }
  }

  &__main {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }

  &__card {
    background: var(--color-surface);
    border-radius: var(--radius-lg);
    padding: var(--space-5);
    box-shadow: var(--shadow-sm);
  }

  &__head-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  &__name {
    margin: 0;
  }

  &__driver {
    margin: var(--space-2) 0 0;
    color: var(--color-text-secondary);
  }

  &__hours {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-3) 0;
    color: var(--color-text-secondary);

    svg {
      color: var(--color-text-muted);
    }
  }

  &__description {
    margin: 0;
    color: var(--color-text-secondary);
  }

  &__aside {
    @media (min-width: 1024px) {
      position: sticky;
      top: calc(var(--header-height) + var(--space-4));
    }
  }

  &__contact-card {
    background: var(--color-surface);
    border-radius: var(--radius-lg);
    padding: var(--space-5);
    box-shadow: var(--shadow-md);
  }

  &__nearest {
    margin-top: var(--space-4);
  }

  &__contact-label {
    margin: 0 0 var(--space-1);
    font-size: 0.88rem;
    color: var(--color-text-muted);
  }

  &__phone {
    margin: 0 0 var(--space-2);
    font-size: 1.5rem;
    font-weight: 800;
    color: var(--color-text);
  }

  &__secondary-phone {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin-bottom: var(--space-4);
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--color-text-secondary);

    svg {
      color: var(--color-text-muted);
    }

    &:hover {
      color: var(--color-primary);
    }
  }

  &__contact-note {
    margin: var(--space-3) 0 0;
    font-size: 0.85rem;
    color: var(--color-text-muted);
  }

  &__similar {
    margin-top: var(--space-6);
  }

  /* Mobile sticky call bar */
  &__sticky-bar {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 60;
    padding: var(--space-3) var(--space-4);
    padding-bottom: calc(var(--space-3) + env(safe-area-inset-bottom));
    background: var(--color-surface);
    box-shadow: 0 -4px 16px rgba(16, 30, 46, 0.12);

    @media (min-width: 1024px) {
      display: none;
    }
  }
}
</style>
