import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { referralPlace } from '~/utils/adminDriverFilters'
import * as commission from '~/utils/referralCommission'

const backend = readFileSync(
  fileURLToPath(new URL('../../backend/src/referrals/referral-commission.ts', import.meta.url)),
  'utf8',
)

describe('referralCommission', () => {
  it('is 1 000 ֏ up to 14 000 ֏ and 8% rounded to 100 ֏ above it', () => {
    expect(commission.referralCommission(5000)).toBe(1000)
    expect(commission.referralCommission(14000)).toBe(1000)
    expect(commission.referralCommission(15500)).toBe(1200)
    expect(commission.referralCommission(25000)).toBe(2000)
  })

  it.each([
    'COMMISSION_FLAT_AMD',
    'COMMISSION_FLAT_MAX_ORDER_AMD',
    'COMMISSION_PERCENT',
    'COMMISSION_ROUND_AMD',
  ] as const)('%s matches the backend', (name) => {
    const match = new RegExp(`export const ${name} = ([\\d_]+)`).exec(backend)
    expect(match).not.toBeNull()
    expect(Number(match![1]!.replace(/_/g, ''))).toBe(commission[name])
  })
})

describe('parseOrderAmount', () => {
  it('reads whole drams, with or without separators', () => {
    expect(commission.parseOrderAmount('15000')).toBe(15000)
    expect(commission.parseOrderAmount('15 000')).toBe(15000)
  })

  it('refuses empty, zero and fractional input', () => {
    expect(commission.parseOrderAmount('')).toBeNull()
    expect(commission.parseOrderAmount('0')).toBeNull()
    expect(commission.parseOrderAmount('1500.5')).toBeNull()
  })
})

describe('referralPlace', () => {
  it('needs a region', () => {
    expect(referralPlace('', '')).toBeNull()
  })

  it('files a whole marz or Yerevan as a region', () => {
    expect(referralPlace('lori', '')).toMatchObject({ slug: 'lori', type: 'region' })
    expect(referralPlace('yerevan', '')).toEqual({ slug: 'yerevan', name: 'Երևան', type: 'region' })
  })

  it('files a city, a district and a corridor by their own type', () => {
    expect(referralPlace('lori', 'vanadzor')).toEqual({ slug: 'vanadzor', name: 'Վանաձոր', type: 'city' })
    expect(referralPlace('yerevan', 'arabkir')).toEqual({ slug: 'arabkir', name: 'Արաբկիր', type: 'district' })
  })
})
