import { describe, expect, it } from 'vitest'
import { formatPrice } from '~/utils/formatPrice'
import { commissionBasis } from '~/utils/referralCommission'
import { referralMessage } from '~/utils/referralMessage'

describe('referralMessage', () => {
  it('spells out the date, the route, the amount and how the commission was worked out', () => {
    const text = referralMessage({
      createdAt: '2026-12-03T12:35:00.000Z',
      locationName: 'Արաբկիր',
      routeFrom: 'Կոմիտաս 5',
      routeTo: 'Աբովյան',
      orderAmount: 20000,
      commission: 1600,
    })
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
    const text = referralMessage({ locationName: 'Վանաձոր' })
    expect(text).toContain('Որտեղից՝ Վանաձոր')
    expect(text).not.toContain('Ուր՝')
    expect(text).toContain(`մինչև ${formatPrice(14000)}`)
    expect(text).toContain('8%')
  })
})

it('leaves out «Որտեղից» when neither a route nor a place is known', () => {
  expect(referralMessage({ routeTo: 'Աբովյան' })).not.toContain('Որտեղից')
})

describe('commissionBasis', () => {
  it('calls the flat range fixed and names the percent above it', () => {
    expect(commissionBasis(9000)).toBe('ֆիքսված')
    expect(commissionBasis(20000)).toBe('8%')
  })
})
