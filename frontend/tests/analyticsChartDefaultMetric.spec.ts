import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ANALYTICS_CHART_METRICS, chartMetricsFor } from '~/constants/analytics'
import { AnalyticsEventType } from '~/types/enums'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const chart = readFileSync(`${ROOT}components/analytics/AnalyticsChart.vue`, 'utf8')

describe('the daily chart tabs', () => {
  it('lead with calls, then views', () => {
    expect(ANALYTICS_CHART_METRICS.map((metric) => metric.eventType)).toEqual([
      AnalyticsEventType.PhoneClick,
      AnalyticsEventType.PageView,
    ])
  })

  it('drop calls while the card shows the platform number', () => {
    expect(chartMetricsFor(true)).toEqual(ANALYTICS_CHART_METRICS)
    expect(chartMetricsFor(false).map((metric) => metric.eventType)).toEqual([AnalyticsEventType.PageView])
  })

  it('open on the first tab the driver actually has', () => {
    expect(chart).toContain('ref<AnalyticsEventType>(metrics.value[0].eventType)')
    expect(chart).not.toContain('AnalyticsEventType.PageView')
  })
})
