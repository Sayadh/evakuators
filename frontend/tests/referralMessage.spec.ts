import { describe, expect, it } from 'vitest'
import { formatPrice } from '~/utils/formatPrice'
import type { CommissionRule } from '~/types/referral'
import { referralMessage } from '~/utils/referralMessage'

const RULE: CommissionRule = { freeMaxPriceAmd: 0, baseAmd: 1000, baseMaxPriceAmd: 14000, percent: 8, roundAmd: 100, maxAmd: 0, referrerSharePercent: 80 }

describe('referralMessage', () => {
  it('spells out the date, the route, the amount and how the commission was worked out', () => {
    const text = referralMessage({
      createdAt: '2026-12-03T12:35:00.000Z',
      locationName: 'Արաբկիր',
      routeFrom: 'Կոմիտաս 5',
      routeTo: 'Աբովյան',
      orderAmount: 20000,
      commission: 1600,
      commissionPercent: 8,
    }, RULE)
    expect(text.split('\n')).toEqual([
      'Պատվեր Evakuators.am-ից',
      'Ամսաթիվ՝ 03.12.2026, 16:35',
      'Որտեղից՝ Կոմիտաս 5',
      'Ուր՝ Աբովյան',
      `Գումարը՝ ${formatPrice(20000)}`,
      `Միջնորդավճար՝ ${formatPrice(1600)} (8%)`,
    ])
  })

  it('falls back to the place and states the rule while the amount is unknown', () => {
    const text = referralMessage({ locationName: 'Վանաձոր' }, RULE)
    expect(text).toContain('Որտեղից՝ Վանաձոր')
    expect(text).not.toContain('Ուր՝')
    expect(text).toContain(`մինչև ${formatPrice(14000)}`)
    expect(text).toContain('8%')
  })
})

it('leaves out «Որտեղից» when neither a route nor a place is known', () => {
  expect(referralMessage({ routeTo: 'Աբովյան' }, RULE)).not.toContain('Որտեղից')
})

it('calls a commission without a percent fixed', () => {
  const text = referralMessage({ orderAmount: 9000, commission: 1000 }, RULE)
  expect(text).toContain(`Միջնորդավճար՝ ${formatPrice(1000)} (ֆիքսված)`)
})
