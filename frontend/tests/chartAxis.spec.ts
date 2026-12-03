import { describe, expect, it } from 'vitest'
import { countAxisTop } from '~/utils/chartAxis'

describe('countAxisTop', () => {
  it.each([
    [0, 2],
    [1, 2],
    [2, 2],
    [3, 4],
    [4, 4],
    [5, 10],
    [10, 10],
    [11, 20],
    [37, 40],
    [41, 100],
    [999, 1000],
  ])('max %i → top %i', (max, top) => {
    expect(countAxisTop(max)).toBe(top)
  })

  it('gives three distinct integer labels and fits the tallest bar', () => {
    for (let max = 0; max <= 5000; max++) {
      const top = countAxisTop(max)
      expect(top).toBeGreaterThanOrEqual(max)
      expect(Number.isInteger(top / 2)).toBe(true)
      expect(top / 2).toBeGreaterThan(0)
    }
  })
})
