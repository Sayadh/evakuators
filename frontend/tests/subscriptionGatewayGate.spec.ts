import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Nothing about paying is shown to a driver until the backend can take a
 * payment (`paymentsEnabled`). Paying is optional and never restricts the
 * dashboard: there is no lock gate and no reminder.
 */

const DASHBOARD = fileURLToPath(new URL('../pages/dashboard.vue', import.meta.url))
const PAYMENTS = fileURLToPath(new URL('../components/dashboard/SubscriptionPayments.vue', import.meta.url))

function source(): string {
  return readFileSync(DASHBOARD, 'utf8')
}

describe('dashboard payments', () => {
  it('renders the «Վճարումներ» section only when the gateway is configured', () => {
    expect(source()).toMatch(
      /<details\s+v-if="subscription\?\.paymentsEnabled"\s+class="dashboard-section dashboard-section--payments"/,
    )
  })

  it('has no lock gate and no payment reminder', () => {
    expect(source()).not.toContain('dashboard-payment-gate')
    expect(source()).not.toContain('paymentReminderOpen')
  })

  it('lets a driver pay at any time — the new month is added on top', () => {
    expect(readFileSync(PAYMENTS, 'utf8')).toContain(':disabled="submittingPlan !== null"')
  })
})

describe('CSP form-action', () => {
  const NUXT_CONFIG = fileURLToPath(new URL('../nuxt.config.ts', import.meta.url))

  it("allows Idram's payment host as well as 'self'", () => {
    const config = readFileSync(NUXT_CONFIG, 'utf8')
    // The directive's own list, not the exact line: other hosts may join it
    // (the Meta Pixel's www.facebook.com, 2026-11), but these two must stay.
    const directive = config.match(/'form-action':\s*\[([^\]]*)\]/)
    expect(directive).not.toBeNull()
    expect(directive![1]).toContain(`"'self'"`)
    expect(directive![1]).toContain("'https://banking.idram.am'")
    expect(directive![1]).not.toMatch(/\*/)
  })

  it('keeps the host in step with the backend constant', () => {
    // IDRAM_PAYMENT_URL is where the form actually posts; the CSP entry is its
    // origin. If one moves without the other, payments stop.
    const constants = readFileSync(
      fileURLToPath(new URL('../../backend/src/idram/idram.constants.ts', import.meta.url)),
      'utf8',
    )
    const match = constants.match(/IDRAM_PAYMENT_URL = '([^']+)'/)
    expect(match).not.toBeNull()
    const origin = new URL(match![1]).origin
    expect(readFileSync(NUXT_CONFIG, 'utf8')).toContain(`'${origin}'`)
  })
})

/**
 * The driver's pages branch on a token in localStorage that the server cannot
 * see, so SSR renders one branch and the client — with `initStores.client.ts`
 * having restored the session BEFORE hydration — wants another. Vue
 * force-patches the difference.
 *
 * On `/admin` that shows as the documented "flashes to login, then opens".
 * On `/dashboard` it is worse, because the branches are structurally different
 * (a skeleton, a card-shaped gate, or the full form): the patch can leave the
 * header and a gate drawn over one another. Intermittent, because which read
 * resolves first decides it.
 */
describe('driver pages are client-rendered', () => {
  const CONFIG = fileURLToPath(new URL('../nuxt.config.ts', import.meta.url))

  it('disables SSR for the dashboard and the payment result pages', () => {
    const config = readFileSync(CONFIG, 'utf8')
    expect(config).toContain("'/dashboard': { ssr: false }")
    expect(config).toContain("'/payment/**': { ssr: false }")
  })
})
