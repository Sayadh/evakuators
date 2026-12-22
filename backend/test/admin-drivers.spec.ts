import 'reflect-metadata'
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants'
import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { describe, expect, it, vi } from 'vitest'
import { AdminJwtGuard } from '../src/admin-auth/admin-jwt.guard'
import { AdminDriversController } from '../src/admin/admin-drivers.controller'
import {
  AdminDriversService,
  callOrder,
  isBasedIn,
  toAdminDriverApi,
  type AdminDriverApi,
} from '../src/admin/admin-drivers.service'
import { AdminDriversQuery } from '../src/admin/dto/admin-drivers.query'
import { TowTrucksRepository, type AdminDriverRow } from '../src/tow-trucks/tow-trucks.repository'

const NOW = new Date('2026-12-03T10:00:00.000Z')

function prismaSpy() {
  const findMany = vi.fn(async () => [])
  const count = vi.fn(async () => 0)
  const repository = new TowTrucksRepository({ towTruck: { findMany, count } } as never)
  return { repository, findMany, count }
}

const whereOf = (spy: ReturnType<typeof vi.fn>) => (spy.mock.calls[0] as [{ where: unknown }])[0].where

describe('TowTrucksRepository.findDriversForAdmin', () => {
  it('lists active drivers who work on commission only', async () => {
    const { repository, findMany } = prismaSpy()
    await repository.findDriversForAdmin({}, NOW, 10)
    expect(whereOf(findMany)).toEqual({ AND: [{ isActive: true, worksOnCommission: true }] })
  })

  it('filters a city by coverage, exactly like the public listing', async () => {
    const admin = prismaSpy()
    const publicList = prismaSpy()
    await admin.repository.findDriversForAdmin({ citySlug: 'ashtarak' }, NOW, 10)
    await publicList.repository.findManyCards({ citySlug: 'ashtarak', limit: 10 })

    const adminWhere = whereOf(admin.findMany) as { AND: { OR?: unknown }[] }
    const publicWhere = whereOf(publicList.findMany) as { OR: unknown }
    expect(adminWhere.AND).toContainEqual({ OR: publicWhere.OR })
  })

  it('keeps specialist vehicle types, which the public general listing excludes', async () => {
    const { repository, findMany } = prismaSpy()
    await repository.findDriversForAdmin({ citySlug: 'ashtarak' }, NOW, 10)
    expect(JSON.stringify(whereOf(findMany))).not.toContain('notIn')
  })

  it('splits by a paid subscription still running — money only', async () => {
    const { repository, findMany } = prismaSpy()
    const paidNow = { kind: 'SUBSCRIPTION', status: 'PAID', periodEnd: { gt: NOW } }

    await repository.findDriversForAdmin({ contact: 'visible' }, NOW, 10)
    await repository.findDriversForAdmin({ contact: 'hidden' }, NOW, 10)

    const calls = findMany.mock.calls as unknown as [{ where: { AND: unknown[] } }][]
    expect(calls[0]![0].where.AND).toContainEqual({ subscriptionPayments: { some: paidNow } })
    expect(calls[1]![0].where.AND).toContainEqual({ subscriptionPayments: { none: paidNow } })
  })

  it('narrows to drivers with wheel skates', async () => {
    const { repository, findMany } = prismaSpy()
    await repository.findDriversForAdmin({ wheelSkates: true }, NOW, 10)
    expect((whereOf(findMany) as { AND: unknown[] }).AND).toContainEqual({ wheelSkates: true })
  })

  it('narrows to a capacity band: above the lower bound, up to the upper one (2026-12-19)', async () => {
    const { repository, findMany } = prismaSpy()
    await repository.findDriversForAdmin({ minTons: 3.5, maxTons: 5 }, NOW, 10)
    const and = (whereOf(findMany) as { AND: unknown[] }).AND
    expect(and).toContainEqual({ capacityTons: { gt: 3.5 } })
    expect(and).toContainEqual({ capacityTons: { lte: 5 } })
  })

  it('takes several vehicle types at once (2026-12-19)', async () => {
    const { repository, findMany } = prismaSpy()
    await repository.findDriversForAdmin({ vehicleTypes: ['flatbed', 'sliding-platform'] }, NOW, 10)
    expect((whereOf(findMany) as { AND: unknown[] }).AND).toContainEqual({ vehicleType: { in: ['flatbed', 'sliding-platform'] } })
  })

  it('an open band has one bound only', async () => {
    const { repository, findMany } = prismaSpy()
    await repository.findDriversForAdmin({ minTons: 10 }, NOW, 10)
    const and = JSON.stringify((whereOf(findMany) as { AND: unknown[] }).AND)
    expect(and).toContain('"gt":10')
    expect(and).not.toContain('lte')
  })

  it('counts the chips without the contact filter', async () => {
    const { repository, count } = prismaSpy()
    count.mockResolvedValueOnce(20).mockResolvedValueOnce(5)
    expect(await repository.countDriversForAdmin({ contact: 'hidden' }, NOW)).toEqual({
      all: 20,
      visible: 5,
      hidden: 15,
    })
    const firstWhere = (count.mock.calls[0] as unknown as [{ where: unknown }])[0].where
    expect(JSON.stringify(firstWhere)).not.toContain('subscriptionPayments')
  })
})

function row(id: number, periodEnd?: Date, base: Partial<AdminDriverRow> = {}): AdminDriverRow {
  return {
    id,
    slug: `driver-${id}`,
    driverName: `Driver ${id}`,
    companyName: null,
    phone: `+3749100000${id}`,
    whatsapp: `+3749100000${id}`,
    telegram: null,
    vehicleBrand: 'Isuzu',
    vehicleModel: null,
    vehicleType: 'flatbed',
    capacityTons: 3,
    wheelSkates: true,
    locationName: 'Աշտարակ',
    regionSlug: 'aragatsotn',
    citySlug: 'ashtarak',
    districtSlug: null,
    serviceAreas: [{ slug: 'ashtarak', name: 'Աշտարակ', type: 'city' }],
    works24Hours: false,
    isPartner: false,
    subscriptionPayments: periodEnd ? [{ periodEnd }] : [],
    ...base,
  } as AdminDriverRow
}

describe('toAdminDriverApi', () => {
  it('carries the real contacts — this is the admin view', () => {
    expect(toAdminDriverApi(row(1), NOW)).toMatchObject({ phone: '+37491000001', whatsapp: '+37491000001' })
  })

  it('reports paidUntil only while the paid period runs', () => {
    const future = new Date(NOW.getTime() + 86_400_000)
    const past = new Date(NOW.getTime() - 86_400_000)
    expect(toAdminDriverApi(row(1, future), NOW).paidUntil).toBe(future.toISOString())
    expect(toAdminDriverApi(row(1, past), NOW)).not.toHaveProperty('paidUntil')
    expect(toAdminDriverApi(row(1), NOW)).not.toHaveProperty('paidUntil')
  })
})

describe('isBasedIn', () => {
  const yerevan = { regionSlug: 'yerevan', citySlug: null, districtSlug: 'arabkir' }
  const ashtarak = { regionSlug: 'aragatsotn', citySlug: 'ashtarak', districtSlug: null }
  const corridor = { regionSlug: 'aragatsotn', citySlug: null, districtSlug: null }

  it('matches a district, a city and Yerevan as a whole by the base columns', () => {
    expect(isBasedIn(yerevan, { districtSlug: 'arabkir' })).toBe(true)
    expect(isBasedIn(yerevan, { districtSlug: 'kentron' })).toBe(false)
    expect(isBasedIn(ashtarak, { citySlug: 'ashtarak' })).toBe(true)
    expect(isBasedIn(yerevan, { yerevan: true })).toBe(true)
    expect(isBasedIn(ashtarak, { yerevan: true })).toBe(false)
  })

  it('matches a marz by its slug or by one of its cities', () => {
    expect(isBasedIn(corridor, { regionSlug: 'aragatsotn' })).toBe(true)
    expect(isBasedIn({ ...ashtarak, regionSlug: null }, { regionSlug: 'aragatsotn', regionCitySlugs: ['ashtarak'] })).toBe(true)
    expect(isBasedIn(ashtarak, { regionSlug: 'kotayk', regionCitySlugs: ['abovyan'] })).toBe(false)
  })

  it('separates nobody without a place, or on a corridor', () => {
    expect(isBasedIn(ashtarak, {})).toBe(false)
    expect(isBasedIn(corridor, { zoneSlug: 'aragats-tsaghkahovit' })).toBe(false)
  })
})

describe('callOrder', () => {
  it('puts drivers based in the filtered place before those who only cover it', () => {
    const driver = (id: number, extra: Partial<AdminDriverApi>) => ({ id, isPartner: false, ...extra }) as AdminDriverApi
    const sorted = [
      driver(1, { isPartner: true, appStatus: 'FREE' }),
      driver(2, { basedHere: true }),
      driver(3, { paidUntil: 'x' }),
      driver(4, { basedHere: true, isPartner: true }),
    ].sort(callOrder)
    expect(sorted.map((item) => item.id)).toEqual([4, 2, 1, 3])
  })

  it('puts «Մեր վարորդ» before everyone else, whatever their status', () => {
    const driver = (id: number, extra: Partial<AdminDriverApi>) => ({ id, isPartner: false, ...extra }) as AdminDriverApi
    const sorted = [
      driver(1, { appStatus: 'FREE' }),
      driver(2, { isPartner: true }),
      driver(3, { paidUntil: 'x' }),
      driver(4, { isPartner: true, appStatus: 'FREE' }),
    ].sort(callOrder)
    expect(sorted.map((item) => item.id)).toEqual([4, 2, 1, 3])
  })

  it('puts drivers free in the app first, then paying ones, then the rest — stable inside each', () => {
    const driver = (id: number, extra: Partial<AdminDriverApi>) => ({ id, ...extra }) as AdminDriverApi
    const sorted = [
      driver(1, {}),
      driver(2, { paidUntil: 'x' }),
      driver(3, { appStatus: 'FREE' }),
      driver(4, { appStatus: 'BUSY', paidUntil: 'x' }),
      driver(5, {}),
    ].sort(callOrder)
    expect(sorted.map((item) => item.id)).toEqual([3, 2, 4, 1, 5])
  })
})

describe('AdminDriversService.list', () => {
  it('lists the drivers based in the filtered district first', async () => {
    const repository = {
      findDriversForAdmin: vi.fn(async () => [
        row(1, undefined, { isPartner: true, citySlug: null, districtSlug: 'kentron' }),
        row(2, undefined, { citySlug: null, districtSlug: 'arabkir' }),
      ]),
      countDriversForAdmin: vi.fn(async () => ({ all: 2, visible: 0, hidden: 2 })),
      findAppPresence: vi.fn(async () => []),
    }
    const debts = { unpaidCommissionByTowTruck: vi.fn(async () => new Map()) }
    const service = new AdminDriversService(repository as never, debts as never)
    const { items } = await service.list({ district: 'arabkir' })
    expect(items.map((item) => [item.id, item.basedHere])).toEqual([
      [2, true],
      [1, undefined],
    ])
  })

  it('flags a list cut short by the limit', async () => {
    const repository = {
      findDriversForAdmin: vi.fn(async () => [row(1)]),
      countDriversForAdmin: vi.fn(async () => ({ all: 400, visible: 1, hidden: 399 })),
      findAppPresence: vi.fn(async () => []),
    }
    const debts = { unpaidCommissionByTowTruck: vi.fn(async () => new Map([[1, 2000]])) }
    const service = new AdminDriversService(repository as never, debts as never)
    const result = await service.list({})
    expect(result.truncated).toBe(true)
    expect(result.items[0]!.commissionDue).toBe(2000)
    expect((await service.list({ contact: 'visible' })).truncated).toBe(false)
  })
})

describe('AdminDriversQuery', () => {
  const parse = (query: Record<string, string>) => {
    const dto = plainToInstance(AdminDriversQuery, query)
    return { dto, errors: validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }) }
  }

  it('reads "false" as false, not as a present flag', () => {
    expect(parse({ works24: 'false', partner: 'true' }).dto).toMatchObject({ works24: false, partner: true })
  })

  it('splits the marz expansion lists', () => {
    expect(parse({ regionCities: 'ashtarak, aparan' }).dto.regionCities).toEqual(['ashtarak', 'aparan'])
  })

  it('accepts only the two contact states', () => {
    expect(parse({ contact: 'everyone' }).errors).toHaveLength(1)
  })
})

describe('GET /admin/drivers', () => {
  it('is admin-only and never cached', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminDriversController)).toContain(AdminJwtGuard)
    expect(Reflect.getMetadata(HEADERS_METADATA, AdminDriversController.prototype.list)).toContainEqual({
      name: 'Cache-Control',
      value: 'no-store',
    })
  })
})
