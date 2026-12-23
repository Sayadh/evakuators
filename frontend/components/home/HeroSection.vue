<script setup lang="ts">
/** Static copy lives in i18n/locales — see nuxt.config's i18n block */
const { t } = useI18n()
const hasFreeRoutes = useHasActiveFreeRoutes()

const POINTS = [
  { key: 'heroPointDirect', icon: 'phone' },
  { key: 'heroPointHours', icon: 'clock' },
  { key: 'heroPointFree', icon: 'check' },
] as const
</script>

<template>
  <section class="hero">
    <div class="container hero__inner">
      <div class="hero__content">
        <!-- The brand is IN the H1, not only in the header logo, because this
             is the site's single most authoritative line of text about itself —
             what a crawler, a knowledge panel or an AI assistant reads to
             answer "what is this". A generic H1 («Գտեք մոտակա էվակուատորը»)
             described the service perfectly and named nobody, which is exactly
             the gap a similarly-named competitor gets merged into.

             The service keyword stays in the same sentence on purpose: brand
             first for identity, «էվակուատոր» second for what people search. -->
        <h1 class="hero__title">
          <span class="hero__brand">Evakuators.am</span
          >{{ t('home.heroTitle') }}
        </h1>
        <p class="hero__subtitle">
          {{ t('home.heroSubtitle') }}
        </p>
      </div>

      <!-- One row: «nearest», shared routes (only while a route is live — the
           first buttons on the page must not lead to an empty list) and our
           number. The number is the gold one and the tallest: this is where
           paid traffic lands, and someone stranded dials rather than browses.
           The other two are outlined in white, so only one thing on the
           gradient is filled. See DispatchCallCta. -->
      <div class="hero__actions">
        <NearestTowTrucksCta variant="button" class="hero__nearest" />
        <NuxtLinkLocale v-if="hasFreeRoutes" to="/free-routes" class="hero__routes">
          <AppIcon name="truck" :size="18" />
          {{ t('freeRoutes.h1') }}
        </NuxtLinkLocale>
        <DispatchCallCta variant="hero" class="hero__dispatch" />
      </div>

      <!-- Text search only. The marz/city selects that used to sit under it
           duplicated the region cards one scroll below. -->
      <LocationSearch :cascade="false" class="hero__search" />

      <!-- One row on every screen (2026-12-15): a phone gets the short words,
           a wider screen the full sentence. Both are in the markup, so the
           full text is still what a crawler and a screen reader get. -->
      <ul class="hero__points">
        <li v-for="point in POINTS" :key="point.key">
          <AppIcon :name="point.icon" :size="15" />
          <span class="hero__point-long">{{ t(`home.${point.key}`) }}</span>
          <span class="hero__point-short" aria-hidden="true">{{ t(`home.${point.key}Short`) }}</span>
        </li>
      </ul>

      <!-- The hero ends at the bottom of a phone screen, so nothing says the
           region cards are right below it. A plain in-page link: works with no
           JavaScript, and the page's global `scroll-behavior: smooth` animates
           it. It lands on the section's heading, which carries a
           `scroll-margin-top` that leaves the whole hero above the fold. -->
      <a href="#areas-title" class="hero__more">
        {{ t('home.chooseArea') }}
        <AppIcon name="chevron-down" :size="30" class="hero__more-icon" />
      </a>
    </div>
  </section>
</template>

<style scoped lang="scss">
.hero {
  background: linear-gradient(160deg, var(--color-primary-dark) 0%, var(--color-primary) 60%, var(--color-primary-light) 100%);
  padding: var(--space-5) 0 var(--space-2);
  color: #fff;

  // A phone: less room above the title, so it sits higher on the first screen
  @media (max-width: 639px) {
    padding-top: var(--space-3);
  }

  @media (min-width: 768px) {
    padding: var(--space-7) 0 var(--space-3);
  }

  &__content {
    max-width: 860px;
    margin: 0 auto var(--space-5);
    text-align: center;

    @media (max-width: 639px) {
      margin-bottom: var(--space-4);
    }
  }

  &__title {
    color: #fff;
    margin-bottom: var(--space-3);

    // Overrides the global h1's `clamp(1.7rem, 4vw, 2.4rem)` — on a narrow
    // phone the `vw` term is smaller than the 1.7rem floor, so it was already
    // clamping to ~27px, still taller than this hero wants above the fold.
    // 20px since 2026-11-12: a third hero button (shared routes) came in,
    // and the title gave up the room so the search still fits the first screen.
    @media (max-width: 767px) {
      font-size: 22px;
      line-height: 1.28;
      margin-bottom: var(--space-2);
    }
  }

  /* The brand reads as the subject of the sentence rather than as the first
     two words of it. No colour change — on this gradient the accent gold is
     the CTA's job, and a second gold thing competes with it. */
  &__brand {
    white-space: nowrap;
  }

  &__subtitle {
    font-size: 1.05rem;
    color: rgba(255, 255, 255, 0.85);
    margin: 0;

    @media (max-width: 767px) {
      font-size: 14px;
    }

    // On a phone the H1 already says what this line says, and the three lines
    // it wraps to are what pushed the region cards below the first screen.
    // Hidden by CSS only — it stays in the markup for crawlers and wide screens.
    @media (max-width: 639px) {
      display: none;
    }
  }

  // One row of three equal-height, medium buttons (2026-12-15). Stacked on a
  // phone, where three labels side by side would not fit.
  &__actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    max-width: 420px;
    margin: 0 auto var(--space-5);

    @media (min-width: 720px) {
      flex-direction: row;
      flex-wrap: wrap;
      justify-content: center;
      align-items: center;
      gap: var(--space-3);
      max-width: 960px;
    }

    // Same height, same radius, same type size for all three
    :deep(.app-button),
    :deep(.dispatch-cta__call) {
      min-height: 46px;
      padding: 10px var(--space-5);
      border-radius: var(--radius-md);
      font-size: 0.98rem;
      font-weight: 700;
      width: 100%;

      @media (min-width: 720px) {
        width: auto;
      }
    }
  }

  // The dispatch block carries vertical margins for its old solo position
  /* Taller and a size up from the other two: the only filled button here */
  &__actions &__dispatch {
    margin-block: 0;

    :deep(.dispatch-cta__call) {
      min-height: 56px;
      font-size: 1.12rem;
    }

    @media (max-width: 719px) {
      :deep(.dispatch-cta__call) {
        font-size: clamp(16px, 4.8vw, 18px);
      }
    }
  }

  /* AppButton's own outline is navy on navy here, so the hero gives it the
     white one. The gold belongs to the number above. */
  &__nearest :deep(.app-button),
  &__nearest.app-button {
    border: 1.5px solid rgba(255, 255, 255, 0.65);
    background: transparent;
    color: #fff;

    &:hover:not(:disabled) {
      border-color: #fff;
      background: rgba(255, 255, 255, 0.12);
      color: #fff;
    }
  }

  // One line on every phone (2026-12-15): the three buttons keep one height
  // and one look. The type scales with the screen instead of the label
  // wrapping — ~13.5px at 320px, 15.5px from ~400px up.
  &__actions :deep(.app-button),
  &__actions :deep(.dispatch-cta__call),
  &__routes {
    white-space: nowrap;
    line-height: 1.2;

    @media (max-width: 719px) {
      gap: 8px;
      padding-inline: 12px;
      font-size: clamp(13.5px, 4.1vw, 15.5px);
      letter-spacing: -0.01em;
    }
  }

  &__routes {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: 46px;
    width: 100%;
    padding: 10px var(--space-5);
    border: 1.5px solid rgba(255, 255, 255, 0.65);
    border-radius: var(--radius-md);
    background: transparent;
    color: #fff;
    font-weight: 700;
    font-size: 0.98rem;
    line-height: 1.2;
    text-align: center;
    text-decoration: none;
    transition: transform var(--transition), box-shadow var(--transition);
    -webkit-tap-highlight-color: transparent;

    svg {
      color: #fff;
      flex-shrink: 0;
    }

    &:hover,
    &:focus-visible {
      border-color: #fff;
      background: rgba(255, 255, 255, 0.12);
      color: #fff;
      text-decoration: none;
      transform: translateY(-1px);
    }

    @media (min-width: 720px) {
      width: auto;
      white-space: nowrap;
    }
  }

  &__search {
    max-width: 640px;
    margin: 0 auto;
  }

  // Text with the chevron under it, no frame: a hint, not a third button.
  // Tight margins so the dark hero ends right after it.
  &__more {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: fit-content;
    margin: var(--space-5) auto 0;
    padding: var(--space-1) var(--space-3) 0;
    color: #fff;
    font-weight: 600;
    font-size: 0.95rem;
    line-height: 1.3;
    text-decoration: none;
    border-radius: var(--radius-md);
    // No background on hover, tap or focus: it stayed lit after a tap and
    // read as a box around the hint. Keyboard users still get an outline.
    -webkit-tap-highlight-color: transparent;

    &:hover,
    &:focus {
      color: #fff;
      text-decoration: none;
      outline: none;
    }

    &:focus-visible {
      outline: 2px solid rgba(255, 255, 255, 0.6);
      outline-offset: 2px;
    }
  }

  &__more-icon {
    color: var(--color-accent);
    animation: hero-more-bounce 1.8s ease-in-out infinite;

    @media (prefers-reduced-motion: reduce) {
      animation: none;
    }
  }

  &__points {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
    margin-top: var(--space-4);

    @media (max-width: 639px) {
      flex-wrap: nowrap;
      gap: 6px;
      margin-top: var(--space-3);
    }

    // Three quiet chips rather than a loose row of text
    li {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.12);
      font-size: 0.85rem;
      color: rgba(255, 255, 255, 0.9);

      @media (max-width: 639px) {
        font-size: 0.78rem;
        padding: 4px 10px;
        gap: 5px;
        white-space: nowrap;
      }

      svg {
        color: var(--color-accent);
      }
    }
  }
}

// The full sentence on a wide screen, the short word on a phone (2026-12-15)
.hero__point-short {
  display: none;
}

@media (max-width: 639px) {
  .hero__point-long {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .hero__point-short {
    display: inline;
  }
}

@keyframes hero-more-bounce {
  0%,
  100% {
    transform: translateY(0);
  }

  50% {
    transform: translateY(3px);
  }
}
</style>
