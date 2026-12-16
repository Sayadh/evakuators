import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// PageSpeed (mobile) fixes, 2026-12-16. Each assertion guards a change whose
// regression has no visible symptom — the page still works, it just gets slower.
const ROOT = `${__dirname}/../`
const read = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8')

describe('cookie banner is not the mobile LCP', () => {
  const banner = read('components/common/CookieConsentBanner.vue')

  it('renders a short sentence and hides the long one on phones', () => {
    expect(banner).toContain("t('cookieConsent.textShort')")
    expect(banner).toContain("t('cookieConsent.linkTextShort')")
    expect(banner).toMatch(/&__text--long\s*{\s*display: none;/)
  })

  it.each(['hy', 'ru', 'en'])('%s has both short keys, shorter than the long text', (lang) => {
    const { cookieConsent } = JSON.parse(read(`i18n/locales/${lang}.json`))
    expect(cookieConsent.textShort).toBeTruthy()
    expect(cookieConsent.linkTextShort).toBeTruthy()
    expect(cookieConsent.textShort.length).toBeLessThan(cookieConsent.text.length)
  })
})

describe('below-the-fold code stays out of the entry bundle', () => {
  it('the layout hydrates the footer on sight', () => {
    expect(read('layouts/default.vue')).toContain('<LazyAppFooter hydrate-on-visible />')
  })

  // error.vue ships in the entry chunk: a plain <AppFooter> there undoes the above.
  it('error.vue does not import the footer eagerly', () => {
    expect(read('error.vue')).not.toMatch(/<AppFooter\b/)
  })

  it('the home FAQ and SEO text hydrate on sight', () => {
    const home = read('pages/index.vue')
    expect(home).toMatch(/<LazyFaqSection[^>]*hydrate-on-visible/)
    expect(home).toMatch(/<LazySeoTextSection\s+hydrate-on-visible/)
  })
})
