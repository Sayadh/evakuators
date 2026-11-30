<script setup lang="ts">
import { reviewsService } from '~/services'
import { formatDateLong } from '~/utils/formatters'
import { getTowTruckRoute } from '~/utils/routeHelpers'

/**
 * The three newest approved 4–5★ reviews of active drivers, each linking to
 * the driver's profile, where every review — low ones included — is shown.
 * What qualifies is decided by the backend (ReviewsRepository.findLatestApproved).
 *
 * Renders nothing while there is nothing to show, and nothing on an API error:
 * an empty heading on the homepage is worse than no section.
 */
const LIMIT = 3

const { t, locale } = useI18n()

const { data: reviews } = useAsyncData(
  'home-latest-reviews',
  () => reviewsService.listLatest(LIMIT).catch(() => []),
  { default: () => [] },
)
</script>

<template>
  <section v-if="reviews.length > 0" class="latest-reviews" aria-labelledby="latest-reviews-title">
    <div class="container">
      <h2 id="latest-reviews-title" class="latest-reviews__title">{{ t('home.latestReviewsTitle') }}</h2>
      <ul class="latest-reviews__list">
        <li v-for="review in reviews" :key="review.id" class="latest-reviews__card">
          <span class="latest-reviews__stars" role="img" :aria-label="t('reviews.form.starAria', { n: review.rating })">
            <AppIcon
              v-for="n in 5"
              :key="n"
              :name="n <= review.rating ? 'star-filled' : 'star'"
              :size="16"
            />
          </span>
          <p class="latest-reviews__text">{{ review.text }}</p>
          <p class="latest-reviews__meta">
            <strong>{{ review.authorName }}</strong>
            <template v-if="review.cityName"> · {{ review.cityName }}</template>
            · {{ formatDateLong(review.date, locale) }}
          </p>
          <NuxtLinkLocale :to="getTowTruckRoute(review.towTruck.slug)" class="latest-reviews__driver">
            {{ t('home.latestReviewsDriver') }}: {{ review.towTruck.driverName }}
            <AppIcon name="arrow-right" :size="14" />
          </NuxtLinkLocale>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped lang="scss">
.latest-reviews {
  padding-bottom: var(--space-6);

  @media (min-width: 768px) {
    padding-bottom: var(--space-7);
  }

  &__title {
    text-align: center;
    font-size: 1.25rem;
    margin-bottom: var(--space-4);

    @media (min-width: 768px) {
      font-size: 1.5rem;
      margin-bottom: var(--space-5);
    }
  }

  // Phone: one row that scrolls sideways, each card ~85% wide so the next one
  // peeks in and says "there is more". Desktop: three equal columns.
  &__list {
    list-style: none;
    margin: 0;
    padding: 0 0 var(--space-2);
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 85%;
    gap: var(--space-3);
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;

    @media (min-width: 768px) {
      grid-auto-flow: row;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-4);
      overflow: visible;
      padding-bottom: 0;
    }
  }

  &__card {
    scroll-snap-align: start;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-4);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    min-width: 0;
  }

  &__stars {
    display: inline-flex;
    gap: 2px;
    color: var(--color-accent);
  }

  &__text {
    flex: 1;
    margin: 0;
    line-height: 1.6;
    display: -webkit-box;
    -webkit-line-clamp: 5;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  &__meta {
    margin: 0;
    font-size: 0.85rem;
    color: var(--color-text-secondary);
  }

  &__driver {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: 0.9rem;
    font-weight: 600;
  }
}
</style>
