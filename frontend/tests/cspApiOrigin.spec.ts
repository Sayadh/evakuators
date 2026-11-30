import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { apiOriginForCsp } from '~/utils/cspOrigins'

/**
 * The bug these tests exist for: `connect-src` was hardcoded to production's
 * API hostname, so staging — which runs the same build against
 * `staging-api.evakuators.am` — refused every request it made, by its own
 * policy. The page rendered and then sat there empty.
 *
 * The two environments are asserted explicitly below, because "it works on
 * production" was exactly the state that shipped the bug.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string): string => readFileSync(`${ROOT}${path}`, 'utf8')

/** Verbatim from ecosystem.config.js — production's PM2 env */
const PRODUCTION_API = 'https://api.evakuators.am/api/v1'
/** Verbatim from the staging PM2 env — see docs/deployment.md § Staging */
const STAGING_API = 'https://staging-api.evakuators.am/api/v1'

describe('apiOriginForCsp — the two deployed environments', () => {
  it('resolves production to its own origin', () => {
    expect(apiOriginForCsp(PRODUCTION_API)).toBe('https://api.evakuators.am')
  })

  it('resolves staging to its own origin, not production’s', () => {
    expect(apiOriginForCsp(STAGING_API)).toBe('https://staging-api.evakuators.am')
    // The assertion that would have caught the original bug.
    expect(apiOriginForCsp(STAGING_API)).not.toBe('https://api.evakuators.am')
  })

  it('keeps the two apart — one build, two answers', () => {
    expect(apiOriginForCsp(STAGING_API)).not.toBe(apiOriginForCsp(PRODUCTION_API))
  })

  it('drops the path, so the origin is a valid CSP source', () => {
    // A CSP source with a path is a different (and stricter) matcher — and an
    // API version prefix in a header is meaningless.
    for (const url of [PRODUCTION_API, STAGING_API]) {
      const origin = apiOriginForCsp(url)!
      expect(origin.endsWith('/api/v1')).toBe(false)
      expect(new URL(origin).pathname).toBe('/')
    }
  })
})

describe('apiOriginForCsp — local development', () => {
  it('keeps the port, which is what makes localhost a distinct origin', () => {
    expect(apiOriginForCsp('http://localhost:4002/api/v1')).toBe('http://localhost:4002')
  })

  it('allows plain http, since local dev has no certificate', () => {
    expect(apiOriginForCsp('http://127.0.0.1:4002/api/v1')).toBe('http://127.0.0.1:4002')
  })
})

describe('apiOriginForCsp — nothing to add', () => {
  /**
   * An empty base URL is the mock-mode switch (see docs/architecture.md). The
   * browser makes no API calls at all, so the policy correctly gains nothing.
   */
  it('returns null for mock mode rather than a broken entry', () => {
    expect(apiOriginForCsp('')).toBeNull()
    expect(apiOriginForCsp(undefined)).toBeNull()
    expect(apiOriginForCsp(null)).toBeNull()
  })

  it('returns null rather than passing an unparseable value into a header', () => {
    expect(apiOriginForCsp('not a url')).toBeNull()
    expect(apiOriginForCsp('/api/v1')).toBeNull()
    expect(apiOriginForCsp('api.evakuators.am/api/v1')).toBeNull()
  })

  it('refuses schemes that are not http(s)', () => {
    // A connect-src entry is a permission; only the two schemes a browser
    // would actually fetch over belong in it.
    expect(apiOriginForCsp('javascript:alert(1)')).toBeNull()
    expect(apiOriginForCsp('file:///etc/passwd')).toBeNull()
    expect(apiOriginForCsp('ftp://example.com/api')).toBeNull()
  })
})

describe('the configuration itself', () => {
  it('does not hardcode any API hostname in the static policy', () => {
    // The regression guard. Re-adding a hostname here would work on whichever
    // environment the developer happened to be looking at.
    const config = read('nuxt.config.ts')
    const connectSrc = config.slice(
      config.indexOf("'connect-src'"),
      config.indexOf('],', config.indexOf("'connect-src'")),
    )
    expect(connectSrc).not.toMatch(/api\.evakuators\.am|staging-api/)
  })

  const directive = (name: string): string => {
    const config = read('nuxt.config.ts')
    const start = config.indexOf(`'${name}'`)
    return config.slice(start, config.indexOf('],', start))
  }

  it('allows the Google Ads hosts as both fetch and image sources', () => {
    // Remarketing delivers some beacons as fetches and others as image
    // requests, so each host has to appear in both directives — listing one in
    // only one directive blocks half the calls, which is how this was reported.
    for (const host of [
      'https://www.google.com',
      'https://www.google.am',
      // ad.doubleclick.net/ccm/s/collect is the GA4 Google Signals beacon. It
      // shares no suffix with any other entry, so it was refused on every page
      // load until it was listed explicitly — two console errors per view, with
      // the measurement half unaffected because that goes to
      // google-analytics.com. Guarded by name so removing it is a decision, not
      // a tidy-up.
      'https://ad.doubleclick.net',
    ]) {
      expect(directive('connect-src'), `${host} missing from connect-src`).toContain(host)
      expect(directive('img-src'), `${host} missing from img-src`).toContain(host)
    }
  })

  it('does not admit doubleclick.net by wildcard', () => {
    // The narrow host is the point: `*.doubleclick.net` would admit every
    // ad-serving subdomain Google operates in order to unblock one beacon.
    //
    // Asserted against the QUOTED form, which is the only shape a policy entry
    // can take — the prose above the entry names the wildcard in order to
    // reject it, and a bare substring check would fail on that comment.
    const config = read('nuxt.config.ts')
    expect(config).not.toContain("'https://*.doubleclick.net'")
  })

  it('allows analytics.google.com itself, not only its subdomains', () => {
    /**
     * The subtle one. A CSP wildcard must match at least one label, so
     * `*.analytics.google.com` does NOT cover `analytics.google.com` — GA's
     * own `/g/collect` calls were refused while the policy read as if Google
     * Analytics were fully allowed.
     */
    const connectSrc = directive('connect-src')
    expect(connectSrc).toContain("'https://analytics.google.com'")
    // The wildcard stays too: regional endpoints live under it.
    expect(connectSrc).toContain("'https://*.analytics.google.com'")
  })

  it('allows the GA4 Google Signals stats host in connect-src only', () => {
    // stats.g.doubleclick.net/j/collect (and /r/collect) — a distinct
    // doubleclick.net subdomain from ad.doubleclick.net above (a CSP host
    // match is exact, so one does not cover the other), reported as a
    // connect-src violation only — no image variant, so this stays out of
    // img-src rather than being added there on the pattern of the Ads hosts.
    expect(directive('connect-src')).toContain('https://stats.g.doubleclick.net')
  })

  it('does not admit doubleclick.net subdomains by wildcard either', () => {
    expect(read('nuxt.config.ts')).not.toContain("'https://*.g.doubleclick.net'")
  })

  it('allows the Google Ads conversion host in connect-src', () => {
    // `/pagead/conversion/<id>/` — the conversion tag's own ping, sent as a
    // fetch. A distinct host from the remarketing/Analytics ones above and not
    // covered by any of them, so it was refused on every page load with a
    // connect-src console error until listed explicitly.
    expect(directive('connect-src')).toContain('https://www.googleadservices.com')
  })

  it('allows GTM’s own image beacons in img-src', () => {
    // GTM ships container-health pings (`/a`, `/td`) as 1×1 image requests,
    // separate from the loader script in script-src. img-src had every other
    // Google host but not this one, so every page view logged two blocked-image
    // errors even though the tags themselves ran fine.
    expect(directive('img-src')).toContain('https://www.googletagmanager.com')
  })

  it('allows the Meta Pixel’s iframe form POST, and only that host', () => {
    // The Pixel's third transport posts a form into a hidden iframe at
    // https://www.facebook.com/tr/. Both directives must admit it, or the
    // event is dropped silently with two console violations.
    expect(directive('form-action')).toContain('https://www.facebook.com')
    expect(directive('frame-src')).toContain('https://www.facebook.com')
    // Idram must stay — removing it breaks driver payments silently.
    expect(directive('form-action')).toContain('https://banking.idram.am')
    expect(directive('form-action')).not.toMatch(/\*/)
    expect(directive('frame-src')).not.toMatch(/\*/)
  })

  it('leaves gtag in manual init mode, so nothing auto-loads it on /admin', () => {
    // nuxt-gtag's default ("auto") injects the script tag unconditionally on
    // mount, on every route. `plugins/gtag-gate.client.ts` is the only
    // caller of initialize() precisely because this is 'manual' — if this
    // regresses to 'auto' (or is removed), the plugin's admin check becomes
    // decoration: gtag.js loads on /admin regardless of what it decides.
    const config = read('nuxt.config.ts')
    const gtag = config.slice(config.indexOf('gtag: {'), config.indexOf('},', config.indexOf('gtag: {')))
    expect(gtag).toContain("initMode: 'manual'")
  })

  it('does not hardcode the production gtag id in the static config', () => {
    // Same regression class as "does not hardcode any API hostname" above:
    // baking the real id in here would mean every environment building from
    // this file gets production's id unless something DELETES it (staging's
    // actual bug, before this), rather than every environment getting
    // nothing unless `NUXT_PUBLIC_GTAG_ID` explicitly ADDS it. The real id
    // belongs only in ecosystem.config.js and in the constant
    // `shouldLoadGtag()` checks against.
    const config = read('nuxt.config.ts')
    const gtag = config.slice(config.indexOf('gtag: {'), config.indexOf('},', config.indexOf('gtag: {')))
    expect(gtag).not.toContain('G-HEN3RVMTRG')
    expect(gtag).toContain("id: ''")
  })

  it('never adds unsafe-inline to script-src or any unsafe-eval, anywhere', () => {
    // The two escape hatches that would undo the point of the nonce +
    // strict-dynamic setup above — asserted globally since either one
    // appearing in ANY directive weakens the policy the same way.
    const config = read('nuxt.config.ts')
    expect(config).not.toContain('unsafe-eval')
    const scriptSrc = directive('script-src')
    expect(scriptSrc).not.toContain('unsafe-inline')
  })

  it('resolves the origin from the public base URL, not the internal one', () => {
    // internalApiBaseUrl is SSR's loopback address. It is never a browser
    // connection, and publishing it in a response header would leak an
    // internal address for no benefit.
    const plugin = read('server/plugins/csp-api-origin.ts')
    expect(plugin).toContain('public.apiBaseUrl')
    expect(plugin).not.toContain('internalApiBaseUrl')
  })
})
