/**
 * The routing provider's own numbers — the daily budget and the call timeout.
 *
 * Their own file because live dispatch draws on the same key: the shares below
 * have to add up to one quota.
 */

/**
 * Real daily cap on the OpenRouteService key this deployment actually uses.
 *
 * ## Why this exists, and why it replaced a per-IP ceiling
 *
 * An earlier version of this file capped searches per IP address (40/day) as
 * an abuse ceiling. That was the wrong quantity to protect: the thing that
 * can actually run out is the ONE shared daily budget the whole platform
 * draws from, and a per-IP number set low enough to matter (40) still lets a
 * modest handful of distinct addresses — 13 of them, doing nothing unusual —
 * collectively exceed it, while a per-IP number set high enough not to matter
 * protects nothing. The budget that needs a cap is global, so it is now
 * counted directly instead of proxied through IPs.
 *
 * 500 is this deployment's actual key, confirmed against the ORS account —
 * not the 2,500/day sometimes advertised for the free tier in general; keys
 * and tiers vary, and this number is the one that is real for this platform.
 */
export const ROUTE_ORS_DAILY_QUOTA = 500

/**
 * Headroom subtracted from the raw quota before the app calls it "no budget
 * left for today". Traffic is not perfectly even across a day, and the last
 * few calls of the quota are worth more as a buffer against a burst than as a
 * few extra visitors getting a road distance instead of a straight line.
 */
export const ROUTE_ORS_DAILY_SAFETY_MARGIN = 20

/**
 * How the ONE key's daily quota is split: visitors' `/evakuator` searches get
 * 50, the admin side gets the rest minus the margin. The admin share covers
 * the /admin/nearest search and, when it routes through ORS, automatic order
 * dispatch — which takes a fixed slice of it (`dispatchDailyShare`).
 * Visitors and the admin search are counted by `RouteQuotaService`; dispatch
 * in the database by `GuardedRouting.dailyRequestBudget`. The shares add up
 * to at most the quota — `test/route-quota.spec.ts` asserts it.
 */
export const ROUTE_ORS_SITE_DAILY_SHARE = 50
export const ROUTE_ORS_ADMIN_DAILY_SHARE = ROUTE_ORS_DAILY_QUOTA - ROUTE_ORS_SITE_DAILY_SHARE - ROUTE_ORS_DAILY_SAFETY_MARGIN
/** Dispatch's slice of the admin share when `DISPATCH_ROUTING_PROVIDER=ors` and no explicit budget is set */
export const ROUTE_ORS_DISPATCH_DAILY_SHARE = 200

/** ORS requests per day automatic dispatch may make — 0 when it routes through another provider */
export function dispatchDailyShare(env: NodeJS.ProcessEnv = process.env): number {
  if ((env.DISPATCH_ROUTING_PROVIDER ?? 'fake') !== 'ors') return 0
  const explicit = Number(env.DISPATCH_ROUTING_DAILY_REQUESTS)
  return env.DISPATCH_ROUTING_DAILY_REQUESTS && Number.isFinite(explicit) ? explicit : ROUTE_ORS_DISPATCH_DAILY_SHARE
}

/** What is left of the admin share for the /admin/nearest search */
export function adminSearchDailyShare(env: NodeJS.ProcessEnv = process.env): number {
  return Math.max(0, ROUTE_ORS_ADMIN_DAILY_SHARE - dispatchDailyShare(env))
}

/**
 * Where OpenRouteService answers. The old host, api.openrouteservice.org, has
 * returned 410 Gone since 2026-11-24; the same keys work on the new one.
 */
export const ORS_BASE_URL = 'https://api.heigit.org/openrouteservice'
const RETIRED_ORS_BASE_URL = 'https://api.openrouteservice.org'

/**
 * The configured base URL, without a trailing slash. The retired host is read
 * as the new one: it was the documented value, so servers have it written in
 * their .env, and it can only ever answer 410.
 */
export function orsBaseUrl(configured: string | undefined): string {
  const url = (configured || ORS_BASE_URL).replace(/\/+$/, '')
  return url === RETIRED_ORS_BASE_URL ? ORS_BASE_URL : url
}

/** Timeout for the matrix call — past this the straight-line fallback is better than waiting */
export const ROUTE_MATRIX_TIMEOUT_MS = 4000
