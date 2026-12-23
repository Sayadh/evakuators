<script setup lang="ts">
import { trackDispatchCallClick } from '~/utils/analytics'

/** Static copy lives in i18n/locales */
const { t } = useI18n()

/**
 * «Զանգահարեք մեզ, մենք կգտնենք ձեզ համար» — the operator's own number.
 *
 * ## What this is for
 *
 * Most people who need a tow truck do not want to compare six listings; they
 * want one number. Until now the site had no answer for them — the whole page
 * is a chooser — so they either picked at random or left. This is the other
 * door: the operator takes the call, and rings the right driver himself from
 * `/admin/drivers`.
 *
 * ## Why one component with variants rather than four buttons
 *
 * Same reason `usePhoneActions` exists. Four copies of a `tel:` link means
 * four places for the wording to drift, and — the part that actually bites —
 * four chances to forget the tracking, or the `dispatch-cta__call` class the
 * Meta Pixel buckets on (`utils/pixelContactSource.ts`). Here a new placement
 * is one more `variant`, counted and bucketed by construction.
 *
 * ## Why it is careful not to shout
 *
 * The site's promise, printed in the hero, is «Ուղիղ կապ վարորդի հետ», and
 * that promise is what drivers pay for. A louder «call us» than the driver
 * cards themselves would be selling the subscription and undercutting it in
 * the same viewport. So: a band that sits BESIDE the listing instead of above
 * its heading, and a sticky bar that stays out of the way until the visitor
 * has scrolled past the first few drivers.
 *
 * Where the number is offered as an action — the hero, a listing's aside, a
 * vehicle-type page — it is the GOLD one and «nearest» is outlined beside it
 * (owner's call, generalised from the vehicle-type pages). Paid traffic lands
 * on those screens, and someone stranded dials rather than browses. The call
 * is not taken from the drivers either: the operator passes it to one as a
 * `DispatchReferral`, at the same commission as a job referred from a listing.
 * The header, the floating bar and the links page stay quiet — there the
 * number is a convenience, not the screen's purpose.
 *
 * What keeps that honest is `DispatchReferral`: every call the operator
 * passes on is recorded against a driver, so "we answer the phone for you" is
 * a number a driver can be shown, not a claim.
 *
 * ## No Meta Pixel call here
 *
 * `plugins/meta-pixel.client.ts` already tracks every `tel:` click through one
 * document-level listener, and it will find this anchor's class on its own.
 * Firing `trackMetaPixelContact` here as well would send Meta two `Contact`
 * events for one press — the same trap documented in `usePhoneActions`.
 */
interface Props {
  /**
   * Where this instance sits. Decides the layout AND travels with the
   * analytics event, which is the only way to learn which placements are worth
   * the space they take.
   *
   * - `header` — icon + number in the top bar, on every page.
   * - `hero`   — under the homepage search, on the dark gradient.
   * - `bar`    — the floating call button on listing pages, phones only.
   *              The listing pages used to carry a `banner` card as well,
   *              «Չգիտե՞ք որ մեքենան ընտրել»; it was removed so the button is
   *              the one offer there, shown from the first screen.
   * - `empty`  — the bare dial link, for an `EmptyState`'s actions slot: the
   *              card around it is the empty state's own, so this variant
   *              brings no chrome of its own, only the button.
   * - `links`  — the top of `/links`, the link-in-bio page. The one placement
   *              that is deliberately filled and first (see its rule in the
   *              stylesheet for why that does not contradict the hero's).
   */
  variant: 'header' | 'hero' | 'bar' | 'empty' | 'links' | 'outline'
}
/*
 * `outline` (2026-12-15): our number as an outlined button — the listing
 * banner's second option under «կամ», and the vehicle-type pages' toolbar.
 */

const props = defineProps<Props>()

// The number every call button dials — the business number or the call line
// set in /admin (composables/useCallPhone.ts)
const { phone: callPhone, href: phoneHref } = useCallPhone()

/**
 * Whether the floating button's confirmation is open.
 *
 * Only the `bar` variant asks. Everywhere else the button is read before it is
 * pressed — it sits in a card, under a heading, with the number written on it.
 * The floating one is the opposite: 60px of colour parked over a list the
 * reader is scrolling with the same thumb, so it gets tapped by accident, and
 * an accidental tap on a `tel:` link is a phone call to a stranger — on some
 * phones already ringing before the screen has finished changing.
 *
 * So the offer that used to be printed beside it now lives in the dialog: what
 * pressing this gets you, the number it will dial, and a way out.
 */
const confirming = ref(false)

function onClick(): void {
  trackDispatchCallClick(props.variant)
}
</script>

<template>
  <!-- Header: the number itself is the label. No «Զանգահարել» word — the bar
       already carries an accent «Գրանցվել», and two competing calls to action
       in a 64px row means neither reads as the primary one. -->
  <a
    v-if="variant === 'header'"
    :href="phoneHref"
    class="dispatch-cta__call dispatch-cta__call--header"
    :aria-label="t('dispatch.callUsWithNumber', { phone: callPhone })"
    @click="onClick"
  >
    <AppIcon name="phone" :size="18" />
    <span class="dispatch-cta__number">{{ callPhone }}</span>
  </a>

  <!-- One thumb, one target. A full-width strip with a sentence in it was
       covering a band of the listing on every phone, at a moment when the
       reader is one-handed and in a hurry — and the sentence was doing no work
       a round green phone button does not do. The words moved into the dialog
       this opens, which is also what stops a mis-tap from placing a call. -->
  <template v-else-if="variant === 'bar'">
    <button
      type="button"
      class="dispatch-cta__fab"
      :aria-label="t('dispatch.callUsWithNumber', { phone: callPhone })"
      :title="t('dispatch.callUsWithNumber', { phone: callPhone })"
      @click="confirming = true"
    >
      <AppIcon name="phone" :size="26" />
    </button>

    <AppModal v-model="confirming" :title="t('dispatch.callUs')">
      <div class="dispatch-cta__confirm">
        <p class="dispatch-cta__subtitle">
          {{ t('dispatch.modalText') }}
        </p>
        <!-- A real `tel:` anchor, not a button that navigates: it is what the
             Pixel's document-level listener sees, and what lets a phone offer
             "copy number" on a long press. Tracking fires here rather than on
             the floating button, so the count stays "calls placed" and not
             "times the button was brushed". -->
        <a
          :href="phoneHref"
          class="dispatch-cta__call dispatch-cta__confirm-call"
          @click="onClick"
        >
          <AppIcon name="phone" :size="20" />
          <span class="dispatch-cta__number">{{ callPhone }}</span>
        </a>
        <AppButton variant="ghost" block @click="confirming = false">{{ t('dispatch.cancel') }}</AppButton>
      </div>
    </AppModal>
  </template>

  <!-- An empty state has already said what is missing and drawn the card to
       say it in; all this adds is the way out of it. A variant rather than a
       `tel:` anchor written at the call site for the reason in the component
       comment above: the tracking and the class the Pixel buckets on come
       with it instead of having to be remembered. -->
  <a
    v-else-if="variant === 'empty'"
    :href="phoneHref"
    class="dispatch-cta__call dispatch-cta__call--empty"
    :aria-label="t('dispatch.callUsWithNumber', { phone: callPhone })"
    @click="onClick"
  >
    <AppIcon name="phone" :size="20" />
    <span class="dispatch-cta__number">{{ callPhone }}</span>
  </a>

  <!-- `/links` — an Instagram or TikTok bio's one URL. Everything else on
       that page is a destination to choose between; this is the one thing
       that needs no choosing, so it is first and it is filled.

       That is the opposite of the hero's treatment, and for the opposite
       reason: on the homepage a filled button here would outweigh the search
       box the drivers pay to be found through. `/links` has no listing to
       outweigh — every card under this one leads to drivers, none of them is
       a driver — so the loudest element can be the one with a broken car at
       the other end of it.

       Nothing but the number. No heading, no sentence explaining the offer:
       this is a page someone scans with a thumb, and a line of copy under
       the one green thing on it only delays the press. The `aria-label`
       still says «Զանգահարել մեզ՝ +374…», so what it does is spoken. -->
  <!-- An outlined button with the number (2026-12-15): the listing banner's
       second option, under «nearest» and a «կամ» between them. -->
  <a
    v-else-if="variant === 'outline'"
    :href="phoneHref"
    class="dispatch-cta__call dispatch-cta__call--outline"
    :aria-label="t('dispatch.callUsWithNumber', { phone: callPhone })"
    @click="onClick"
  >
    <AppIcon name="phone" :size="18" />
    <span class="dispatch-cta__number">{{ callPhone }}</span>
  </a>

  <a
    v-else-if="variant === 'links'"
    :href="phoneHref"
    class="dispatch-cta__call dispatch-cta__call--links"
    :aria-label="t('dispatch.callUsWithNumber', { phone: callPhone })"
    @click="onClick"
  >
    <AppIcon name="phone" :size="16" />
    <span class="dispatch-cta__number">{{ callPhone }}</span>
  </a>

  <div v-else class="dispatch-cta" :class="`dispatch-cta--${variant}`">
    <!-- The number IS the label: it reads as a phone call, and the
         aria-label still says «Զանգահարել մեզ՝ +374…» for a screen reader. -->
    <a
      :href="phoneHref"
      class="dispatch-cta__call"
      :aria-label="t('dispatch.callUsWithNumber', { phone: callPhone })"
      @click="onClick"
    >
      <AppIcon name="phone" :size="20" />
      <span class="dispatch-cta__number">{{ callPhone }}</span>
    </a>
  </div>
</template>

<style scoped lang="scss">
.dispatch-cta {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  &__subtitle {
    font-size: 0.9rem;
    line-height: 1.4;
  }

  &__call {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border-radius: var(--radius-md);
    font-weight: 700;
    white-space: nowrap;
    transition: background var(--transition), filter var(--transition);
  }

  &__number {
    font-variant-numeric: tabular-nums;
  }

  /* ---- hero: on the dark gradient, under the search box ---- */
  &--hero {
    align-items: center;
    text-align: center;
    // Both sides: it now sits between the subtitle and the search box, and
    // the search box carries no vertical margin of its own.
    margin-block: var(--space-5);
    color: rgba(255, 255, 255, 0.92);

    /* The brand accent is what says «this dials»; «nearest» is outlined in
       white beside it. Sizes live in HeroSection, which owns that row. */
    .dispatch-cta__call {
      background: var(--color-accent);
      color: var(--color-primary-dark);
      box-shadow: 0 8px 22px rgba(246, 168, 33, 0.3);

      &:hover {
        background: var(--color-accent);
        color: var(--color-primary-dark);
        filter: brightness(1.05);
      }
    }
  }
}

/**
 * The floating call button. Its own element, not inside `.dispatch-cta`.
 *
 * Bottom right because that is where a thumb rests on a phone held in one
 * hand, and 60px because that is comfortably past the 44px minimum a target
 * needs when the person tapping it is walking, or standing next to a car that
 * will not start.
 */
.dispatch-cta__confirm {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  p {
    margin: 0;
    color: var(--color-text-secondary);
  }
}

/* The dial link inside the dialog. Full width and first, because it is what
   the dialog was opened for; «Չեղարկել» below it is the way back out. */
.dispatch-cta__confirm-call {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-success);
  color: #fff;
  font-weight: 700;
  font-size: 1.05rem;
  white-space: nowrap;

  &:hover {
    background: var(--color-success-hover);
    color: #fff;
  }
}

/* Same green as the floating button's and the dialog's: this is the same offer, and
   the only thing that changes between placements is what surrounds it. Base
   layout (inline-flex, padding, radius, weight) already comes from
   `.dispatch-cta__call`, which is a standalone class, not a descendant. */
.dispatch-cta__call--empty {
  background: var(--color-success);
  color: #fff;

  &:hover {
    background: var(--color-success-hover);
    color: #fff;
  }
}

/**
 * `/links`, at the top of the page.
 *
 * The same green as every other placement — it is the site's one "this places
 * a call" colour, and on a page built from navy and the brand yellow it is
 * also the only element wearing a third colour, which is what makes it read
 * as the action rather than as a fourth card.
 *
 * Full width and centred, with the number at the size it is actually read at
 * one-handed: this is the page someone opens from a social profile with a car
 * that will not start, and the tap target is the whole card rather than a pill
 * inside it.
 */
.dispatch-cta__call--links {
  /* A pill the width of its own content, not a full-width bar.
     It stopped being full width once it stopped being big: a bar that spans
     the column reads as a card, and a card the size of a line of text reads
     as a card that failed to fill. As a pill it is a BUTTON that happens to
     be small, which is what it is.

     Still a 40px-tall target with the number legible at arm's length — past
     this the only honest way to make it smaller is to stop giving it the top
     of the page. It does not need size to read as the action; it is the only
     green element on a navy-and-yellow page. */
  display: inline-flex;
  width: auto;
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-full);
  background: var(--color-success);
  color: #fff;
  font-size: 0.95rem;
  /* Lit from the button's own colour rather than a neutral drop shadow, so it
     sits above the dark field the way the cards below it do not. Tightened
     with the button — a glow sized for a bigger element is what makes a small
     one look shrunken rather than drawn. */
  box-shadow: 0 4px 14px rgba(29, 158, 85, 0.3);

  &:hover {
    background: var(--color-success-hover);
    color: #fff;
  }

  &:active {
    transform: scale(0.985);
  }

  &:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 3px;
  }

  @media (prefers-reduced-motion: reduce) {
    &:active {
      transform: none;
    }
  }
}

.dispatch-cta__fab {
  border: 0;
  cursor: pointer;
  position: fixed;
  right: var(--space-4);
  bottom: calc(var(--space-4) + env(safe-area-inset-bottom));
  /* Below the cookie consent card and its overlay (59/60) on purpose: that
     banner is answered once and must stay tappable, this one is permanent. */
  z-index: 58;
  width: 60px;
  height: 60px;
  padding: 0;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--color-success);
  color: #fff;
  /* Stronger than the card shadows on the page: this floats above a scrolling
     list of white cards and has to read as detached from them, not as one more
     element in the flow. */
  box-shadow: 0 6px 20px rgba(16, 30, 46, 0.3);

  &:hover {
    background: var(--color-success-hover);
    color: #fff;
  }

  /* Desktop has the header number always in view; a floating button there
     would cover a listing nobody is scrolling with one hand. Matches the driver
     profile's own sticky bar breakpoint. */
  @media (min-width: 1024px) {
    display: none;
  }
}

/* Header variant is its own element, not inside .dispatch-cta */
.dispatch-cta__call--header {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 6px 14px 6px 6px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-primary);
  font-weight: 700;
  font-size: 0.95rem;
  white-space: nowrap;
  transition: border-color var(--transition), background var(--transition);

  /* The phone in a small gold disc: the one touch of colour that says
     "this dials", the header stays calm around it (2026-12-15). */
  svg {
    box-sizing: content-box;
    padding: 6px;
    border-radius: 50%;
    background: var(--color-accent);
    color: var(--color-primary-dark, #0f2338);
    flex-shrink: 0;
  }

  &:hover {
    border-color: var(--color-accent);
    background: var(--color-surface);
    color: var(--color-primary);
  }

  /* Icon only until there is room: below this width the bar holds a logo, a
     burger and «Գրանցվել» already. On a phone the floating button is the call. */
  .dispatch-cta__number {
    display: none;

    @media (min-width: 768px) {
      display: inline;
    }
  }

  @media (max-width: 767px) {
    padding: 0;
    border: 0;
    background: transparent;
  }
}

/* ---- outline (2026-12-15): the banner's number as a quiet outlined button ---- */
/**
 * Filled gold, on the light surfaces that offer the number as an action: a
 * listing's aside and the vehicle-type pages. Named «outline» for the shape it
 * used to have; the name is kept because every call site means the same thing
 * by it — the number as this block's action.
 */
.dispatch-cta__call--outline {
  min-height: 48px;
  padding: 10px var(--space-5);
  border: 1.5px solid var(--color-accent);
  border-radius: var(--radius-md);
  background: var(--color-accent);
  color: var(--color-primary-dark);
  font-size: 1.05rem;
  box-shadow: 0 6px 16px rgba(246, 168, 33, 0.3);

  svg {
    flex-shrink: 0;
  }

  &:hover,
  &:focus-visible {
    background: var(--color-accent);
    color: var(--color-primary-dark);
    filter: brightness(1.05);
    text-decoration: none;
  }
}
</style>
