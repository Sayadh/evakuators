<script setup lang="ts">
import { isApiEnabled, nearestRepository } from '~/repositories'
import { NEAREST_SEARCH_ENABLED } from '~/constants/features'
import { NEAREST_DAILY_SEARCH_LIMIT } from '~/constants/nearest'
import { SITE_NAME } from '~/constants/site'
import type { LiveNearestTowTruck, NearestSearchResult } from '~/types/nearest'
import { extractErrorMessage } from '~/utils/errors'
import { formatClockTime } from '~/utils/formatters'
import { useGeolocation } from '~/composables/useGeolocation'
import { useNearestSearch } from '~/composables/useNearestSearch'

/**
 * «Գտնել մոտակա էվակուատորները» — the one page on the site that asks for the
 * visitor's position.
 *
 * ## Nothing happens until they press the button
 *
 * No geolocation on mount, no `useAsyncData`, no SSR fetch. A permission prompt
 * that appears because a page loaded is a prompt the visitor did not ask for,
 * and the browsers that do not block it outright will remember the refusal. So
 * the page renders an explanation and a button, and the ask comes after a
 * deliberate press.
 *
 * ## The coordinates never leave this call stack
 *
 * They go from the browser into one POST body and are never written anywhere —
 * not to a store, not to the URL, not to `localStorage`, and not to the
 * database. The backend keeps them only as a five-minute cache key rounded to
 * ~110 m. See `docs/nearest-search.md`.
 *
 * That still holds now that the last answer is remembered for an hour: what is
 * written to `localStorage` is the **result list and a timestamp**, never the
 * position it was computed from. See `useNearestSearch`.
 *
 * ## What happens when the button is pressed
 *
 * In this order, and the order is the point — the cheapest outcome is checked
 * first, so a visitor inside the hour never sees a permission prompt at all:
 *
 * 1. **A fresh remembered answer exists** → show it. No prompt, no request.
 * 2. **Otherwise** → ask for the position and search.
 *
 * ## The daily allowance takes away road data, not the search
 *
 * `NEAREST_DAILY_SEARCH_LIMIT` (2/day) buys **detailed** answers — the ones
 * carrying road distances and driving times, which cost the platform a call
 * against a metered external quota. Once it is spent the page goes on
 * searching, unlimited, with `skipRouting`: the visitor still gets the
 * drivers nearest them, ranked and complete, measured «Ուղիղ գծով». Only the
 * road figures wait until tomorrow.
 *
 * That is why there is no "come back tomorrow" dead end here. Someone
 * standing next to a broken car who has already looked twice today is the
 * last person who should be handed an empty screen, and the half of the answer
 * that costs nothing to produce is the half that tells them who to call.
 */

const { t } = useI18n()

useSeoMetaData({
  title: `${t('nearest.metaTitle')} | ${SITE_NAME}`,
  description: t('nearest.intro'),
  path: '/evakuator',
})

const { locating, error: geolocationError, permission, locate } = useGeolocation()
const {
  restore,
  restored,
  remember,
  cachedResult,
  cachedAt,
  isCacheFresh,
  searchesLeftToday,
  limitReached,
} = useNearestSearch()

const searching = ref(false)
const searchError = ref('')
/** Null until the first search completes — distinguishes "not asked yet" from "asked, found nothing" */
const result = ref<NearestSearchResult | null>(null)
/**
 * Live positions (drivers' app GPS), only when NUXT_PUBLIC_LIVE_NEARBY_ENABLED
 * is on. ONE list: a driver online in the app with fresh GPS is measured from
 * where they are now and carries `live`; everyone else from their profile
 * parking spot. Never remembered in storage: an hour-old "online now" would be
 * the exact lie the cache disclaimer exists to prevent — see `remember` below.
 */
const liveEnabled = useRuntimeConfig().public.liveNearbyEnabled === true
const liveComputedAt = ref<Date | null>(null)
/** Results measured from a live phone position in the list on screen */
const liveCount = computed(() =>
  servedFromCache.value || !result.value ? 0 : result.value.results.filter((r) => (r as LiveNearestTowTruck).live).length,
)

/** Set when a press was answered from storage rather than the network */
const servedFromCache = ref(false)
/**
 * Set when the list on screen has no road figures *because the allowance is
 * spent*, rather than because the routing service is down. The two look
 * identical in the response (`routed: false`) and need opposite copy: one is
 * a rule working as designed and resets at midnight, the other is an outage.
 */
const degradedByAllowance = ref(false)

// `localStorage` does not exist on the server, so both remembered values are
// read after mount rather than during setup. Reading them while rendering
// would make the server and the browser disagree about what is on screen,
// which is the hydration bug docs/architecture.md warns about — and here it
// would be over a list of drivers, not a stray class name.
onMounted(restore)

const busy = computed(() => locating.value || searching.value)
const shownError = computed(() => geolocationError.value || searchError.value)

/**
 * The browser has already been told no, and will not ask again.
 *
 * True both when `permissions.query` said so before any press and when a press
 * came back `PERMISSION_DENIED` — `useGeolocation` collapses the two, because
 * from this page's side they are the same fact and deserve the same screen.
 */
const locationBlocked = computed(() => permission.value === 'denied')
const permissionHelpOpen = ref(false)

/**
 * Pressing a button that cannot work is the thing this avoids. While the
 * browser is refusing, the same button opens the instructions instead of
 * calling `locate()` — which would set an error and change nothing.
 */
function onLocatePress(): void {
  if (locationBlocked.value) {
    permissionHelpOpen.value = true
    return
  }
  void findNearest()
}

/**
 * They went to the browser's settings — there is no API to open those for
 * them — and turned it back on. Running the search here is the whole point of
 * watching: the alternative is a visitor who fixed the permission, came back
 * to an unchanged page, and has to work out that they must press again.
 *
 * Gated on the previous state being `denied` so this can never fire for
 * someone who simply answered the browser's own prompt with "allow": that
 * press is already inside `findNearest`, and running it twice would spend two
 * of the day's detailed searches on one question.
 */
watch(permission, (next, previous) => {
  if (previous === 'denied' && next === 'granted') {
    permissionHelpOpen.value = false
    void findNearest()
  }
})

/**
 * Wraps whichever of the three post-press states (empty result, result list,
 * or nothing yet) is actually mounted, so there is one stable element to
 * scroll to regardless of which branch rendered — a ref placed on the result
 * list alone would be null on an empty answer, and the empty state deserves
 * the same "the answer is here" scroll as a full list does.
 */
const resultsAnchor = ref<HTMLElement | null>(null)

// Fires once the button's press actually resolves into something to look at
// — not on `busy`, so a visitor is not yanked down the page before there is
// anything there yet. `nextTick` waits for the v-if branch to have rendered,
// since scrolling to the anchor the same tick it appears would measure the
// page before the new content exists in it.
watch(result, (value) => {
  if (value === null) return
  nextTick(() => {
    resultsAnchor.value?.scrollIntoView({ block: 'start' })
  })
})

/** Asked at least once and got an empty list back — a different screen from the initial one */
const hasEmptyResult = computed(
  () => result.value !== null && result.value.results.length === 0,
)

/** "14:32" — when the list on screen was actually computed */
const cachedAtLabel = computed(() => (cachedAt.value ? formatClockTime(cachedAt.value) : ''))

/**
 * @param force Skip the remembered list and search from where the visitor is
 *   now — the «Թարմացնել» button under a cached answer (2026-12-15).
 */
async function findNearest(force = false): Promise<void> {
  searchError.value = ''
  servedFromCache.value = false
  degradedByAllowance.value = false
  result.value = null

  // Checked before locate(), not after: while the feature is off a visitor must
  // never see a permission prompt at all — a browser that is refused once
  // remembers it, so prompting for something we then cannot deliver spends a
  // permission we will want later.
  if (!NEAREST_SEARCH_ENABLED) {
    searchError.value = t('nearest.featureDisabledError')
    return
  }

  // Mock mode has no backend to search, and the geolocation prompt would be a
  // real permission ask in exchange for nothing. Told plainly rather than
  // failing at the fetch — same master switch every service in this app checks
  // (see docs/architecture.md).
  if (!isApiEnabled()) {
    searchError.value = t('nearest.apiDisabledError')
    return
  }

  // Before the permission prompt: the answer is already here, so asking the
  // browser for a position would be spending a prompt to recompute something
  // we can show instantly.
  if (!force && isCacheFresh.value && cachedResult.value) {
    result.value = cachedResult.value
    servedFromCache.value = true
    return
  }

  // Out of detailed searches is not out of searches. The request still goes,
  // it just asks for the half that costs nothing — so this is read here, in
  // front of the call, rather than being a reason not to make it.
  const straightLineOnly = limitReached.value

  const position = await locate()
  // `locate()` has already set a specific message; adding one here would show
  // two explanations for one refusal.
  if (!position) return

  searching.value = true
  try {
    let fresh: NearestSearchResult
    let remembered: NearestSearchResult | null = null
    if (liveEnabled) {
      // One request, one list. The shape is the existing search's, so
      // everything below keeps working; live entries only add a mark.
      const combined = await nearestRepository.findNearestLive(position.latitude, position.longitude, straightLineOnly)
      fresh = { results: combined.results, routed: combined.routed }
      liveComputedAt.value = new Date(combined.computedAt)
      // What is stored for later must not pretend to be live: drop the live
      // entries (their distances were from a position that will have moved).
      remembered = { results: combined.results.filter((r) => !r.live), routed: combined.routed }
    } else {
      fresh = await nearestRepository.findNearest(position.latitude, position.longitude, straightLineOnly)
    }
    result.value = fresh
    degradedByAllowance.value = straightLineOnly
    // Charged only for a delivered answer that actually bought road data — a
    // refused prompt or a failed request above never reaches this line, and a
    // straight-line answer has nothing left to charge.
    remember(remembered ?? fresh, !straightLineOnly)
  } catch (error) {
    searchError.value = extractErrorMessage(error, t('nearest.searchFailedError'))
  } finally {
    searching.value = false
  }
}
</script>

<template>
  <div class="container nearest-page">
    <!-- One card holding everything needed before the press: what the page
         does (the heading), how (three steps instead of a paragraph), the
         button, and the two facts someone hesitating needs — how many detailed
         searches are left and that their position is not kept. The longer
         `nearest.intro` sentence is still the meta description. -->
    <section class="nearest-hero">
      <span class="nearest-hero__icon" aria-hidden="true">
        <AppIcon name="map-pin" :size="28" />
      </span>
      <h1 class="nearest-hero__title">{{ t('nearest.cta') }}</h1>

      <ol class="nearest-hero__steps">
        <li><span class="nearest-hero__step-number">1</span>{{ t('nearest.stepPress') }}</li>
        <li><span class="nearest-hero__step-number">2</span>{{ t('nearest.stepAllow') }}</li>
        <li><span class="nearest-hero__step-number">3</span>{{ t('nearest.stepCall') }}</li>
        <!-- Points at the floating green call button, which exists below
             1024px only (DispatchCallCta's `bar`); on a desktop the operator's
             number is in the header instead, so the step says that. Toggled by
             CSS at the same breakpoint, and `display: none` keeps the hidden
             half out of the accessibility tree too. -->
        <li class="nearest-hero__step--help">
          <span class="nearest-hero__step-number nearest-hero__step-number--help">
            <AppIcon name="phone" :size="14" />
          </span>
          <span class="nearest-hero__help-touch">{{ t('nearest.stepHelpTouch') }}</span>
          <span class="nearest-hero__help-desktop">{{ t('nearest.stepHelpDesktop') }}</span>
        </li>
      </ol>

      <AppButton
        variant="accent"
        size="lg"
        :disabled="busy"
        class="nearest-hero__locate"
        @click="onLocatePress"
      >
        <AppIcon name="map-pin" :size="20" />
        <template v-if="locationBlocked">{{ t('nearest.permissionHelp') }}</template>
        <template v-else>
          {{ locating ? t('nearest.locating') : searching ? t('nearest.searching') : t('nearest.locateButton') }}
        </template>
      </AppButton>

      <!-- Gated on `restored` so the figure is never rendered before storage has
           been read — see the composable. Both branches are deliberately about
           road data rather than about searching: the search itself never runs
           out, and copy implying it does would send someone away from a page
           that still works. -->
      <p v-if="NEAREST_SEARCH_ENABLED && restored" class="nearest-hero__allowance">
        <template v-if="limitReached">
          {{ t('nearest.allowanceLimitReached', { limit: NEAREST_DAILY_SEARCH_LIMIT }) }}
        </template>
        <template v-else>
          {{ t('nearest.allowanceRemaining', { left: searchesLeftToday, limit: NEAREST_DAILY_SEARCH_LIMIT }) }}
        </template>
      </p>

      <p class="nearest-hero__privacy">
        <AppIcon name="check" :size="16" />
        {{ t('nearest.privacy') }}
      </p>
    </section>

    <p v-if="shownError" class="nearest-page__error" role="alert">{{ shownError }}</p>
    <!-- The error says what happened; this is the only thing that can be done
         about it, so it sits with the error rather than somewhere calmer. -->
    <AppButton
      v-if="locationBlocked"
      variant="outline"
      size="sm"
      class="nearest-page__permission-help"
      @click="permissionHelpOpen = true"
    >
      {{ t('nearest.permissionHelp') }}
    </AppButton>

    <!-- A page cannot open the browser's own settings — no API does that, by
         design, or any site could reopen a prompt it had just been refused.
         What it can do is say exactly where the switch is. -->
    <AppModal v-model="permissionHelpOpen" :title="t('nearest.permissionTitle')">
      <div class="nearest-page__permission">
        <p>{{ t('nearest.permissionIntro') }}</p>
        <ul>
          <li>{{ t('nearest.permissionChrome') }}</li>
          <li>{{ t('nearest.permissionSafari') }}</li>
          <li>{{ t('nearest.permissionInApp') }}</li>
        </ul>
        <p class="nearest-page__permission-fallback">{{ t('nearest.permissionFallback') }}</p>
      </div>
    </AppModal>

    <!--
      One wrapper around all three post-press states, so there is a single
      stable element to scroll to no matter which branch rendered — a ref on
      the result list alone would be null on an empty answer, and the empty
      state deserves the same "the answer is here" scroll as a full list
      does. Not on the skeleton's own scroll: the watcher only fires once
      `result` actually resolves (see the script), so a visitor is not
      yanked down the page before there is anything there yet.
    -->
    <div ref="resultsAnchor" class="nearest-page__results-anchor">
      <div v-if="busy" class="nearest-page__results">
        <LoadingSkeleton variant="card" :count="3" />
      </div>

      <!-- Asked, and there is genuinely nobody within range. Distinct from an
           error: nothing went wrong, the answer is just empty — so the copy says
           so and immediately offers the search that does have answers. -->
      <EmptyState
        v-else-if="hasEmptyResult"
        :title="t('nearest.emptyTitle')"
        :description="t('nearest.emptyDescription')"
        icon="truck"
      />

      <template v-else-if="result">
        <div class="nearest-page__summary">
          <h2 class="nearest-page__results-title">{{ t('nearest.resultsTitle') }}</h2>
          <!-- Shown only for a remembered list. A visitor looking at drivers
               "near me" is entitled to know the answer was computed a while ago
               and from where they stood then — without it, an hour-old list is
               indistinguishable from a live one. -->
          <div v-if="servedFromCache && cachedAtLabel" class="nearest-page__cached">
            <p class="nearest-page__disclaimer">
              <AppIcon name="clock" :size="16" />
              <span>
                {{ t('nearest.cachedAtDisclaimer', { time: cachedAtLabel }) }}
              </span>
            </p>
            <!-- The list was made from where they stood then; they may be
                 somewhere else now (2026-12-15) -->
            <AppButton variant="accent" size="sm" :disabled="busy" @click="findNearest(true)">
              <AppIcon name="map-pin" :size="16" />
              {{ t('nearest.refreshHere') }}
            </AppButton>
          </div>
          <!-- The honesty line, and the reason it is not fine print: every number
               on this page is measured from the parking spot a driver typed into
               their profile, not from where their truck is right now. A visitor
               who assumes otherwise will plan around a figure that was never
               promised. -->
          <p class="nearest-page__disclaimer">
            <AppIcon name="info" :size="16" />
            <span v-if="liveCount > 0">
              {{ t('nearest.mixedDistanceDisclaimer') }}
            </span>
            <span v-else>
              {{ t('nearest.distanceDisclaimer') }}
            </span>
          </p>
          <!-- Not a booking: a driver shown online may take another job a
               second later. Shown only when the list has live entries. -->
          <p v-if="liveCount > 0 && liveComputedAt" class="nearest-page__disclaimer">
            <AppIcon name="clock" :size="16" />
            <span>{{ t('nearest.liveDisclaimer', { time: formatClockTime(liveComputedAt) }) }}</span>
          </p>
          <!-- Both branches explain the same missing numbers, and the reason is
               what differs. Telling someone the routing service is down when it
               is simply their third search of the day would be a false outage
               report; telling someone their allowance is spent when the service
               is actually down would be a lie they cannot act on. -->
          <p v-if="!result.routed" class="nearest-page__disclaimer">
            <AppIcon v-if="degradedByAllowance" name="info" :size="16" />
            <AppIcon v-else name="alert" :size="16" />
            <span v-if="degradedByAllowance">
              {{ t('nearest.degradedByAllowanceText') }}
            </span>
            <span v-else>
              {{ t('nearest.routingDownText') }}
            </span>
          </p>
        </div>

        <div class="nearest-page__results">
          <NearestResultCard
            v-for="item in result.results"
            :key="item.towTruck.id"
            :result="item"
            :routed="result.routed"
          />
        </div>
      </template>
    </div>

    <!-- Always present, in every state: it is the fallback the error copy keeps
         pointing at, and a visitor who has just been refused a permission
         should not have to go looking for it. -->
    <section class="nearest-page__fallback">
      <span class="nearest-page__fallback-icon" aria-hidden="true">
        <AppIcon name="map" :size="22" />
      </span>
      <h2>{{ t('nearest.fallbackTitle') }}</h2>
      <p>
        {{ t('nearest.fallbackText') }}
      </p>
      <div class="nearest-page__fallback-actions">
        <AppButton to="/regions" variant="outline">{{ t('nearest.regionsButton') }}</AppButton>
        <AppButton to="/yerevan" variant="outline">{{ t('nearest.yerevanButton') }}</AppButton>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.nearest-page {
  padding-top: var(--space-5);
  padding-bottom: var(--space-8);
  max-width: 860px;


  &__permission-help {
    margin-bottom: var(--space-4);
  }

  &__permission {
    ul {
      margin: var(--space-3) 0;
      padding-left: var(--space-5);
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      line-height: 1.5;
    }
  }

  &__permission-fallback {
    margin: 0;
    color: var(--color-text-secondary);
  }


  &__fallback {
    margin-top: var(--space-6);
    padding: var(--space-5);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);

    h2 {
      margin: 0 0 var(--space-2);
      font-size: 1.15rem;
    }

    p {
      margin: 0 0 var(--space-4);
      color: var(--color-text-secondary);
    }
  }

  &__fallback-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    margin-bottom: var(--space-3);
    border-radius: var(--radius-md);
    background: rgba(246, 168, 33, 0.15);
    color: var(--color-accent-dark);
  }

  &__fallback-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  &__error {
    margin-top: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    border: 1px solid var(--color-danger);
    color: var(--color-danger);
    line-height: 1.55;
  }


  &__summary {
    margin-top: var(--space-6);
  }

  &__results-title {
    margin: 0 0 var(--space-3);
  }

  // The scroll target itself (see the script's `resultsAnchor`). The offset
  // keeps the sticky header from covering the top of whatever just appeared
  // — without it, `scrollIntoView` would land the anchor exactly under the
  // header rather than just below it.
  &__results-anchor {
    scroll-margin-top: calc(var(--header-height) + var(--space-3));
  }

  &__cached {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
    margin-bottom: var(--space-2);
  }

  &__disclaimer {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0 0 var(--space-3);
    font-size: 0.85rem;
    line-height: 1.55;
    color: var(--color-text-secondary);

    svg {
      flex-shrink: 0;
      margin-top: 2px;
      color: var(--color-text-muted);
    }
  }

  &__results {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    margin-top: var(--space-4);
  }


}

/* The pre-press card: the page's one job, on the same gradient as the
   homepage hero so the two read as one flow — a visitor arriving from the
   homepage's «Գտնել մոտակա» button lands on the same surface they left. */
.nearest-hero {
  margin-top: 0;
  padding: var(--space-5) var(--space-4);
  border-radius: var(--radius-lg);
  background: linear-gradient(160deg, var(--color-primary-dark) 0%, var(--color-primary) 60%, var(--color-primary-light) 100%);
  color: #fff;
  text-align: center;
  box-shadow: var(--shadow-md);

  @media (min-width: 640px) {
    padding: var(--space-6) var(--space-6);
  }

  &__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 56px;
    height: 56px;
    margin-bottom: var(--space-3);
    border-radius: 50%;
    background: rgba(246, 168, 33, 0.18);
    color: var(--color-accent);
  }

  &__title {
    color: #fff;
    margin: 0 0 var(--space-4);

    @media (max-width: 767px) {
      font-size: 23px;
    }
  }

  &__steps {
    list-style: none;
    margin: 0 auto var(--space-5);
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    width: fit-content;
    text-align: left;

    // Three columns from tablet width up, number over text — a row of
    // number-beside-text did not fit the card and wrapped mid-step.
    @media (min-width: 640px) {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      align-items: start;
      gap: var(--space-4);
      width: 100%;
      max-width: 760px;
      text-align: center;
    }

    li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      font-size: 0.95rem;
      line-height: 1.35;
      color: rgba(255, 255, 255, 0.9);

      @media (min-width: 640px) {
        flex-direction: column;
        gap: var(--space-2);
        font-size: 0.9rem;
      }
    }
  }

  &__step-number {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--color-accent);
    color: var(--color-primary-dark);
    font-size: 0.85rem;
    font-weight: 700;
  }

  &__step-number--help {
    background: var(--color-success);
    color: #fff;
  }

  &__help-desktop {
    display: none;
  }

  // Same breakpoint at which DispatchCallCta hides its floating button
  @media (min-width: 1024px) {
    &__help-touch {
      display: none;
    }

    &__help-desktop {
      display: inline;
    }
  }

  &__locate {
    // Full width on a phone — this is the only action on the screen at that
    // point, and it is being pressed by someone standing next to a broken car.
    width: 100%;
    min-height: 56px;

    // Same override, same reason as NearestTowTrucksCta: AppButton is
    // `white-space: nowrap`, and «Որոշվում է տեղադրությունը…» is long enough to
    // overflow a 320px screen. Scoped here so no other button changes.
    white-space: normal;
    line-height: 1.35;
    text-align: center;

    @media (min-width: 640px) {
      width: auto;
      min-width: 320px;
      white-space: nowrap;
    }
  }

  &__allowance {
    max-width: 520px;
    margin: var(--space-3) auto 0;
    font-size: 0.8rem;
    line-height: 1.5;
    color: rgba(255, 255, 255, 0.65);
  }

  &__privacy {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    margin: var(--space-3) 0 0;
    font-size: 0.85rem;
    color: rgba(255, 255, 255, 0.85);

    svg {
      color: var(--color-accent);
    }
  }
}
</style>
