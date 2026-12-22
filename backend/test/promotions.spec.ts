import 'reflect-metadata'
import { describe, expect, it, vi } from 'vitest'
import { PromotionsService } from '../src/promotions/promotions.service'
import { PROMOTION_BUMPS_PER_DAY } from '../src/promotions/promotion-pricing'
import type { SubscriptionsRepository } from '../src/subscriptions/subscriptions.repository'
import type { TowTrucksRepository } from '../src/tow-trucks/tow-trucks.repository'
import type { IdramService } from '../src/idram/idram.service'

/**
 * Buying and refreshing a placement.
 *
 * The three rules are the subject, and all three are enforced on the WRITE as
 * well as the read — the status call is what the page renders from, not what
 * the server trusts:
 *
 *   a deactivated listing has no block at all;
 *   a placement is sold on its own — no subscription is ever read (2026-12-19);
 *   nothing runs past 30 days from now.
 *
 * The third is the one with arithmetic in it, so it gets the most cases.
 * `paidThrough` stays as an option only to prove it changes nothing.
 */
const NOW = new Date('2026-10-13T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000

function build(options: {
  isActive?: boolean
  featuredUntil?: Date | null
  areaFeaturedUntil?: Date | null
  featuredAt?: Date | null
  isFeatured?: boolean
  paidThrough?: Date | null
  bumpDay?: string | null
  bumpCount?: number
  refreshed?: boolean
  scope?: 'HOME' | 'AREA'
  vehicleType?: string
  worksOnCommission?: boolean
  noBasePlace?: boolean
  someoneAhead?: boolean
} = {}) {
  const truck = {
    id: 7,
    isActive: options.isActive ?? true,
    isFeatured: options.isFeatured ?? options.featuredUntil !== undefined,
    featuredAt: options.featuredAt ?? null,
    featuredUntil: options.featuredUntil ?? null,
    areaFeaturedUntil: options.areaFeaturedUntil ?? null,
    promotionBumpDay: options.bumpDay ?? null,
    promotionBumpCount: options.bumpCount ?? 0,
    vehicleType: options.vehicleType ?? 'flatbed',
    worksOnCommission: options.worksOnCommission ?? true,
    citySlug: options.noBasePlace ? null : 'abovyan',
    districtSlug: null,
    locationName: 'Աբովյան',
    serviceAreas: [],
  }

  const createPromotion = vi.fn(async (towTruckId: number, data: { days: number; amount: number }) => ({
    id: 99,
    towTruckId,
    promotionDays: data.days,
    amount: data.amount,
    status: 'PENDING',
    createdAt: NOW,
  }))
  const confirmPromotion = vi.fn(async () => ({ id: 99 }))
  const refreshPromotion = vi.fn(async () => options.refreshed ?? true)
  const isAnyonePromotedAhead = vi.fn(async () => options.someoneAhead ?? false)
  const extendPromotion = vi.fn(async () => undefined)

  const service = new PromotionsService(
    {
      findById: vi.fn(async () => truck),
      isAnyonePromotedAhead,
      refreshPromotion,
      extendPromotion,
    } as unknown as TowTrucksRepository,
    {
      // Asked only to learn whether a by-payment-only driver is on the site at
      // all; for everyone else a placement never reads the subscription
      findCoverage: vi.fn(async () => {
        if (options.worksOnCommission !== false) throw new Error('a promotion must not read the subscription')
        return new Map([[7, { paidThrough: options.paidThrough ?? null }]])
      }),
      createPromotion,
      confirmPromotion,
      findOwnPromotions: vi.fn(async () => [
        {
          id: 12,
          kind: 'PROMOTION',
          promotionScope: 'AREA',
          promotionDays: 7,
          amount: 4500,
          currency: 'AMD',
          status: 'PAID',
          createdAt: NOW,
        },
      ]),
      findById: vi.fn(async () => ({
        id: 99,
        towTruckId: 7,
        kind: 'PROMOTION',
        promotionDays: 5,
        promotionScope: options.scope ?? 'HOME',
        amount: 2000,
        currency: 'AMD',
      })),
    } as unknown as SubscriptionsRepository,
    { paymentForm: vi.fn(() => ({ action: 'https://idram' })) } as unknown as IdramService,
  )

  return { service, createPromotion, confirmPromotion, refreshPromotion, isAnyonePromotedAhead }
}

const inDays = (days: number) => new Date(NOW.getTime() + days * DAY)

describe('the promotion block’s three rules', () => {
  it('shows nothing at all to a deactivated listing', async () => {
    // Not disabled — absent. The driver is off the site; selling them a
    // position on it would be taking money for something nobody can see.
    const { service } = build({ isActive: false, paidThrough: inDays(30) })

    const status = await service.getStatus(7, NOW)

    expect(status.visible).toBe(false)
    expect(status.blockedReason).toBe('inactive')
    expect(status.maxDays).toBe(0)
  })

  it('sells to a driver with no subscription at all — the two products are independent', async () => {
    const { service } = build({ paidThrough: null })

    const status = await service.getStatus(7, NOW)

    expect(status.visible).toBe(true)
    expect(status.blockedReason).toBeUndefined()
    expect(status.maxDays).toBe(30)
    expect(status.area.maxDays).toBe(30)
  })

  it('sells nothing to a by-payment-only driver the site is hiding, and says why', async () => {
    const { service, createPromotion } = build({ worksOnCommission: false, paidThrough: inDays(-1) })

    const status = await service.getStatus(7, NOW)
    expect(status).toMatchObject({ visible: true, blockedReason: 'hidden', maxDays: 0 })
    expect(status.area.maxDays).toBe(0)
    await expect(service.createPayment(7, 1, 'AREA', NOW)).rejects.toThrow(/չի երևում/)
    expect(createPromotion).not.toHaveBeenCalled()
  })

  it('sells to a by-payment-only driver while the site shows him', async () => {
    const { service } = build({ worksOnCommission: false, paidThrough: inDays(5) })
    expect(await service.getStatus(7, NOW)).toMatchObject({ maxDays: 30 })
  })

  it('a short subscription no longer caps the placement', async () => {
    const { service } = build({ paidThrough: inDays(9) })
    expect((await service.getStatus(7, NOW)).maxDays).toBe(30)
  })

  it('never offers more than thirty days ahead', async () => {
    const { service } = build({ paidThrough: inDays(400) })
    expect((await service.getStatus(7, NOW)).maxDays).toBe(30)
  })

  it('measures from the end of a placement already running', async () => {
    // A driver with a week left is buying the three weeks up to the horizon —
    // extending, not starting over.
    const { service } = build({ featuredUntil: inDays(7) })
    expect((await service.getStatus(7, NOW)).maxDays).toBe(23)
  })

  it('offers nothing once what is bought already reaches thirty days ahead', async () => {
    const { service } = build({ featuredUntil: inDays(30) })
    expect((await service.getStatus(7, NOW)).maxDays).toBe(0)
  })
})

describe('buying a placement', () => {
  it('refuses more days than are left before the horizon, by name', async () => {
    // Named rather than clamped: a driver who asked for thirty days and was
    // quietly sold nine would find out from their receipt.
    const { service, createPromotion } = build({ featuredUntil: inDays(21) })

    await expect(service.createPayment(7, 30, 'HOME', NOW)).rejects.toThrow(/9 օր/)
    expect(createPromotion).not.toHaveBeenCalled()
  })

  it('refuses a deactivated listing, but sells to a driver without a subscription', async () => {
    const off = build({ isActive: false })
    await expect(off.service.createPayment(7, 1, 'HOME', NOW)).rejects.toThrow()

    const unpaid = build({ paidThrough: null })
    await expect(unpaid.service.createPayment(7, 1, 'HOME', NOW)).resolves.toMatchObject({ days: 1 })
    expect(unpaid.createPromotion).toHaveBeenCalled()
  })

  it('prices the order from the ladder, never from the request', async () => {
    const { service, createPromotion } = build({ paidThrough: inDays(30) })

    const created = await service.createPayment(7, 17, 'HOME', NOW)

    expect(created.amount).toBe(4_550)
    expect(createPromotion).toHaveBeenCalledWith(7, {
      days: 17,
      scope: 'HOME',
      amount: 4_550,
      currency: 'AMD',
    })
  })

  it('creates the row before handing the driver to the gateway', async () => {
    // The provider's first callback asks whether this bill is a real order.
    // Without the row there would be nothing to answer with.
    const { service } = build({ paidThrough: inDays(30) })
    const created = await service.createPayment(7, 3, 'HOME', NOW)

    expect(created.id).toBe(99)
    expect(created.gateway).toBeDefined()
  })
})

describe('confirming a placement payment', () => {
  it('grants the days the row says, not the days the callback says', async () => {
    const { service, confirmPromotion } = build()

    await expect(
      service.confirmPayment(99, { provider: 'IDRAM', transactionId: 't1' }, NOW),
    ).resolves.toBe(true)

    expect(confirmPromotion).toHaveBeenCalledWith(99, 7, { days: 5, scope: 'HOME' }, NOW, {
      provider: 'IDRAM',
      transactionId: 't1',
    })
  })

  it('reports nothing-to-do when the repository found it already confirmed', async () => {
    // A gateway retries a callback it did not hear OK from. The second attempt
    // must add no days — and must not look like a failure either.
    const { service } = build()
    const confirmed = await service.confirmPayment(99, undefined, NOW)
    expect(confirmed).toBe(true)
  })
})

describe('refreshing', () => {
  it('returns the fresh status when a refresh was spent', async () => {
    const { service } = build({
      paidThrough: inDays(30),
      featuredUntil: inDays(5),
      refreshed: true,
    })

    const status = await service.refresh(7, NOW)

    expect(status.refreshesPerDay).toBe(PROMOTION_BUMPS_PER_DAY)
    expect(status.activeUntil).toBeDefined()
  })

  it('says the allowance is spent rather than failing silently', async () => {
    // The UPDATE is the check AND the spend, so "no rows changed" is all the
    // database says. Turning that into a sentence is this method's other job.
    const { service } = build({
      paidThrough: inDays(30),
      featuredUntil: inDays(5),
      refreshed: false,
    })

    await expect(service.refresh(7, NOW)).rejects.toThrow(/թարմացումներ/)
  })

  it('says there is no placement when there is none', async () => {
    const { service } = build({ paidThrough: inDays(30), refreshed: false })
    await expect(service.refresh(7, NOW)).rejects.toThrow(/Ակտիվ առաջխաղացում/)
  })

  it('counts a stored day that is not today as nothing spent', async () => {
    const { service } = build({
      paidThrough: inDays(30),
      featuredUntil: inDays(5),
      bumpDay: '2026-10-12',
      bumpCount: PROMOTION_BUMPS_PER_DAY,
    })

    expect((await service.getStatus(7, NOW)).refreshesLeft).toBe(PROMOTION_BUMPS_PER_DAY)
  })

  it('offers no refreshes at all when no placement is running', async () => {
    const { service } = build({ paidThrough: inDays(30) })
    expect((await service.getStatus(7, NOW)).refreshesLeft).toBe(0)
  })
})

describe('the «Ամբողջ սպասարկման տարածքում» product', () => {
  it('prices from its own, dearer ladder', async () => {
    const { service, createPromotion } = build({ paidThrough: inDays(30) })

    const created = await service.createPayment(7, 30, 'AREA', NOW)

    expect(created.amount).toBe(11_000)
    expect(created.scope).toBe('AREA')
    expect(createPromotion).toHaveBeenCalledWith(7, {
      days: 30,
      scope: 'AREA',
      amount: 11_000,
      currency: 'AMD',
    })
  })

  it('is bounded by the horizon like the home product', async () => {
    const { service, createPromotion } = build({ areaFeaturedUntil: inDays(21) })
    await expect(service.createPayment(7, 10, 'AREA', NOW)).rejects.toThrow(/9 օր/)
    expect(createPromotion).not.toHaveBeenCalled()
  })

  it('measures from the end of its own running window', async () => {
    const { service } = build({ paidThrough: inDays(30), areaFeaturedUntil: inDays(12) })
    const status = await service.getStatus(7, NOW)
    expect(status.area.maxDays).toBe(18)
    expect(status.area.activeUntil).toBe(inDays(12).toISOString())
  })

  it('makes home days start after it — the area product already holds the home top', async () => {
    const { service } = build({ paidThrough: inDays(30), areaFeaturedUntil: inDays(12) })
    expect((await service.getStatus(7, NOW)).maxDays).toBe(18)
  })

  it('queues behind a running home placement too — the two never share days', async () => {
    // AREA bought while HOME runs pushes the remaining home days behind itself
    // (`confirmPromotion`), so everything already running ends later by the
    // days bought, and that end must still fit inside the horizon.
    const { service } = build({ paidThrough: inDays(30), featuredUntil: inDays(20) })
    const status = await service.getStatus(7, NOW)
    expect(status.maxDays).toBe(10)
    expect(status.area.maxDays).toBe(10)
  })

  it('ignores an expired window', async () => {
    const { service } = build({ paidThrough: inDays(30), areaFeaturedUntil: inDays(-3) })
    const status = await service.getStatus(7, NOW)
    expect(status.area.activeUntil).toBeUndefined()
    expect(status.area.maxDays).toBe(30)
    expect(status.refreshesLeft).toBe(0)
  })

  it('opens the refresh allowance on its own', async () => {
    const { service } = build({ paidThrough: inDays(30), areaFeaturedUntil: inDays(5) })
    expect((await service.getStatus(7, NOW)).refreshesLeft).toBe(PROMOTION_BUMPS_PER_DAY)
  })

  it('grants the scope the row says', async () => {
    const { service, confirmPromotion } = build({ scope: 'AREA' })
    await service.confirmPayment(99, undefined, NOW)
    expect(confirmPromotion).toHaveBeenCalledWith(99, 7, { days: 5, scope: 'AREA' }, NOW, undefined)
  })
})

describe('a newer order', () => {
  it('is accepted — the repository calls off the older unpaid one', async () => {
    // Only the newest order is payable (`createPromotion` cancels the rest in
    // the same transaction), so nothing here has to refuse the second press.
    const { service, createPromotion } = build({ paidThrough: inDays(30) })
    await service.createPayment(7, 3, 'AREA', NOW)
    await service.createPayment(7, 1, 'HOME', NOW)
    expect(createPromotion).toHaveBeenCalledTimes(2)
  })
})

describe('who the placement is for', () => {
  it('sells nothing to a specialist vehicle, which no city page lists', async () => {
    const { service, createPromotion } = build({ paidThrough: inDays(30), vehicleType: 'manipulator' })
    const status = await service.getStatus(7, NOW)
    expect(status.visible).toBe(true)
    expect(status.blockedReason).toBe('not-listed')
    expect(status.maxDays).toBe(0)
    expect(status.area.maxDays).toBe(0)
    await expect(service.createPayment(7, 1, 'AREA', NOW)).rejects.toThrow(/չի ցուցադրվում/)
    expect(createPromotion).not.toHaveBeenCalled()
  })

  it('offers only the area product to a driver whose base is no town', async () => {
    const { service, createPromotion } = build({ paidThrough: inDays(30), noBasePlace: true })
    const status = await service.getStatus(7, NOW)
    expect(status.homeAvailable).toBe(false)
    expect(status.maxDays).toBe(0)
    expect(status.area.maxDays).toBe(30)
    await expect(service.createPayment(7, 1, 'HOME', NOW)).rejects.toThrow(/Իմ քաղաքում/)
    await expect(service.createPayment(7, 1, 'AREA', NOW)).resolves.toBeDefined()
    expect(createPromotion).toHaveBeenCalledTimes(1)
  })
})

describe('the provider’s precheck (`isStillGrantable`)', () => {
  const order = (overrides: Record<string, unknown> = {}) => ({
    towTruckId: 7,
    promotionDays: 7,
    promotionScope: 'AREA' as const,
    createdAt: NOW,
    ...overrides,
  })

  it('accepts an order that still fits', async () => {
    const { service } = build({ paidThrough: inDays(30) })
    await expect(service.isStillGrantable(order(), NOW)).resolves.toBe(true)
  })

  it('does not refuse the maximum because minutes passed on the Idram page', async () => {
    // The order took the last 7 days before the horizon; by the precheck the
    // horizon is measured at the ORDER's time, so five minutes cost nothing.
    const { service } = build({ areaFeaturedUntil: new Date(NOW.getTime() + 23 * DAY - 2 * 60_000) })
    const later = new Date(NOW.getTime() + 5 * 60_000)
    await expect(service.isStillGrantable(order(), later)).resolves.toBe(true)
  })

  it('refuses once the listing is deactivated', async () => {
    const { service } = build({ paidThrough: inDays(30), isActive: false })
    await expect(service.isStillGrantable(order(), NOW)).resolves.toBe(false)
  })

  it('refuses when a by-payment-only driver left the site since the order', async () => {
    const { service } = build({ worksOnCommission: false, paidThrough: inDays(-1) })
    await expect(service.isStillGrantable(order(), NOW)).resolves.toBe(false)
  })

  it('no longer refuses because a subscription ran out', async () => {
    const { service } = build({ paidThrough: inDays(-1) })
    await expect(service.isStillGrantable(order(), NOW)).resolves.toBe(true)
  })

  it('refuses when something granted since leaves no room', async () => {
    const { service } = build({ areaFeaturedUntil: inDays(28) })
    await expect(service.isStillGrantable(order(), NOW)).resolves.toBe(false)
  })

  it('refuses a row without a product or days', async () => {
    const { service } = build({ paidThrough: inDays(30) })
    await expect(service.isStillGrantable(order({ promotionScope: null }), NOW)).resolves.toBe(false)
  })
})

describe('the driver’s own history', () => {
  it('lists each order with the product, the days and the status', async () => {
    const { service } = build()
    await expect(service.listOwnPayments(7)).resolves.toEqual([
      {
        id: 12,
        scope: 'AREA',
        days: 7,
        title: 'Առաջխաղացում · Ամբողջ սպասարկման տարածքում · 7 օր',
        amount: 4500,
        currency: 'AMD',
        status: 'PAID',
        createdAt: NOW.toISOString(),
      },
    ])
  })
})

describe('«Դուք արդեն առաջինն եք» (`topOfQueue`)', () => {
  const live = { paidThrough: inDays(30), featuredUntil: inDays(5), featuredAt: NOW }

  it('is true when nobody refreshed after this driver', async () => {
    const { service } = build(live)
    expect((await service.getStatus(7, NOW, { withQueue: true })).topOfQueue).toBe(true)
  })

  it('is false when someone stands ahead', async () => {
    const { service } = build({ ...live, someoneAhead: true })
    expect((await service.getStatus(7, NOW, { withQueue: true })).topOfQueue).toBe(false)
  })

  it('asks only about the home queue for a home-only placement', async () => {
    const { service, isAnyonePromotedAhead } = build(live)
    await service.getStatus(7, NOW, { withQueue: true })
    expect(isAnyonePromotedAhead).toHaveBeenCalledWith(
      7,
      { since: NOW, home: { type: 'city', slug: 'abovyan', name: expect.any(String) }, area: [] },
      NOW,
    )
  })

  it('costs nothing on the reads that decide things', async () => {
    const { service, isAnyonePromotedAhead } = build(live)
    const status = await service.getStatus(7, NOW)
    expect(status.topOfQueue).toBeUndefined()
    expect(isAnyonePromotedAhead).not.toHaveBeenCalled()
  })

  it('is absent with no placement running', async () => {
    const { service, isAnyonePromotedAhead } = build({ paidThrough: inDays(30) })
    expect((await service.getStatus(7, NOW, { withQueue: true })).topOfQueue).toBeUndefined()
    expect(isAnyonePromotedAhead).not.toHaveBeenCalled()
  })
})
