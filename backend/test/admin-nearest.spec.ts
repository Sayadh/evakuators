import { BadRequestException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import {
  AdminNearestService,
  mergePositions,
  rankNearest,
  type AdminNearestItemApi,
} from '../src/live-dispatch/nest/admin-nearest'

const YEREVAN = { latitude: 40.1792, longitude: 44.4991 }

const base = (towTruckId: number, straightLineMeters: number) => ({
  towTruckId,
  latitude: 40.2,
  longitude: 44.5,
  straightLineMeters,
})

describe('mergePositions', () => {
  it('replaces a base parking with the live app position of the same driver', () => {
    const merged = mergePositions(
      [base(1, 9000), base(2, 3000)],
      [{ towTruckId: 1, latitude: 40.18, longitude: 44.5, straightLineMeters: 500, gpsAgeSeconds: 20 }],
      10,
    )
    expect(merged.map((p) => [p.towTruckId, p.straightLineMeters])).toEqual([
      [1, 500],
      [2, 3000],
    ])
    expect(merged[0]?.gpsAgeSeconds).toBe(20)
  })

  it('keeps only the closest `limit`', () => {
    expect(mergePositions([base(1, 3), base(2, 1), base(3, 2)], [], 2).map((p) => p.towTruckId)).toEqual([2, 3])
  })
})

describe('rankNearest', () => {
  const item = (id: number, straightLineMeters: number, durationSeconds?: number): AdminNearestItemApi =>
    ({ driver: { id }, position: 'BASE', straightLineMeters, ...(durationSeconds ? { durationSeconds } : {}) }) as never

  it('puts the shortest drive first, then the unrouted by straight line', () => {
    const ranked = rankNearest([item(1, 1000), item(2, 5000, 900), item(3, 2000, 600), item(4, 500)])
    expect(ranked.map((r) => r.driver.id)).toEqual([3, 2, 4, 1])
  })
})

function build(options: { live?: unknown[]; liveFails?: boolean; quota?: boolean; matrix?: unknown } = {}) {
  const findNearestCandidates = vi.fn(async () => [
    { id: 1, latitude: 40.3, longitude: 44.6, straightLineMeters: 12000 },
    { id: 2, latitude: 40.19, longitude: 44.51, straightLineMeters: 1500 },
  ])
  const holder = {
    runtime: {
      db: {
        query: vi.fn(async () => {
          if (options.liveFails) throw new Error('no such table')
          return options.live ?? []
        }),
      },
      settings: { get: async () => ({}) },
    },
  }
  const byIds = vi.fn(async (ids: number[]) => new Map(ids.map((id) => [id, { id, driverName: `#${id}` }])))
  const consume = vi.fn()
  const matrix = vi.fn(async () => options.matrix ?? null)
  const service = new AdminNearestService(
    holder as never,
    { findNearestCandidates } as never,
    { byIds } as never,
    { matrix } as never,
    { hasRemaining: () => options.quota ?? true, consume } as never,
  )
  return { service, matrix, consume }
}

describe('AdminNearestService.search', () => {
  it('measures an available app driver from their live position', async () => {
    const { service } = build({
      live: [{ towTruckId: 1, d: 300, latitude: 40.18, longitude: 44.5, age: 42 }],
    })
    const result = await service.search(YEREVAN.latitude, YEREVAN.longitude)
    expect(result.items.map((i) => [i.driver.id, i.position, i.straightLineMeters])).toEqual([
      [1, 'APP', 300],
      [2, 'BASE', 1500],
    ])
    expect(result.items[0]?.gpsAgeSeconds).toBe(42)
  })

  it('falls back to base parkings when live positions cannot be read', async () => {
    const { service } = build({ liveFails: true })
    const result = await service.search(YEREVAN.latitude, YEREVAN.longitude)
    expect(result.items.map((i) => i.position)).toEqual(['BASE', 'BASE'])
  })

  it('ranks by road time when the matrix answers', async () => {
    const { service } = build({
      matrix: [
        { meters: 3000, seconds: 300 },
        { meters: 2500, seconds: 600 },
      ],
    })
    const result = await service.search(YEREVAN.latitude, YEREVAN.longitude)
    expect(result.routed).toBe(true)
    expect(result.items.map((i) => [i.driver.id, i.durationSeconds])).toEqual([
      [2, 300],
      [1, 600],
    ])
  })

  it('spends no ORS call once the daily budget is gone', async () => {
    const { service, matrix, consume } = build({ quota: false })
    const result = await service.search(YEREVAN.latitude, YEREVAN.longitude)
    expect(matrix).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()
    expect(result.routed).toBe(false)
  })

  it('refuses a point outside Armenia', async () => {
    const { service } = build()
    await expect(service.search(55.75, 37.61)).rejects.toBeInstanceOf(BadRequestException)
  })
})
