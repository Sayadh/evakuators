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

/** The overview row, in order — the card component iterates this */
export const ANALYTICS_OVERVIEW_CARDS: AnalyticsCardDefinition[] = [
  {
    id: AnalyticsCard.PageViews,
    label: 'Դիտումներ',
    icon: 'zoom-in',
    source: { kind: 'event', eventType: AnalyticsEventType.PageView },
    hint: 'Քանի անգամ է բացվել ձեր էջը (օրական՝ մեկ այցելու = 1)',
  },
  {
    id: AnalyticsCard.ReferralsSite,
    label: 'Ուղղորդումներ կայքից',
    icon: 'arrow-right',
    source: { kind: 'referrals', source: 'site' },
    hint: 'Պատվերներ, որոնց հաճախորդը զանգել է ձեր քարտից, և մենք դրանք փոխանցել ենք ձեզ',
  },
  {
    id: AnalyticsCard.ReferralsAdmin,
    label: 'Ուղղորդումներ ադմինից',
    icon: 'user',
    source: { kind: 'referrals', source: 'admin' },
    hint: 'Պատվերներ, որոնք ադմինիստրատորը ընտրել և փոխանցել է ձեզ',
  },
]

/* ── Chart ───────────────────────────────────────────────────────────────── */

/**
 * Metrics selectable on the daily chart, in display order.
 *
 * Calls first, and that is not only an order — the chart opens on whichever
 * metric is first here (`ANALYTICS_CHART_DEFAULT_METRIC`). A driver asks one
 * question of this page: did anybody ring me. Views are how many people looked
 * and did not, which is worth knowing second and is a worse number to be shown
 * first, because it is always the bigger one.
 *
 * No Email line, for the same reason there is no Email card — see
 * ANALYTICS_OVERVIEW_CARDS above. On a chart it would be worse than on a card:
 * a flat line at zero across the whole window reads as a measured result.
 */
export const ANALYTICS_CHART_METRICS: { eventType: AnalyticsEventType; label: string }[] = [
  { eventType: AnalyticsEventType.PhoneClick, label: 'Զանգեր' },
  { eventType: AnalyticsEventType.PageView, label: 'Դիտումներ' },
  { eventType: AnalyticsEventType.WhatsAppClick, label: 'WhatsApp' },
  { eventType: AnalyticsEventType.TelegramClick, label: 'Telegram' },
]

/**
 * The tab the chart opens on — the first one, by definition rather than by
 * coincidence. Written as a derivation so the selected tab cannot drift away
 * from the leftmost one the day somebody reorders the list above.
 */
export const ANALYTICS_CHART_DEFAULT_METRIC = ANALYTICS_CHART_METRICS[0].eventType

/** Star values for the rating histogram, high → low (how review UIs read) */
export const ANALYTICS_RATING_VALUES_DESC = [5, 4, 3, 2, 1] as const
