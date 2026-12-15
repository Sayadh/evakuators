import type { IconName } from '~/components/common/AppIcon.vue'
import { AnalyticsCard, AnalyticsEventType, AnalyticsPeriod } from '~/types/enums'
import type { SelectOption } from '~/types/common'

/**
 * Analytics labels, card definitions and visitor-id storage settings.
 *
 * Per the project's core architectural decision (see CLAUDE.md), every
 * human-readable Armenian label lives in the frontend — the backend returns
 * bare `AnalyticsEventType` keys and numbers and knows nothing about how a card
 * is titled or ordered. That is also why the DashboardCard definition is here
 * and not in the NestJS module: it is presentation, not data.
 */

/* ── Visitor identity ────────────────────────────────────────────────────── */

/**
 * First-party cookie holding the anonymous visitor id.
 *
 * Written by the browser only (the backend never sets or reads a cookie — the
 * id travels in the request body), so there is exactly one writer and no
 * SSR/Set-Cookie interaction to reason about.
 */
export const VISITOR_ID_COOKIE_NAME = 'ev_visitor_id'

/**
 * Mirror of the same id in localStorage. Both are written, either is accepted.
 *
 * Not redundancy for its own sake: the two are cleared by different user
 * actions and different browser policies (Safari's ITP caps script-written
 * cookie lifetime at 7 days, while "clear site data" wipes localStorage but
 * some privacy tools only prune cookies). Keeping both means a returning
 * visitor is far less likely to be miscounted as new — and when both are gone,
 * they legitimately *are* a new visitor, which is the documented behaviour.
 */
export const VISITOR_ID_STORAGE_KEY = 'evakuators:visitor-id'

/** ~2 years. The id is a random opaque value tied to nothing else. */
export const VISITOR_ID_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 730

/* ── Periods ─────────────────────────────────────────────────────────────── */

export const ANALYTICS_PERIOD_LABELS: Record<AnalyticsPeriod, string> = {
  [AnalyticsPeriod.Today]: 'Այսօր',
  [AnalyticsPeriod.Last7Days]: 'Վերջին 7 օրը',
  [AnalyticsPeriod.Last30Days]: 'Վերջին 30 օրը',
  [AnalyticsPeriod.Last90Days]: 'Վերջին 90 օրը',
}

/**
 * The driver-facing dashboard's own period switcher (`AnalyticsDashboard.vue`)
 * — an explicit, curated list rather than `Object.values(AnalyticsPeriod)`, on
 * purpose: `Today` exists in the enum only for the admin's site-wide panel
 * (`SiteAnalyticsPanel.vue`, which keeps its own separate options array), and
 * deriving this list from every enum value would hand it to every driver's
 * dashboard the moment it was added anywhere.
 */
export const ANALYTICS_PERIOD_OPTIONS: SelectOption[] = [
  AnalyticsPeriod.Last7Days,
  AnalyticsPeriod.Last30Days,
  AnalyticsPeriod.Last90Days,
].map((period) => ({ value: period, label: ANALYTICS_PERIOD_LABELS[period] }))

export const ANALYTICS_DEFAULT_PERIOD = AnalyticsPeriod.Last30Days

/* ── Overview cards ──────────────────────────────────────────────────────── */

/** Where a card's two numbers come from */
export type AnalyticsCardSource =
  /** A per-event counter out of `totals`/`allTimeTotals`, deduplicated daily */
  | { kind: 'event'; eventType: AnalyticsEventType }
  /** Jobs referred to the driver — counted per job, not per visitor */
  | { kind: 'referrals'; source: 'site' | 'admin' }

export interface AnalyticsCardDefinition {
  id: AnalyticsCard
  label: string
  icon: IconName
  source: AnalyticsCardSource
  /** One-line explanation shown under the number, so the metric can't be misread */
  hint: string
}

const PAGE_VIEWS_CARD: AnalyticsCardDefinition = {
  id: AnalyticsCard.PageViews,
  label: 'Դիտումներ',
  icon: 'zoom-in',
  source: { kind: 'event', eventType: AnalyticsEventType.PageView },
  hint: 'Քանի անգամ է բացվել ձեր էջը (օրական՝ մեկ այցելու = 1)',
}

/**
 * Presses of «Զանգահարել» on the driver's card, from a phone (a desktop `tel:`
 * press is never counted — backend contact-device.ts). The hint says "pressed",
 * never "called": we see the dialer open, not the call.
 */
const PHONE_CLICKS_CARD: AnalyticsCardDefinition = {
  id: AnalyticsCard.PhoneClicks,
  label: 'Զանգեր',
  icon: 'phone',
  source: { kind: 'event', eventType: AnalyticsEventType.PhoneClick },
  hint: 'Քանի այցելու է հեռախոսից սեղմել «Զանգահարել» ձեր քարտում (օրական՝ մեկ այցելու = 1)',
}

const REFERRALS_SITE_CARD: AnalyticsCardDefinition = {
  id: AnalyticsCard.ReferralsSite,
  label: 'Պատվերներ կայքից',
  icon: 'arrow-right',
  source: { kind: 'referrals', source: 'site' },
  hint: 'Պատվերներ, որոնց հաճախորդը զանգել է ձեր քարտից, և մենք դրանք փոխանցել ենք ձեզ',
}

const REFERRALS_ADMIN_CARD: AnalyticsCardDefinition = {
  id: AnalyticsCard.ReferralsAdmin,
  label: 'Պատվերներ ադմինից',
  icon: 'user',
  source: { kind: 'referrals', source: 'admin' },
  hint: 'Պատվերներ, որոնք ադմինիստրատորը ընտրել և փոխանցել է ձեզ',
}

/**
 * The overview row for one driver, in order — the card component iterates it.
 *
 * The second card answers "how did customers from my card reach me", and that
 * depends on whose number the card shows (2026-12-15):
 *
 * - **own number (paid)** → «Զանգեր»: the customer rang the driver directly,
 *   so the press count IS their calls, and «Պատվերներ կայքից» would always
 *   be 0 — nobody went through us.
 * - **platform number (unpaid)** → «Պատվերներ կայքից»: every call reached the
 *   operator, so a press count would be calls the driver never got; what
 *   reaches them is the jobs we passed on.
 *
 * Same rule, same flag as the chart's «Զանգեր» tab (`chartMetricsFor`), so
 * the cards and the chart never disagree about whether calls are theirs.
 */
export function overviewCardsFor(contactVisible: boolean): AnalyticsCardDefinition[] {
  return [PAGE_VIEWS_CARD, contactVisible ? PHONE_CLICKS_CARD : REFERRALS_SITE_CARD, REFERRALS_ADMIN_CARD]
}

/** Every card any driver can see — for tests and guards over the whole set */
export const ALL_ANALYTICS_OVERVIEW_CARDS: AnalyticsCardDefinition[] = [
  PAGE_VIEWS_CARD,
  PHONE_CLICKS_CARD,
  REFERRALS_SITE_CARD,
  REFERRALS_ADMIN_CARD,
]

/* ── Chart ───────────────────────────────────────────────────────────────── */

/**
 * Metrics selectable on the daily chart, in display order.
 *
 * Calls first: the chart opens on the first tab, and a driver asks this page
 * one question — did anybody ring me.
 */
export const ANALYTICS_CHART_METRICS: { eventType: AnalyticsEventType; label: string }[] = [
  { eventType: AnalyticsEventType.PhoneClick, label: 'Զանգեր' },
  { eventType: AnalyticsEventType.PageView, label: 'Դիտումներ' },
]

/**
 * The tabs for one driver. Calls are dropped while their card shows the
 * platform number: those calls reached the operator, not them.
 */
export function chartMetricsFor(contactVisible: boolean): typeof ANALYTICS_CHART_METRICS {
  return contactVisible
    ? ANALYTICS_CHART_METRICS
    : ANALYTICS_CHART_METRICS.filter((metric) => metric.eventType !== AnalyticsEventType.PhoneClick)
}

/** Star values for the rating histogram, high → low (how review UIs read) */
export const ANALYTICS_RATING_VALUES_DESC = [5, 4, 3, 2, 1] as const
