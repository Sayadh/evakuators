<script setup lang="ts">
/** Static copy lives in i18n/locales — see nuxt.config's i18n block */
const { t } = useI18n()
/**
 * The «Գտնել մոտակա էվակուատորները» call to action.
 *
 * One component, placed on the homepage, the region and city listings, the
 * Yerevan district pages and every driver profile — so the wording, the icon
 * and the destination are the same everywhere by construction.
 *
 * Renders nothing but links — no geolocation, no permission prompt. Asking for
 * a position on a page the visitor did not come to for that would be a prompt
 * out of nowhere; the ask belongs on /evakuator, after they have chosen it.
 *
 * Rendered unconditionally, including while NEAREST_SEARCH_ENABLED is false:
 * this block is how a visitor finds out the feature is coming, and the page it
 * links to says so plainly. See constants/features.ts.
 */
interface Props {
  /**
   * - `banner` (default) — a compact card inside a listing page (2026-12-15):
   *   a heading, «nearest» and, while a route is live, shared routes beside it
   *   (`withRoutes`), then «կամ» and our number under them. The number is the
   *   gold one — see DispatchCallCta — and these two are outlined.
   *   One card, everything a stuck visitor can do from here.
   * - `inline` — the button alone, full width, for a spot that already has a
   *   heading and its own surface (the driver profile's sidebar).
   * - `button` — the button alone at its natural width, for a row of buttons
   *   someone else lays out (the homepage hero).
   */
  variant?: 'banner' | 'inline' | 'button'
  /** Shared routes («Պապուտի») as a second button — only while a route is live */
  withRoutes?: boolean
}

const props = withDefaults(defineProps<Props>(), { variant: 'banner', withRoutes: false })

// Asked only where the button can appear, so a CTA without it costs no request.
const hasFreeRoutes = props.withRoutes ? useHasActiveFreeRoutes() : ref(false)
</script>

<template>
  <section v-if="variant === 'banner'" class="nearest-cta">
    <div class="nearest-cta__text">
      <p class="nearest-cta__title">{{ t('dispatch.bannerTitle') }}</p>
      <p class="nearest-cta__hint">{{ t('nearest.bannerHint') }}</p>
    </div>
    <div class="nearest-cta__actions">
      <div class="nearest-cta__buttons">
        <AppButton to="/evakuator" variant="outline" class="nearest-cta__main">
          <AppIcon name="map-pin" :size="18" />
          {{ t('nearest.cta') }}
        </AppButton>
        <AppButton v-if="hasFreeRoutes" to="/free-routes" variant="outline" class="nearest-cta__routes">
          <AppIcon name="truck" :size="18" />
          {{ t('freeRoutes.h1') }}
        </AppButton>
      </div>
      <!-- «կամ» between the two ways out, then our number as a button (2026-12-15) -->
      <span class="nearest-cta__or" aria-hidden="true">{{ t('dispatch.or') }}</span>
      <DispatchCallCta variant="outline" class="nearest-cta__call" />
    </div>
  </section>

  <AppButton v-else to="/evakuator" variant="outline" :block="variant === 'inline'" class="nearest-button">
    <AppIcon name="map-pin" :size="18" />
    {{ t('nearest.cta') }}
  </AppButton>
</template>

<style scoped lang="scss">
/* «Գտնել մոտակա էվակուատորները» is the longest label on the site: kept on ONE
   line (2026-12-15) by letting the type scale with a phone's width rather than
   the label wrap — ~13.5px at 320px, the normal size from ~400px up. */
.nearest-button,
.nearest-cta :deep(.app-button) {
  white-space: nowrap;
  line-height: 1.2;
  text-align: center;
  min-height: 44px;

  svg {
    flex-shrink: 0;
  }

  @media (max-width: 599px) {
    gap: 8px;
    padding-inline: 12px;
    font-size: clamp(13.5px, 4.1vw, 15.5px);
  }
}

/* A light card, not a dark slab: it sits inside a listing and should read as
   a helpful aside to the drivers around it, not as an advert on top of them. */
.nearest-cta {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);

  @media (min-width: 900px) {
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-4) var(--space-5);
  }

  &__title {
    margin: 0 0 2px;
    font-weight: 700;
    font-size: 1.02rem;
    color: var(--color-text);
  }

  &__hint {
    margin: 0;
    font-size: 0.88rem;
    color: var(--color-text-secondary);
  }

  &__actions {
    display: grid;
    gap: var(--space-2);
    justify-items: stretch;

    @media (min-width: 600px) {
      max-width: 440px;
    }

    @media (min-width: 900px) {
      min-width: 360px;
    }
  }

  // «կամ» with a hairline either side
  &__or {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    color: var(--color-text-secondary);
    font-size: 0.85rem;

    &::before,
    &::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--color-border);
    }
  }

  &__call {
    width: 100%;
  }

  &__buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    width: 100%;

    @media (max-width: 599px) {
      flex-direction: column;

      :deep(.app-button) {
        width: 100%;
      }
    }

    :deep(.app-button) {
      flex: 1 1 auto;
    }
  }
}
</style>
