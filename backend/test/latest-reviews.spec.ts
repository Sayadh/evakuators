import { describe, expect, it, vi } from 'vitest'
import { ReviewsService } from '../src/reviews/reviews.service'
import type { ReviewsRepository } from '../src/reviews/reviews.repository'

const CREATED = new Date('2026-11-20T10:00:00.000Z')

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    towTruckId: 7,
    authorName: 'Արամ',
    rating: 5,
    text: 'Արագ եկավ',
    cityName: null,
    isApproved: true,
    createdAt: CREATED,
    towTruck: { slug: 'aram-evakuator', driverName: 'Արամ Պ.' },
    ...overrides,
  }
}

function serviceWith(rows: unknown[]) {
  const findLatestApproved = vi.fn().mockResolvedValue(rows)
  const service = new ReviewsService({ findLatestApproved } as unknown as ReviewsRepository)
  return { service, findLatestApproved }
}

describe('homepage latest reviews', () => {
  it('returns the review plus the driver it links to', async () => {
    const { service } = serviceWith([row()])

    const [review] = await service.listLatest(3)

    expect(review).toEqual({
      id: 5,
      authorName: 'Արամ',
      rating: 5,
      text: 'Արագ եկավ',
      cityName: undefined,
      date: CREATED.toISOString(),
      towTruck: { slug: 'aram-evakuator', driverName: 'Արամ Պ.' },
    })
    // No moderation state or internal id leaks to a public endpoint
    expect(review).not.toHaveProperty('isApproved')
    expect(review).not.toHaveProperty('towTruckId')
  })

  it.each([
    [3, 3],
    [100, 6],
    [0, 1],
    [-5, 1],
  ])('caps limit %i to %i', async (asked, sent) => {
    const { service, findLatestApproved } = serviceWith([])

    await service.listLatest(asked)

    expect(findLatestApproved).toHaveBeenCalledWith(sent)
  })
})
