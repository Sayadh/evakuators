import { describe, expect, it } from 'vitest'
import { formatLocalPhone } from '~/utils/formatPhone'

describe('formatLocalPhone', () => {
  it('writes a stored Armenian number the way people dial it', () => {
    expect(formatLocalPhone('+37499500015')).toBe('099 50 00 15')
    expect(formatLocalPhone('+374 77 13 54 66')).toBe('077 13 54 66')
  })

  it('leaves anything else as it was', () => {
    expect(formatLocalPhone('+79161234567')).toBe('+79161234567')
  })
})
