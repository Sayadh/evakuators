import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { showsDispatchBar } from '~/utils/showsDispatchBar'

/**
 * The «Զանգահարեք մեզ» button, pinned as source text.
 *
 * Three of these are invariants that fail SILENTLY in production if they
 * regress — nothing throws, the button keeps working, and only a report weeks
 * later shows the hole:
 *
 * 1. the `dispatch-cta__call` class, which is the ONLY thing telling the Meta
 *    Pixel's document-level `tel:` listener that this click is a dispatch call
 *    and not a support call (`utils/pixelContactSource.ts`);
 * 2. the absence of a `trackMetaPixelContact` call here, since that same
 *    listener already fires one — adding it would double every Contact
 *    conversion, the exact trap documented in `usePhoneActions`;
 * 3. `placement` travelling with the GA event, which is what answers whether
 *    the three quieter placements earn the space they take.
 *
 * Source text rather than a mount, same reasoning as
 * `subscriptionGatewayGate.spec.ts` — the wiring is the subject, not the
 * render, and this repo has no runtime for Nuxt components (`docs/testing.md`).
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const component = readFileSync(`${ROOT}components/dispatch/DispatchCallCta.vue`, 'utf8')
const header = readFileSync(`${ROOT}components/layout/AppHeader.vue`, 'utf8')
const hero = readFileSync(`${ROOT}components/home/HeroSection.vue`, 'utf8')
const layout = readFileSync(`${ROOT}layouts/default.vue`, 'utf8')

describe('DispatchCallCta wiring', () => {
  it('keeps the class the Pixel buckets on, in every variant', () => {
    // All five anchors carry it — the header link, the dialog's dial link, the
    // shared card one, the empty-state one and `/links`. If any loses it,
    // those clicks silently become `site_contact`. The count is pinned so that
    // ADDING an anchor is a deliberate edit here rather than something that
    // slips in unclassed.
    const anchors = component.match(/:href="phoneHref"/g) ?? []
    const classed = component.match(/class="dispatch-cta__call/g) ?? []
    // 6: the sixth is `outline` (2026-12-15) — the listing banner's number under
    // «կամ» and the vehicle-type pages' toolbar
    expect(anchors.length).toBe(6)
    expect(classed.length).toBe(anchors.length)
  })

  it('gives the icon-only floating button a spoken label', () => {
    // It has no text at all, so without this it is an unlabelled control — and
    // the number is what a screen reader has to be able to announce.
    expect(component).toMatch(/dispatch-cta__fab"[\s\S]{0,200}aria-label/)
  })

  it('makes the floating button ask before it dials', () => {
    // 60px of colour parked over a list being scrolled with the same thumb gets
    // tapped by accident, and an accidental tap on a `tel:` link is a phone
    // call to a stranger — already ringing on some phones.
    expect(component).toMatch(/class="dispatch-cta__fab"[\s\S]{0,300}@click="confirming = true"/)
    expect(component).toContain('<AppModal v-model="confirming"')
    expect(component).toContain('Չեղարկել')
  })

  it('counts the call from the dial link, not from opening the dialog', () => {
    // Otherwise `dispatch_call_click` would mean "times the button was
    // brushed", which is the opposite of what it is read for.
    expect(component).toMatch(/dispatch-cta__confirm-call"[\s\S]{0,120}@click="onClick"/)
    expect(component).not.toMatch(/dispatch-cta__fab"[\s\S]{0,300}@click="onClick"/)
  })

  it('does not fire a Meta Contact event of its own', () => {
    // A CALL, not the word — the doc comment names the helper precisely so the
    // next person understands why it is missing, and must stay allowed to.
    expect(component).not.toMatch(/trackMetaPixelContact\s*\(/)
    expect(component).not.toMatch(/import .*trackMetaPixelContact/)
  })

  it('counts the click with the placement attached', () => {
    expect(component).toContain('trackDispatchCallClick(props.variant)')
  })

  // Changed 2026-12-15: the buttons dial the call line from /admin, whose default
  // is still CONTACT_PHONE (composables/useCallPhone.ts) — one source either way.
  it('dials the number from the one composable that decides it', () => {
    expect(component).toContain('const { phone: callPhone, href: phoneHref } = useCallPhone()')
    expect(component).not.toContain('CONTACT_PHONE')
  })
})

describe('DispatchCallCta placements', () => {
  it('sits in the header, before the register button', () => {
    const cta = header.indexOf('<DispatchCallCta variant="header" />')
    const register = header.indexOf('header__register')
    expect(cta).toBeGreaterThan(-1)
    expect(cta).toBeLessThan(register)
  })

  it('sits above the homepage search, and stays quieter than it', () => {
    // Position and weight are split on purpose. Somebody whose car has just
    // stopped is offered a person before a list — but the listings are what
    // drivers pay to be in, so the search box keeps the louder treatment and
    // this stays outlined. Both halves are the decision; a filled button here
    // would be the half that was not asked for.
    const search = hero.indexOf('<LocationSearch')
    const cta = hero.indexOf('<DispatchCallCta variant="hero"')
    expect(cta).toBeGreaterThan(-1)
    expect(cta).toBeLessThan(search)
    expect(cta).toBeGreaterThan(hero.indexOf('hero__subtitle'))
  })

  it('leaves the hero with the number alone, and keeps the heading elsewhere', () => {
    // On the homepage the block sits under «Ընտրեք մարզը կամ քաղաքը…», and a
    // second sentence of instruction there is one more thing to read before
    // the first thing to do. A listing page's heading does different work —
    // it tells someone scrolling past a wall of drivers that they need not
    // pick one — so the banner keeps it.
    // The listing banner that carried a heading is gone, so no placement in the
    // shared block renders one any more.
    expect(component).not.toContain('dispatch-cta__text')
    expect(component).not.toContain("t('dispatch.bannerTitle')")
    // Left out, not hidden: the link's own aria-label still says «Զանգահարել
    // մեզ՝ +374…», so nothing is lost — and hidden markup is markup that
    // comes back.
    expect(component).toContain("t('dispatch.callUsWithNumber'")
  })

  it('keeps the hero button outlined now that it comes first', () => {
    // The other half of the same decision. Moving it above the search made it
    // the first thing offered; filling it would also make it the loudest, and
    // the listings below are what drivers pay to be found through.
    const start = component.indexOf('&--hero {')
    const heroRule = component.slice(start, component.indexOf('\n  }\n', start))
    expect(heroRule).toContain('border: 2px solid')
    expect(heroRule).not.toContain('background: var(--color-accent)')
  })

  it('fills the `/links` button, which is the one place that does not undercut a listing', () => {
    // The hero's rule and this one are the same decision read on two pages: a
    // filled button is the loudest thing in its viewport, so it is allowed
    // only where the viewport holds nothing drivers pay to be found through.
    // `/links` has no listing — every card under this one LEADS to drivers —
    // and `bare` means no header number and no floating button either, so
    // without this there is no way to reach a person from that page at all.
    const linksRule = component.slice(component.indexOf('.dispatch-cta__call--links {'))
    expect(linksRule).toContain('background: var(--color-success)')
  })

  it('gives the `/links` button the number and nothing else', () => {
    // A page scanned with a thumb. The number is the label; a sentence under
    // it only delays the press. What it does is still SPOKEN — the aria-label
    // says «Զանգահարել մեզ՝ +374…» — so dropping the copy costs a screen
    // reader nothing.
    const branch = component.slice(
      component.indexOf("v-else-if=\"variant === 'links'\""),
      component.indexOf('<div v-else class="dispatch-cta"'),
    )
    expect(branch).toContain('t(\'dispatch.callUsWithNumber\'')
    expect(branch).not.toContain('dispatch-cta__subtitle')
    expect(branch).not.toContain('dispatch-cta__title')
  })

  it('renders the floating button once, in the layout, behind the route rule', () => {
    expect(layout).toContain('showsDispatchBar(route.path)')
    expect(layout).toContain('<DispatchCallCta v-if="showDispatchBar" variant="bar" />')
  })

  it('shows the floating button from the first screen', () => {
    // It waited for ~600px of scrolling while the listing pages also carried a
    // banner with the same offer. The banner is gone; waiting would now mean
    // the first screen of a listing has no way to reach a person at all.
    expect(layout).not.toContain('DISPATCH_BAR_SCROLL_THRESHOLD')
    expect(layout).not.toContain('useWindowScroll')
  })
})

describe('the listing pages', () => {
  const PAGES = [
    'pages/regions/index.vue',
    'pages/regions/[region]/index.vue',
    'pages/regions/[region]/[city].vue',
    'pages/yerevan/index.vue',
    'pages/yerevan/[district].vue',
  ]

  it.each(PAGES)('%s has no in-page banner — the floating button is the offer', (page) => {
    // Removed on purpose: the banner and the floating button were the same
    // offer twice. If it comes back, the layout's "from the first screen" rule
    // above has to be revisited with it.
    expect(readFileSync(`${ROOT}${page}`, 'utf8')).not.toContain('<DispatchCallCta')
  })

  it.each(PAGES)('%s is covered by the floating button', (page) => {
    const path = page
      .replace(/^pages/, '')
      .replace(/\/index\.vue$/, '')
      .replace(/\.vue$/, '')
      .replace('[region]', 'kotayk')
      .replace('[city]', 'abovyan')
      .replace('[district]', 'arabkir')
    expect(showsDispatchBar(path)).toBe(true)
  })
})
