<script setup lang="ts">
import { useCookieConsentStore } from '~/stores/cookieConsent'
import { isAdminRoute } from '~/utils/isAdminRoute'

/**
 * The one gate GA4/Ads and the Meta Pixel both wait on — see
 * `stores/cookieConsent.ts`. Mounted once in `layouts/default.vue`, so
 * `/admin` is excluded here rather than by not mounting it there: the admin
 * panel shares that same layout, and this is the one place that already
 * knows the boundary (`isAdminRoute`), the same predicate
 * `plugins/gtag-gate.client.ts` and `plugins/meta-pixel.client.ts` gate on.
 *
 * Equally-weighted «Ընդունել»/«Մերժել» on purpose — not a primary button next
 * to a muted text link. Either answer is one tap, and neither reads as the
 * "wrong" choice. The backdrop is purely visual (`pointer-events: none`) —
 * it dims the page to draw the eye to the banner, it does not turn this into
 * a click-blocking modal; a visitor can still use the page before answering.
 *
 * `<ClientOnly>` is load-bearing, not decoration: `store.status` comes from
 * localStorage (`stores/cookieConsent.ts`), which SSR has no access to and
 * always renders as the `'pending'` default. `plugins/initStores.client.ts`
 * resolves the real status before this component ever mounts on the client,
 * so a returning visitor who already answered gets `visible === false` on
 * the very first client render while the server still rendered it `true` —
 * a genuine SSR/client content mismatch, not a cosmetic one. Since this
 * banner has nothing worth server-rendering anyway (no SEO/no-JS value in a
 * consent prompt), skipping SSR for it entirely is the fix, not a
 * workaround: server sends nothing for it, client mounts it once already
 * knows the real status, so the two never have anything to disagree about.
 */
const store = useCookieConsentStore()
const route = useRoute()
const { t, locale } = useI18n()

const visible = computed(() => store.status === 'pending' && !isAdminRoute(route.path))
/** Armenian's «։» is its own sentence-final mark; RU/EN use a plain period. */
const sentenceEnd = computed(() => (locale.value === 'hy' ? '։' : '.'))
</script>

<template>
  <ClientOnly>
    <div v-if="visible" class="cookie-consent-backdrop" aria-hidden="true" />
    <div v-if="visible" class="cookie-consent" role="dialog" :aria-label="t('cookieConsent.dialogLabel')">
      <!-- Two lengths (2026-12-16, PageSpeed): on a phone this banner appears
           after hydration, and the long sentence was a bigger block than the
           hero's heading — so it became the page's Largest Contentful Paint at
           ~5.8 s. The short line keeps the same meaning and link, and leaves
           the server-rendered heading as the LCP. `display: none` on the other
           one: a hidden element is never an LCP candidate. -->
      <p class="cookie-consent__text cookie-consent__text--long">
        {{ t('cookieConsent.text') }}
        <NuxtLinkLocale to="/privacy" class="cookie-consent__link">
          {{ t('cookieConsent.linkText') }}
        </NuxtLinkLocale>{{ sentenceEnd }}
      </p>
      <p class="cookie-consent__text cookie-consent__text--short">
        {{ t('cookieConsent.textShort') }}
        <NuxtLinkLocale to="/privacy" class="cookie-consent__link">{{ t('cookieConsent.linkTextShort') }}</NuxtLinkLocale>
      </p>
      <div class="cookie-consent__actions">
        <AppButton variant="ghost" size="md" @click="store.reject()">{{ t('cookieConsent.reject') }}</AppButton>
        <AppButton variant="primary" size="md" @click="store.accept()">{{ t('cookieConsent.accept') }}</AppButton>
      </div>
    </div>
  </ClientOnly>
</template>

<style scoped lang="scss">
.cookie-consent-backdrop {
  position: fixed;
  inset: 0;
  z-index: 59;
  background: rgba(13, 33, 54, 0.4);
  pointer-events: none;
}

.cookie-consent {
  position: fixed;
  left: var(--space-4);
  right: var(--space-4);
  bottom: var(--space-4);
  z-index: 60;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  max-width: var(--container-width);
  margin-inline: auto;
  padding: var(--space-4) var(--space-5);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);

  &__text {
    flex: 1 1 260px;
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  &__link {
    color: var(--color-primary);
    font-weight: 600;
  }

  &__actions {
    display: flex;
    flex-shrink: 0;
    gap: var(--space-3);
  }

  @media (max-width: 640px) {
    left: var(--space-3);
    right: var(--space-3);
    bottom: var(--space-3);
    padding: var(--space-4);
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: var(--space-3);

    // In a column the desktop `flex: 1 1 260px` becomes a 260px HEIGHT: a mostly
    // empty box that also became the page's Largest Contentful Paint
    &__text {
      flex: none;
      font-size: 0.85rem;
    }

    &__actions {
      :deep(.app-button) {
        flex: 1;
      }
    }

    &__text--long {
      display: none;
    }
  }

  &__text--short {
    display: none;

    @media (max-width: 640px) {
      display: block;
    }
  }
}
</style>
