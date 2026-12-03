import type { AnalyticsCardDefinition } from '~/constants/analytics'
import type { AnalyticsOverview } from '~/types/analytics'

export function cardPeriodValue(card: AnalyticsCardDefinition, overview: AnalyticsOverview): number {
  switch (card.source.kind) {
    case 'event':
      return overview.totals[card.source.eventType]
    case 'referrals':
      return overview.referrals?.[card.source.source].period ?? 0
  }
}

export function cardAllTimeValue(card: AnalyticsCardDefinition, overview: AnalyticsOverview): number {
  switch (card.source.kind) {
    case 'event':
      return overview.allTimeTotals[card.source.eventType]
    case 'referrals':
      return overview.referrals?.[card.source.source].allTime ?? 0
  }
}
