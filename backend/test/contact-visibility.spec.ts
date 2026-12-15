import 'reflect-metadata'
import { readFileSync } from 'node:fs'
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants'
import { PaymentKind, SubscriptionPaymentStatus } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { AdminJwtGuard } from '../src/admin-auth/admin-jwt.guard'
import { AdminController } from '../src/admin/admin.controller'
import { FreeRoutesService } from '../src/free-routes/free-routes.service'
import { SubscriptionsRepository } from '../src/subscriptions/subscriptions.repository'
import {
  ContactVisibilityService,
  PLATFORM_CONTACT_PHONE,
  withPublicContacts,
} from '../src/tow-trucks/contact-visibility'
import { TowTrucksService } from '../src/tow-trucks/tow-trucks.service'

const PAID_ID = 1
const UNPAID_ID = 2

function visibility(paidIds: number[] = [PAID_ID], paidOnly = true, callPhone = PLATFORM_CONTACT_PHONE) {
  const findPaidThroughAfter = vi.fn(async (ids: number[]) => new Set(ids.filter((id) => paidIds.includes(id))))
  return {
    service: new ContactVisibilityService(
      { findPaidThroughAfter } as never,
      { paidOnly: async () => paidOnly } as never,
      { activePhone: async () => callPhone } as never,
    ),
    findPaidThroughAfter,
  }
}

describe('withPublicContacts', () => {
  const profile = {
    id: UNPAID_ID,
    phone: '+37491000002',
    secondaryPhone: '+37491000003',
    whatsapp: '+37491000004',
    telegram: 'driver_two',
  }

  it('leaves a paid driver exactly as they are', () => {
    expect(withPublicContacts(profile, true)).toBe(profile)
  })

  it("puts the operator's number on an unpaid driver", () => {
    expect(withPublicContacts(profile, false).phone).toBe(PLATFORM_CONTACT_PHONE)
  })

  it('removes the other contacts outright — no key left holding a value or undefined', () => {
    const masked = withPublicContacts(profile, false)
    expect(Object.keys(masked).sort()).toEqual(['id', 'phone'])
    expect(JSON.stringify(masked)).not.toContain('3749100000')
    expect(JSON.stringify(masked)).not.toContain('driver_two')
  })

  it('does not modify the object it was given', () => {
    withPublicContacts(profile, false)
    expect(profile.phone).toBe('+37491000002')
    expect(profile.whatsapp).toBe('+37491000004')
  })
})

describe('ContactVisibilityService with CONTACTS_PAID_ONLY=false', () => {
  const contacts = (id: number) => ({ id, phone: `+3749100000${id}`, whatsapp: `+3749100001${id}` })

  it('publishes an unpaid driver\'s own contacts untouched', async () => {
    const { service } = visibility([PAID_ID], false)
    const unpaid = contacts(UNPAID_ID)
    expect(await service.apply([unpaid], (item) => item.id)).toEqual([unpaid])
    expect(await service.isVisible(UNPAID_ID)).toBe(true)
  })

  it('still knows who paid, for everything that follows payment', async () => {
    const { service } = visibility([PAID_ID], false)
    expect(await service.isPaid(PAID_ID)).toBe(true)
    expect(await service.isPaid(UNPAID_ID)).toBe(false)
    expect(await service.paidOnly()).toBe(false)
  })
})

describe('ContactVisibilityService.apply', () => {
  it('masks only the drivers who have not paid, with one query for the whole list', async () => {
    const { service, findPaidThroughAfter } = visibility()
    const cards = [
      { id: PAID_ID, phone: '+37491000001' },
      { id: UNPAID_ID, phone: '+37491000002' },
    ]

    const result = await service.apply(cards, (card) => card.id)

    expect(result.map((card) => card.phone)).toEqual(['+37491000001', PLATFORM_CONTACT_PHONE])
    expect(findPaidThroughAfter).toHaveBeenCalledOnce()
  })

  it('asks nothing for an empty page', async () => {
    const { service, findPaidThroughAfter } = visibility()
    expect(await service.apply([], () => 0)).toEqual([])
    expect(findPaidThroughAfter).not.toHaveBeenCalled()
  })
})

describe('SubscriptionsRepository.findPaidThroughAfter', () => {
  it('counts PAID subscriptions only, still running at `now` — never a placement, never a pending request', async () => {
    const groupBy = vi.fn(async () => [{ towTruckId: PAID_ID }])
    const repository = new SubscriptionsRepository({ subscriptionPayment: { groupBy } } as never)
    const now = new Date('2026-12-02T09:00:00.000Z')

    const result = await repository.findPaidThroughAfter([PAID_ID, UNPAID_ID], now)

    expect([...result]).toEqual([PAID_ID])
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          towTruckId: { in: [PAID_ID, UNPAID_ID] },
          kind: PaymentKind.SUBSCRIPTION,
          status: SubscriptionPaymentStatus.PAID,
        },
        having: { periodEnd: { _max: { gt: now } } },
      }),
    )
  })
})

describe('TowTrucksService — every public read is masked', () => {
  const row = (id: number) => ({
    id,
    slug: `driver-${id}`,
    driverName: 'Արամ',
    companyName: null,
    phone: `+3749100000${id}`,
    secondaryPhone: `+3749900000${id}`,
    whatsapp: `+3749100000${id}`,
    telegram: `driver_${id}`,
    works24Hours: true,
    workingHoursText: null,
    priceCityCallout: null,
    pricePerKm: null,
    priceWaitingPerHour: null,
    priceNightSurchargePercent: null,
    priceExtraLoading: null,
    description: '',
    vehicleBrand: 'Isuzu',
    vehicleModel: null,
    vehicleYear: 2018,
    vehicleType: 'flatbed',
    capacityTons: 3,
    platformLengthM: null,
    platformWidthM: null,
    craneCapacityTons: null,
    craneReachM: null,
    maxLoadTons: null,
    platformLoadHeightCm: null,
    winch: true,
    manipulator: false,
    wheelSkates: false,
    doubleDeck: false,
    towHitch: false,
    heavyEquipment: false,
    plateNumber: null,
    showPlateNumber: false,
    services: [],
    serviceAreas: [],
    servesAllArmenia: false,
    regionSlug: null,
    citySlug: 'ashtarak',
    districtSlug: null,
    locationName: 'Աշտարակ',
    latitude: null,
    longitude: null,
    locationUpdatedAt: null,
    featuredAt: null,
    featuredUntil: null,
    areaFeaturedUntil: null,
    isFeatured: false,
    isPartner: true,
    images: [],
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  })

  function build() {
    const repository = {
      findManyCards: vi.fn(async () => [row(PAID_ID), row(UNPAID_ID)]),
      findCardsByIds: vi.fn(async (ids: number[]) => ids.map(row)),
      findBySlug: vi.fn(async (slug: string) => row(Number(slug.split('-')[1]))),
      findAppPresence: vi.fn(async () => []),
    }
    const reviews = { groupApprovedByTowTruckIds: vi.fn(async () => []) }
    return new TowTrucksService(repository as never, reviews as never, visibility().service)
  }

  it('the listing', async () => {
    const cards = await build().list({} as never)
    expect(cards.find((card) => card.id === PAID_ID)!.phone).toBe('+37491000001')
    expect(cards.find((card) => card.id === UNPAID_ID)!.phone).toBe(PLATFORM_CONTACT_PHONE)
  })

  it('the cards the nearest and live searches reuse — before they are cached', async () => {
    const cards = await build().getCardsByIds([PAID_ID, UNPAID_ID])
    expect(cards.map((card) => card.phone)).toEqual(['+37491000001', PLATFORM_CONTACT_PHONE])
  })

  it('the profile, including the contacts only a profile carries', async () => {
    const service = build()

    const paid = await service.getBySlug(`driver-${PAID_ID}`)
    expect(paid).toMatchObject({ phone: '+37491000001', telegram: 'driver_1' })

    const unpaid = await service.getBySlug(`driver-${UNPAID_ID}`)
    expect(unpaid.phone).toBe(PLATFORM_CONTACT_PHONE)
    expect(unpaid).not.toHaveProperty('secondaryPhone')
    expect(unpaid).not.toHaveProperty('whatsapp')
    expect(unpaid).not.toHaveProperty('telegram')
  })

  it('«Մեր վարորդ» is no exception — a partner who has not paid is masked too', async () => {
    const cards = await build().list({} as never)
    const unpaid = cards.find((card) => card.id === UNPAID_ID)!
    expect(unpaid.isPartner).toBe(true)
    expect(unpaid.phone).toBe(PLATFORM_CONTACT_PHONE)
  })
})

describe('FreeRoutesService.listPublic', () => {
  it("routes an unpaid driver's call button to the operator", async () => {
    const route = (towTruckId: number) => ({
      id: towTruckId,
      towTruckId,
      startRegionSlug: 'aragatsotn',
      startCitySlug: 'ashtarak',
      endRegionSlug: 'shirak',
      endCitySlug: 'gyumri',
      departureAt: new Date('2026-12-03T09:00:00Z'),
      estimatedArrivalAt: null,
      description: null,
      towTruck: {
        slug: `driver-${towTruckId}`,
        driverName: 'Արամ',
        companyName: null,
        phone: `+3749100000${towTruckId}`,
        vehicleType: 'flatbed',
      },
    })
    const service = new FreeRoutesService(
      { findActive: vi.fn(async () => [route(PAID_ID), route(UNPAID_ID)]) } as never,
      {} as never,
      {} as never,
      visibility().service,
    )

    const routes = await service.listPublic()

    expect(routes.map((item) => item.driver.phone)).toEqual(['+37491000001', PLATFORM_CONTACT_PHONE])
  })
})

describe('POST /admin/tow-trucks/contacts', () => {
  it('is behind the admin guard, like everything on AdminController', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminController)).toContain(AdminJwtGuard)
  })

  it('is never cached — the real numbers must not be replayed to anyone else', () => {
    const headers = Reflect.getMetadata(HEADERS_METADATA, AdminController.prototype.findContacts) as {
      name: string
      value: string
    }[]
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' })
  })
})

describe('PLATFORM_CONTACT_PHONE ↔ frontend CONTACT_PHONE', () => {
  it('is the same number the site displays', () => {
    const site = readFileSync(`${__dirname}/../../frontend/constants/site.ts`, 'utf8')
    const match = /export const CONTACT_PHONE = '([^']+)'/.exec(site)
    expect(match).not.toBeNull()
    expect(match![1]!.replace(/\D/g, '')).toBe(PLATFORM_CONTACT_PHONE.replace(/\D/g, ''))
  })
})

describe('the masked number follows the call line (2026-12-15)', () => {
  const SECOND_LINE = '+37455000111'

  it('an unpaid card dials the second line while /admin points the call buttons at it', async () => {
    const { service } = visibility([PAID_ID], true, SECOND_LINE)
    const cards = [
      { id: PAID_ID, phone: '+37491000001' },
      { id: UNPAID_ID, phone: '+37491000002' },
    ]
    const result = await service.apply(cards, (card) => card.id)
    expect(result.map((card) => card.phone)).toEqual(['+37491000001', SECOND_LINE])
  })

  it('a paid card keeps its own number whatever the call line is', async () => {
    const { service } = visibility([PAID_ID], true, SECOND_LINE)
    const [paid] = await service.apply([{ id: PAID_ID, phone: '+37491000001' }], (card) => card.id)
    expect(paid.phone).toBe('+37491000001')
  })
})
