import { describe, expect, it } from 'vitest'
import { ANALYTICS_OVERVIEW_CARDS } from '~/constants/analytics'
import type { AnalyticsOverview } from '~/types/analytics'
import { AnalyticsCard, AnalyticsEventType } from '~/types/enums'
import { cardAllTimeValue, cardPeriodValue } from '~/utils/analyticsCardValues'

const zeroTotals = {
  [AnalyticsEventType.PageView]: 0,
  [AnalyticsEventType.PhoneClick]: 0,
  [AnalyticsEventType.WhatsAppClick]: 0,
  [AnalyticsEventType.TelegramClick]: 0,
  [AnalyticsEventType.EmailClick]: 0,
}

function overview(patch: Partial<AnalyticsOverview> = {}): AnalyticsOverview {
  return {
    range: { period: 'LAST_30_DAYS', from: '2026-08-18', to: '2026-09-16', days: 30 },
    totals: { ...zeroTotals, [AnalyticsEventType.PageView]: 12 },
    allTimeTotals: { ...zeroTotals, [AnalyticsEventType.PageView]: 300 },
    reviews: { confirmed: 0, pending: 0, total: 0 },
    ratings: { confirmed: 0, pending: 0, confirmedAverage: null, pendingAverage: null },
    referrals: { site: { period: 2, allTime: 9 }, admin: { period: 5, allTime: 40 } },
    ...patch,
  } as AnalyticsOverview
}

const card = (id: AnalyticsCard) => ANALYTICS_OVERVIEW_CARDS.find((item) => item.id === id)!

describe('overview cards', () => {
  it('are views, referrals from the site and referrals from the admin — in that order', () => {
    expect(ANALYTICS_OVERVIEW_CARDS.map((item) => item.id)).toEqual([
      AnalyticsCard.PageViews,
      AnalyticsCard.ReferralsSite,
      AnalyticsCard.ReferralsAdmin,
    ])
  })

  it('read views from totals and allTimeTotals', () => {
    expect(cardPeriodValue(card(AnalyticsCard.PageViews), overview())).toBe(12)
    expect(cardAllTimeValue(card(AnalyticsCard.PageViews), overview())).toBe(300)
  })

  it('read each referral source from its own counters', () => {
    expect(cardPeriodValue(card(AnalyticsCard.ReferralsSite), overview())).toBe(2)
    expect(cardAllTimeValue(card(AnalyticsCard.ReferralsSite), overview())).toBe(9)
    expect(cardPeriodValue(card(AnalyticsCard.ReferralsAdmin), overview())).toBe(5)
    expect(cardAllTimeValue(card(AnalyticsCard.ReferralsAdmin), overview())).toBe(40)
  })

  it('read 0, not a crash, from an API that predates the referral counters', () => {
    const old = overview({ referrals: undefined })
    expect(cardPeriodValue(card(AnalyticsCard.ReferralsSite), old)).toBe(0)
    expect(cardAllTimeValue(card(AnalyticsCard.ReferralsAdmin), old)).toBe(0)
  })

  it('state the daily-dedup rule only on the view counter — referrals are jobs', () => {
    expect(card(AnalyticsCard.PageViews).hint).toContain('օրական՝ մեկ այցելու = 1')
    expect(card(AnalyticsCard.ReferralsSite).hint).not.toContain('օրական')
    expect(card(AnalyticsCard.ReferralsAdmin).hint).not.toContain('օրական')
  })
})
