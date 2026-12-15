import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { referralPlace } from '~/utils/adminDriverFilters'
import * as commission from '~/utils/referralCommission'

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

describe('the referral list amount field', () => {
  it('is a text input, because v-model on type="number" hands parseOrderAmount a number', () => {
    const row = readFileSync(fileURLToPath(new URL('../components/admin/ReferralRow.vue', import.meta.url)), 'utf8')
    const input = row.match(/<input[^>]*v-model="amount"[^>]*>/)?.[0] ?? ''
    expect(input).toContain('type="text"')
    expect(input).not.toContain('type="number"')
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
