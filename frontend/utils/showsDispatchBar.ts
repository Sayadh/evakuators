/**
 * Whether the mobile sticky «Զանգահարել մեզ» bar belongs on this path.
 *
 * ## Why a predicate and not a `<DispatchCallCta variant="bar">` per page
 *
 * The bar is rendered once, in `layouts/default.vue`, so the rule for where it
 * appears is stated once too. Dropped into each page's template instead, the
 * rule would exist only as the set of files somebody remembered to edit — and
 * the failure mode is silent in the worst direction: a page that grows a
 * listing later simply never gets the bar, and nobody notices a button that
 * isn't there.
 *
 * Pure, so it has a direct test rather than only being reachable by mounting a
 * layout — same reasoning as `isAdminRoute`.
 *
 */
/**
 * `/ru/...` and `/en/...` are the same pages (i18n `prefix_except_default`).
 * Matched on the unprefixed path, or the Russian and English pages — the ones
 * landed on from ads — would silently have no button at all.
 */
const LOCALE_PREFIX = /^\/(ru|en)(?=\/|$)/

/**
 * Since 2026-12-15 (one design for the whole site, owner's call) the button is
 * on EVERY visitor page, phones only — so this is a short list of where it is
 * NOT, each for a reason:
 *
 * - `/tow-trucks/*` — the driver profile has its own sticky bar with THAT
 *   driver's number; the operator's pinned over it would compete with the
 *   driver who paid to be on that page.
 * - the operator's and the drivers' own pages — a button for calling ourselves.
 */
const NEVER_PREFIXES = ['/tow-trucks', '/admin', '/dashboard', '/driver-app', '/payment', '/login', '/register']

export function showsDispatchBar(path: string): boolean {
  // Trailing slash is not a different page; Nuxt will serve both.
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
  const normalized = trimmed.replace(LOCALE_PREFIX, '') || '/'
  return !NEVER_PREFIXES.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`))
}
