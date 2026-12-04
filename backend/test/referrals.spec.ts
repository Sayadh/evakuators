import 'reflect-metadata'
import { ConflictException, NotFoundException } from '@nestjs/common'
import { GUARDS_METADATA } from '@nestjs/common/constants'
import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { describe, expect, it, vi } from 'vitest'
import { AdminJwtGuard } from '../src/admin-auth/admin-jwt.guard'
import { CreateReferralDto } from '../src/referrals/dto/create-referral.dto'
import { commissionFor, DEFAULT_COMMISSION_RULE } from '../src/commission/commission-rule'
import { REFERRAL_EXPORT_HEADER, referralExportRows } from '../src/referrals/referral-export.rows'
import { ReferralsController } from '../src/referrals/referrals.controller'
import { ReferralsRepository } from '../src/referrals/referrals.repository'
import { ReferralsService } from '../src/referrals/referrals.service'

describe('the shared commission rule', () => {
  const fee = (amount: number) => commissionFor(amount, DEFAULT_COMMISSION_RULE)

  it('is a flat 1 000 ֏ up to and including 14 000 ֏, whatever the amount', () => {
    expect(fee(3000)).toBe(1000)
    expect(fee(5000)).toBe(1000)
    expect(fee(14000)).toBe(1000)
  })

  it('is 8% of the whole amount above 14 000 ֏, rounded to 100 ֏, with no cap', () => {
    expect(fee(15500)).toBe(1200) // 1 240
    expect(fee(16000)).toBe(1300) // 1 280
    expect(fee(25000)).toBe(2000)
    expect(fee(100000)).toBe(8000)
  })
})

const referralRow = (overrides: Record<string, unknown> = {}) => ({
  id: 9,
  towTruckId: 3,
  locationSlug: 'ashtarak',
  locationName: 'Աշտարակ',
  locationType: 'city',
  adminUserId: 1,
  source: 'SITE',
  orderAmount: null,
  commission: null,
  commissionPaidAt: null,
  routeFrom: null,
  routeTo: null,
  createdAt: new Date('2026-12-03T10:00:00Z'),
  towTruck: { driverName: 'Արամ', companyName: null, phone: '+37491000001' },
  ...overrides,
})

const DTO = {
  towTruckId: 3,
  locationSlug: 'ashtarak',
  locationName: 'Աշտարակ',
  locationType: 'city',
  source: 'SITE',
} as const

const COMMISSION = { rule: async () => DEFAULT_COMMISSION_RULE } as never

describe('ReferralsService', () => {
  it('stores the commission with the amount when the amount is known up front', async () => {
    const create = vi.fn(async () => ({ id: 9 }))
    const service = new ReferralsService({
      create,
      find: vi.fn(async () => referralRow({ orderAmount: 20000, commission: 1600 })),
    } as never, COMMISSION)

    const result = await service.record({ ...DTO, orderAmount: 20000 }, 1)

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ orderAmount: 20000, commission: 1600, adminUserId: 1 }))
    expect(result).toMatchObject({ source: 'SITE', orderAmount: 20000, commission: 1600 })
  })

  it('keeps the route the operator typed', async () => {
    const create = vi.fn(async () => ({ id: 9 }))
    const service = new ReferralsService({
      create,
      find: vi.fn(async () => referralRow({ routeFrom: 'Կոմիտաս 5', routeTo: 'Աբովյան' })),
    } as never, COMMISSION)
    const result = await service.record({ ...DTO, routeFrom: 'Կոմիտաս 5', routeTo: 'Աբովյան' }, 1)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ routeFrom: 'Կոմիտաս 5', routeTo: 'Աբովյան' }))
    expect(result).toMatchObject({ routeFrom: 'Կոմիտաս 5', routeTo: 'Աբովյան' })
  })

  it('stores no commission while the amount is unknown', async () => {
    const create = vi.fn(async () => ({ id: 9 }))
    const service = new ReferralsService({ create, find: vi.fn(async () => referralRow()) } as never, COMMISSION)
    const result = await service.record(DTO, 1)
    expect(create).toHaveBeenCalledWith(expect.not.objectContaining({ commission: expect.anything() }))
    expect(result).not.toHaveProperty('commission')
  })

  it('computes the commission when the amount is entered later', async () => {
    const setAmount = vi.fn(async () => referralRow({ orderAmount: 9000, commission: 1000 }))
    const service = new ReferralsService({ setAmount } as never, COMMISSION)
    await service.setAmount(9, 9000)
    expect(setAmount).toHaveBeenCalledWith(9, 9000, 1000)
  })

  it('refuses to change the amount once the commission is paid', async () => {
    const service = new ReferralsService({
      setAmount: vi.fn(async () => null),
      find: vi.fn(async () => referralRow()),
    } as never, COMMISSION)
    await expect(service.setAmount(9, 9000)).rejects.toBeInstanceOf(ConflictException)
  })

  it('refuses to mark paid before an amount exists', async () => {
    const service = new ReferralsService({
      setPaid: vi.fn(async () => null),
      find: vi.fn(async () => referralRow()),
    } as never, COMMISSION)
    await expect(service.setPaid(9, true)).rejects.toBeInstanceOf(ConflictException)
  })

  it('quotes the commission with its percent only in the percent band', async () => {
    const service = new ReferralsService({} as never, COMMISSION)
    expect(await service.quote(9000)).toEqual({ commission: 1000 })
    expect(await service.quote(20000)).toEqual({ commission: 1600, commissionPercent: 8 })
  })

  it('answers 404 for an unknown referral', async () => {
    const service = new ReferralsService({
      setPaid: vi.fn(async () => null),
      find: vi.fn(async () => null),
    } as never, COMMISSION)
    await expect(service.setPaid(404, true)).rejects.toBeInstanceOf(NotFoundException)
  })
})

describe('ReferralsRepository — writes are guarded in the database', () => {
  it('changes an amount only while unpaid, and marks paid only once a commission exists', async () => {
    const updateMany = vi.fn(async () => ({ count: 0 }))
    const repository = new ReferralsRepository({ dispatchReferral: { updateMany } } as never)

    await repository.setAmount(9, 9000, 1000)
    await repository.setPaid(9, new Date())

    const calls = updateMany.mock.calls as unknown as [{ where: unknown }][]
    expect(calls[0]![0].where).toEqual({ id: 9, commissionPaidAt: null })
    expect(calls[1]![0].where).toEqual({ id: 9, commission: { not: null } })
  })
})

describe('CreateReferralDto', () => {
  const errors = (body: Record<string, unknown>) =>
    validateSync(plainToInstance(CreateReferralDto, body)).map((error) => error.property)

  it('accepts a typed route instead of a place, but never neither', () => {
    const noPlace = { towTruckId: DTO.towTruckId, source: DTO.source }
    expect(errors({ ...noPlace, routeFrom: 'Կոմիտաս 5' })).toEqual([])
    expect(errors(noPlace)).toContain('locationSlug')
  })

  it('takes the place whole or not at all', () => {
    expect(errors({ ...DTO, locationName: undefined })).toContain('locationName')
  })

  it('requires the source', () => {
    expect(errors({ ...DTO, source: undefined })).toContain('source')
  })

  it('accepts a referral with or without an amount', () => {
    expect(errors(DTO)).toEqual([])
    expect(errors({ ...DTO, orderAmount: 15000 })).toEqual([])
  })

  it('refuses a zero or fractional amount', () => {
    expect(errors({ ...DTO, orderAmount: 0 })).toContain('orderAmount')
    expect(errors({ ...DTO, orderAmount: 1500.5 })).toContain('orderAmount')
  })
})

describe('ReferralsController', () => {
  it('is admin-only', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ReferralsController)).toContain(AdminJwtGuard)
  })
})

describe('referralExportRows', () => {
  it('writes one row per referral and totals the amounts and the commission still owed', () => {
    const rows = referralExportRows([
      referralRow({ orderAmount: 15000, commission: 1200, routeFrom: 'Կոմիտաս 5', routeTo: 'Աբովյան' }),
      referralRow({ orderAmount: 9000, commission: 1000, commissionPaidAt: new Date('2026-12-03T12:00:00Z') }),
      referralRow({ source: 'ADMIN' }),
    ] as never)

    expect(rows[0]).toEqual(REFERRAL_EXPORT_HEADER)
    expect(rows[1]).toEqual([
      '03.12.2026, 14:00',
      'Արամ',
      '+37491000001',
      'Կոմիտաս 5',
      'Աբովյան',
      'Կայքից',
      '15000',
      '1200',
      'Ոչ',
    ])
    expect(rows[2]![8]).toBe('03.12.2026, 16:00')
    expect(rows[3]!.slice(3, 8)).toEqual(['Աշտարակ', '', 'Ադմինից', '', ''])
    expect(rows.at(-1)!.slice(0, 1)).toEqual(['Ընդամենը'])
    expect(rows.at(-1)!.slice(6, 8)).toEqual(['24000', '1200'])
  })
})

describe('ReferralsRepository.countBySource', () => {
  it('splits the count by where the job came from, zero for a source with none', async () => {
    const groupBy = vi.fn(async () => [{ source: 'SITE', _count: { _all: 3 } }])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy } } as never)
    expect(await repository.countBySource(7)).toEqual({ site: 3, admin: 0 })
  })

  it('narrows to the window when one is given', async () => {
    const groupBy = vi.fn(async () => [])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy } } as never)
    const range = { gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2026-12-02T00:00:00Z') }
    await repository.countBySource(7, range)
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { towTruckId: 7, createdAt: range } }),
    )
  })
})
