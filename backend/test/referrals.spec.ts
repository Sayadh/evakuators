import 'reflect-metadata'
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common'
import { GUARDS_METADATA } from '@nestjs/common/constants'
import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { describe, expect, it, vi } from 'vitest'
import { AdminJwtGuard } from '../src/admin-auth/admin-jwt.guard'
import { CreateReferralDto } from '../src/referrals/dto/create-referral.dto'
import { commissionFor, DEFAULT_COMMISSION_RULE, referrerShareFor } from '../src/commission/commission-rule'
import ExcelJS from 'exceljs'
import { adminVerdict, driverAccounts, driverMatches, driverVerdict, executedJob, sentJob, totalVerdict } from '../src/referrals/referral-report'
import { referralReportWorkbook } from '../src/referrals/referral-report.workbook'
import { ExportReferralsQuery } from '../src/referrals/dto/export-referrals.query'
import { ListReferralsQuery, SetReferralRouteDto } from '../src/referrals/dto/referral-updates.dto'
import { ReferralsController } from '../src/referrals/referrals.controller'
import { ReferralsRepository } from '../src/referrals/referrals.repository'
import { ReferralsService, reportPeriod } from '../src/referrals/referrals.service'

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

  it('gives a referring driver 80% of the commission, so we keep 20%', () => {
    expect(referrerShareFor(1000, DEFAULT_COMMISSION_RULE)).toBe(800)
    expect(referrerShareFor(1300, DEFAULT_COMMISSION_RULE)).toBe(1040)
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
  referrerTowTruckId: null,
  referrerShare: null,
  referrerSharePaidAt: null,
  referrer: null,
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
    const service = new ReferralsService({ setAmount, find: vi.fn(async () => referralRow()) } as never, COMMISSION)
    await service.setAmount(9, 9000)
    expect(setAmount).toHaveBeenCalledWith(9, { orderAmount: 9000, commission: 1000, referrerShare: null })
  })

  it('computes the referrer share too when a driver handed the job to us', async () => {
    const setAmount = vi.fn(async () => referralRow())
    const find = vi.fn(async () => referralRow({ source: 'DRIVER', referrerTowTruckId: 5 }))
    const service = new ReferralsService({ setAmount, find } as never, COMMISSION)
    await service.setAmount(9, 20000)
    expect(setAmount).toHaveBeenCalledWith(9, { orderAmount: 20000, commission: 1600, referrerShare: 1280 })
  })

  it('records who sent a driver job and their share', async () => {
    const create = vi.fn(async () => ({ id: 9 }))
    const find = vi.fn(async () =>
      referralRow({
        source: 'DRIVER',
        orderAmount: 9000,
        commission: 1000,
        referrerTowTruckId: 5,
        referrerShare: 800,
        referrer: { driverName: 'Գոռ', companyName: null, phone: '+37491000005' },
      }),
    )
    const service = new ReferralsService({ create, find } as never, COMMISSION)

    const result = await service.record({ ...DTO, source: 'DRIVER', referrerTowTruckId: 5, orderAmount: 9000 }, 1)

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ referrerTowTruckId: 5, commission: 1000, referrerShare: 800 }))
    expect(result).toMatchObject({
      source: 'DRIVER',
      referrer: { towTruckId: 5, name: 'Գոռ', phone: '+37491000005' },
      referrerShare: 800,
    })
  })

  it('ignores a referrer on a job that did not come from a driver', async () => {
    const create = vi.fn(async () => ({ id: 9 }))
    const service = new ReferralsService({ create, find: vi.fn(async () => referralRow()) } as never, COMMISSION)
    await service.record({ ...DTO, referrerTowTruckId: 5, orderAmount: 9000 }, 1)
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ referrerTowTruckId: undefined }))
    expect(create).toHaveBeenCalledWith(expect.not.objectContaining({ referrerShare: expect.anything() }))
  })

  it('refuses a driver referring a job to themselves', async () => {
    const service = new ReferralsService({} as never, COMMISSION)
    await expect(
      service.record({ ...DTO, source: 'DRIVER', referrerTowTruckId: DTO.towTruckId }, 1),
    ).rejects.toBeInstanceOf(BadRequestException)
  })

  it('refuses to settle a share on a job with none', async () => {
    const service = new ReferralsService({
      setReferrerSharePaid: vi.fn(async () => null),
      find: vi.fn(async () => referralRow()),
    } as never, COMMISSION)
    await expect(service.setReferrerSharePaid(9, true)).rejects.toBeInstanceOf(ConflictException)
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
    expect(await service.quote(9000)).toEqual({ commission: 1000, referrerShare: 800 })
    expect(await service.quote(20000)).toEqual({ commission: 1600, commissionPercent: 8, referrerShare: 1280 })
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

    await repository.setAmount(9, { orderAmount: 9000, commission: 1000, referrerShare: null })
    await repository.setPaid(9, new Date())
    await repository.setReferrerSharePaid(9, new Date())

    const calls = updateMany.mock.calls as unknown as [{ where: unknown }][]
    expect(calls[0]![0].where).toEqual({ id: 9, commissionPaidAt: null, cancelledAt: null })
    expect(calls[1]![0].where).toEqual({ id: 9, commission: { not: null }, cancelledAt: null })
    expect(calls[2]![0].where).toEqual({ id: 9, referrerShare: { not: null }, cancelledAt: null })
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

  it('requires the referring driver exactly when the job came from a driver', () => {
    expect(errors({ ...DTO, source: 'DRIVER' })).toContain('referrerTowTruckId')
    expect(errors({ ...DTO, source: 'DRIVER', referrerTowTruckId: 5 })).toEqual([])
    expect(errors(DTO)).toEqual([])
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

describe('referral report', () => {
  const gor = { driverName: 'Գոռ', companyName: null, phone: '+37491000005' }
  // Aram did a job Gor sent us: Aram owes 1 600, the admin owes Gor 1 280.
  const shared = referralRow({ id: 1, source: 'DRIVER', orderAmount: 20000, commission: 1600, referrerTowTruckId: 5, referrerShare: 1280, referrer: gor, routeFrom: 'Կոմիտաս 5', routeTo: 'Աբովյան' })
  // Gor did a job the admin gave him and already paid its 1 000.
  const gorsJob = referralRow({ id: 2, towTruckId: 5, towTruck: gor, source: 'ADMIN', orderAmount: 10000, commission: 1000, commissionPaidAt: new Date('2026-12-04T08:00:00Z') })
  // A job still waiting for its amount.
  const noAmount = referralRow({ id: 3, source: 'ADMIN' })
  const referrals = [shared, gorsJob, noAmount] as never

  const sheetRows = async (scope = {}) => {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await referralReportWorkbook(referrals, scope))
    return Object.fromEntries(
      workbook.worksheets.map((sheet) => {
        const rows: unknown[][] = []
        sheet.eachRow((row) => rows.push((row.values as unknown[]).slice(1)))
        return [sheet.name, rows]
      }),
    )
  }

  it('with the page search, keeps only the drivers it matches — one match is his file alone, no summary (2026-12-19)', async () => {
    const accounts = driverAccounts(referrals, undefined, driverMatches('գոռ'))
    expect(accounts.map((a) => a.driver.driverName)).toEqual(['Գոռ'])
    const sheets = await sheetRows({ search: 'Գոռ', status: 'unpaid', source: 'DRIVER', role: 'referrer' })
    expect(Object.keys(sheets)).toEqual(['Գոռ'])
    const rows = sheets['Գոռ'] as unknown[][]
    expect(rows).toContainEqual(['Կարգավիճակ', 'Չփակված'])
    expect(rows).toContainEqual(['Աղբյուր', 'Վարորդ'])
    expect(rows).toContainEqual(['Միայն', 'Վարորդն ուղարկել է ադմինին'])
  })

  it('matches a phone fragment too, and keeps the summary when several drivers match', async () => {
    expect(driverMatches('91000005')(gor as never)).toBe(true)
    const sheets = await sheetRows({ search: '+3749100000' })
    expect(Object.keys(sheets)).toEqual(['Ամփոփում', 'Արամ', 'Գոռ'])
  })

  it('puts each job in the account of whoever owes money on it', () => {
    const accounts = driverAccounts(referrals)
    expect(accounts.map((a) => [a.driver.driverName, a.executed.map((r) => r.id), a.sent.map((r) => r.id), a.owesAdmin, a.adminOwes])).toEqual([
      ['Արամ', [1, 3], [], 1600, 0],
      ['Գոռ', [2], [1], 0, 1280],
    ])
  })

  // Aram has paid his 1 400 for a job Gor sent us, but Gor's 1 120 share is still
  // open — so the job is «Չփակված» for the list and reaches both accounts.
  const halfPaid = referralRow({
    id: 4,
    source: 'DRIVER',
    orderAmount: 17500,
    commission: 1400,
    commissionPaidAt: new Date('2026-12-05T08:00:00Z'),
    referrerTowTruckId: 5,
    referrerShare: 1120,
    referrer: gor,
  }) as never

  it('prints only the open side of a job in a «Չփակված» report', () => {
    const accounts = driverAccounts([halfPaid], undefined, undefined, 'unpaid')
    expect(accounts.map((a) => [a.driver.driverName, a.executed.length, a.sent.length])).toEqual([['Գոռ', 0, 1]])
  })

  it('still prints both sides of that job when no status was asked for', () => {
    const accounts = driverAccounts([halfPaid])
    expect(accounts.map((a) => [a.driver.driverName, a.executed.length, a.sent.length])).toEqual([
      ['Արամ', 1, 0],
      ['Գոռ', 0, 1],
    ])
  })

  it('leaves the money owed untouched, because a settled side never counted towards it', () => {
    const [gorOnly] = driverAccounts([halfPaid], undefined, undefined, 'unpaid')
    expect(gorOnly.adminOwes).toBe(1120)
    expect(driverAccounts([halfPaid]).reduce((sum, a) => sum + a.owesAdmin + a.adminOwes, 0)).toBe(1120)
  })

  const headlineOf = async (sheetName: string, prefix: string) => {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await referralReportWorkbook(referrals, {}))
    let found: ExcelJS.Row | undefined
    workbook.getWorksheet(sheetName)?.eachRow((row) => {
      if (String(row.getCell(1).value).startsWith(prefix)) found ??= row
    })
    return found
  }

  it('opens the summary with the total, bigger than the sheet title', async () => {
    const headline = await headlineOf('Ամփոփում', 'Ընդամենը՝')
    expect(headline?.getCell(1).value).toBe('Ընդամենը՝ Վարորդները պետք է վճարեն 320 ֏')
    expect(headline?.font).toMatchObject({ bold: true, size: 18 })
  })

  it('opens a driver sheet with his own total', async () => {
    const headline = await headlineOf('Արամ', 'Արդյունք՝')
    expect(headline?.getCell(1).value).toBe('Արդյունք՝ Դու պետք է վճարես ադմինին 1600 ֏')
    expect(headline?.font).toMatchObject({ bold: true, size: 18 })
  })

  it('reads a job from the driver side: when it was sent, the route, what is due and whether it is settled', () => {
    expect(executedJob(shared as never)).toEqual({
      sentAt: '03.12.2026, 14:00',
      route: 'Կոմիտաս 5 → Աբովյան',
      source: 'Վարորդ',
      orderAmount: 20000,
      due: 1600,
      status: 'Չվճարված',
      state: 'open',
    })
    expect(executedJob(gorsJob as never).status).toBe('Վճարված 04.12.2026')
    expect(executedJob(noAmount as never)).toMatchObject({ orderAmount: null, due: null, status: 'Գումար չկա', state: 'no-amount' })
    expect(sentJob(shared as never)).toMatchObject({ due: 1280, status: 'Չտրված' })
  })

  it('tells the driver and the admin who pays whom', () => {
    expect(driverVerdict(1600, 0)).toBe('Դու պետք է վճարես ադմինին 1600 ֏')
    expect(driverVerdict(1000, 1280)).toBe('Ադմինը պետք է վճարի քեզ 280 ֏')
    expect(driverVerdict(500, 500)).toBe('Հաշվարկը փակ է')
    expect(adminVerdict(1600, 0)).toBe('Վարորդը պետք է վճարի 1600 ֏')
    expect(totalVerdict(1600, 1280)).toBe('Վարորդները պետք է վճարեն 320 ֏')
  })

  it('writes a summary sheet first, then one sheet per driver', async () => {
    const sheets = await sheetRows({ period: { from: '2026-12-01', to: '2026-12-31' } })
    expect(Object.keys(sheets)).toEqual(['Ամփոփում', 'Արամ', 'Գոռ'])
    const summary = sheets['Ամփոփում']!
    expect(summary.find((row) => row[0] === 'Ժամանակահատված')).toEqual(['Ժամանակահատված', '01.12.2026 – 31.12.2026'])
    expect(summary.find((row) => row[0] === 'Արամ')).toEqual(['Արամ', '+37491000001', 2, 1600, 0, 0, 'Վարորդը պետք է վճարի 1600 ֏'])
    expect(summary.find((row) => row[0] === 'Գոռ')).toEqual(['Գոռ', '+37491000005', 1, 0, 1, 1280, 'Ադմինը պետք է վճարի 1280 ֏'])
    expect(summary.at(-1)).toEqual(['Ընդամենը', '', '', 1600, '', 1280, 'Վարորդները պետք է վճարեն 320 ֏'])
  })

  it('shows the driver his name and phone once, his two sides, and the net only when both exist', async () => {
    const sheets = await sheetRows()
    const gorSheet = sheets['Գոռ']!
    expect(gorSheet.slice(0, 2)).toEqual([['Գոռ'], ['+37491000005']])
    const flat = gorSheet.map((row) => row[0])
    expect(flat).toContain('Ադմինը ուղարկել է քեզ')
    expect(flat).toContain('Դու ուղարկել ես ադմինին')
    // His sent job does not say who did it.
    expect(gorSheet.some((row) => row.includes('Արամ'))).toBe(false)
    expect(gorSheet.find((row) => row[0] === 'Դու պետք է վճարես ադմինին, ֏')?.[4]).toBe(0)
    expect(gorSheet.find((row) => row[0] === 'Ադմինը պետք է վճարի քեզ, ֏')?.[4]).toBe(1280)
    expect(flat.at(-1)).toBe('Արդյունք՝ Ադմինը պետք է վճարի քեզ 1280 ֏')

    const aramSheet = sheets['Արամ']!
    expect(aramSheet.map((row) => row[0])).not.toContain('Դու ուղարկել ես ադմինին')
    expect(aramSheet.at(-1)).toEqual(['Դու պետք է վճարես ադմինին, ֏', '', '', '', 1600])
  })

  it('gives one driver only his own sheet, with no summary', async () => {
    expect(Object.keys(await sheetRows({ towTruckId: 5 }))).toEqual(['Գոռ'])
  })
})

describe('reportPeriod', () => {
  it('is all time when no day is given', () => {
    expect(reportPeriod()).toBeUndefined()
  })

  it('takes both days, in order', () => {
    expect(reportPeriod('2026-11-01', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(reportPeriod('2026-11-05', '2026-11-05')).toEqual({ from: '2026-11-05', to: '2026-11-05' })
  })

  it('refuses one day alone, a day that does not exist, and a reversed range', () => {
    expect(() => reportPeriod('2026-11-01')).toThrow(BadRequestException)
    expect(() => reportPeriod('2026-02-30', '2026-03-01')).toThrow(BadRequestException)
    expect(() => reportPeriod('2026-13-01', '2026-13-02')).toThrow(BadRequestException)
    expect(() => reportPeriod('2026-11-30', '2026-11-01')).toThrow(BadRequestException)
  })
})

describe('ExportReferralsQuery', () => {
  const errors = (input: Record<string, unknown>) =>
    validateSync(plainToInstance(ExportReferralsQuery, input)).map((error) => error.property)

  it('accepts the dialog choices', () => {
    expect(errors({ status: 'unpaid', from: '2026-11-01', to: '2026-11-30', towTruckId: '5' })).toEqual([])
    expect(errors({})).toEqual([])
  })

  it('refuses an unknown status and a day in another shape', () => {
    expect(errors({ status: 'overdue' })).toContain('status')
    expect(errors({ from: '01.11.2026' })).toContain('from')
  })
})

describe('ReferralsService.exportReport', () => {
  it('asks the repository for the window in Armenia days, and the one driver', async () => {
    const list = vi.fn(async () => [])
    const service = new ReferralsService({ list } as never, COMMISSION)
    await service.exportReport({ status: 'unpaid', from: '2026-11-01', to: '2026-11-30', towTruckId: 5 })
    expect(list).toHaveBeenCalledWith(
      {
        status: 'unpaid',
        towTruckId: 5,
        createdAt: { gte: new Date('2026-10-31T20:00:00.000Z'), lt: new Date('2026-11-30T20:00:00.000Z') },
      },
      expect.any(Number),
    )
  })
})

describe('ReferralsService.exportReport — the page filters (2026-12-19)', () => {
  it('passes the source, side and search on, exactly as the list does', async () => {
    const list = vi.fn(async () => [])
    const service = new ReferralsService({ list } as never, COMMISSION)
    await service.exportReport({ status: 'unpaid', source: 'ADMIN', role: 'executor', search: '  Հակոբ ' } as never)
    expect(list).toHaveBeenCalledWith({ status: 'unpaid', towTruckId: undefined, source: 'ADMIN', role: 'executor', search: 'Հակոբ' }, expect.any(Number))
  })

  it('accepts every status of the list page', async () => {
    const { validate } = await import('class-validator')
    const { plainToInstance } = await import('class-transformer')
    const { ExportReferralsQuery } = await import('../src/referrals/dto/export-referrals.query')
    for (const status of ['unpaid', 'no-amount', 'paid']) {
      expect(await validate(plainToInstance(ExportReferralsQuery, { status, source: 'SITE', role: 'referrer', search: 'x' }))).toEqual([])
    }
    expect(await validate(plainToInstance(ExportReferralsQuery, { role: 'boss' }))).not.toEqual([])
  })
})

describe('ReferralsRepository.list — one driver, either side', () => {
  const whereOf = async (filters: Record<string, unknown>) => {
    const findMany = vi.fn(async () => [])
    await new ReferralsRepository({ dispatchReferral: { findMany } } as never).list(filters as never, 10)
    return (findMany.mock.calls as unknown as [{ where: unknown }][])[0]![0].where
  }

  it('matches a driver as the one who did the job or the one who sent it', async () => {
    expect(await whereOf({ towTruckId: 5 })).toEqual({ AND: [{ archivedAt: null, cancelledAt: null }, { OR: [{ towTruckId: 5 }, { referrerTowTruckId: 5 }] }] })
  })

  it('narrows to the days asked for', async () => {
    const createdAt = { gte: new Date('2026-10-31T20:00:00Z'), lt: new Date('2026-11-30T20:00:00Z') }
    expect(await whereOf({ createdAt })).toEqual({ AND: [{ archivedAt: null, cancelledAt: null }, { createdAt }] })
  })

  it('narrows to one side when asked', async () => {
    expect(await whereOf({ towTruckId: 5, role: 'executor' })).toEqual({ AND: [{ archivedAt: null, cancelledAt: null }, { towTruckId: 5 }] })
    expect(await whereOf({ towTruckId: 5, role: 'referrer' })).toEqual({ AND: [{ archivedAt: null, cancelledAt: null }, { referrerTowTruckId: 5 }] })
  })
})

describe('archived jobs (2026-12-15)', () => {
  const whereOf = async (filters: Record<string, unknown>) => {
    const findMany = vi.fn(async () => [])
    await new ReferralsRepository({ dispatchReferral: { findMany } } as never).list(filters as never, 10)
    return (findMany.mock.calls as unknown as [{ where: unknown }][])[0]![0].where
  }

  it('are out of every admin list, even with no filter at all', async () => {
    expect(await whereOf({})).toEqual({ AND: [{ archivedAt: null, cancelledAt: null }] })
    expect(await whereOf({ status: 'no-amount' })).toEqual({ AND: [{ archivedAt: null, cancelledAt: null }, { orderAmount: null }] })
  })

  it('archiving touches only jobs with no amount that are not archived yet', async () => {
    const updateMany = vi.fn(async () => ({ count: 118 }))
    const now = new Date('2026-12-15T18:00:00Z')
    const archived = await new ReferralsRepository({ dispatchReferral: { updateMany } } as never).archiveWithoutAmount(now)
    expect(archived).toBe(118)
    expect(updateMany).toHaveBeenCalledWith({ where: { orderAmount: null, archivedAt: null, cancelledAt: null }, data: { archivedAt: now } })
  })

  it("still count in the driver's own numbers", async () => {
    const groupBy = vi.fn(async () => [])
    await new ReferralsRepository({ dispatchReferral: { groupBy } } as never).countBySource(7)
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { towTruckId: 7, cancelledAt: null } }))
  })
})

describe('ReferralsRepository.countBySource', () => {
  it('splits the count by where the job came from, zero for a source with none', async () => {
    const groupBy = vi.fn(async () => [{ source: 'SITE', _count: { _all: 3 } }])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy } } as never)
    expect(await repository.countBySource(7)).toEqual({ site: 3, admin: 0 })
  })

  it('counts a job another driver sent as one the admin gave out', async () => {
    const groupBy = vi.fn(async () => [
      { source: 'ADMIN', _count: { _all: 2 } },
      { source: 'DRIVER', _count: { _all: 1 } },
    ])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy } } as never)
    expect(await repository.countBySource(7)).toEqual({ site: 0, admin: 3 })
  })

  it('narrows to the window when one is given', async () => {
    const groupBy = vi.fn(async () => [])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy } } as never)
    const range = { gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2026-12-02T00:00:00Z') }
    await repository.countBySource(7, range)
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { towTruckId: 7, cancelledAt: null, createdAt: range } }),
    )
  })
})

describe('ReferralsService.balances', () => {
  it('nets each referring driver and puts the biggest open balance first', async () => {
    const driverBalances = vi.fn(async () => [
      { towTruckId: 1, name: 'Արամ', phone: '+37491000001', received: 3, sent: 1, owesUs: 2000, weOwe: 800 },
      { towTruckId: 2, name: 'Գոռ', phone: '+37491000002', received: 0, sent: 4, owesUs: 0, weOwe: 3200 },
    ])
    const service = new ReferralsService({ driverBalances } as never, COMMISSION)
    const result = await service.balances()
    expect(result.map((r) => [r.name, r.net])).toEqual([
      ['Գոռ', -3200],
      ['Արամ', 1200],
    ])
  })
})


describe('drivers who owe us (2026-12-19)', () => {
  it('lists only drivers with an unpaid commission, biggest debt first', async () => {
    const debtorBalances = vi.fn(async () => [
      { towTruckId: 1, name: 'Արամ', phone: '+37491000001', received: 2, sent: 0, owesUs: 1600, weOwe: 0 },
      { towTruckId: 2, name: 'Գոռ', phone: '+37491000002', received: 5, sent: 1, owesUs: 4000, weOwe: 800 },
    ])
    const result = await new ReferralsService({ debtorBalances } as never, COMMISSION).debtors()
    expect(result.map((r) => [r.name, r.owesUs, r.net])).toEqual([
      ['Գոռ', 4000, 3200],
      ['Արամ', 1600, 1600],
    ])
  })

  it('picks the debtors from unpaid, not-cancelled commissions and builds the same row as the referrers list', async () => {
    const groupBy = vi.fn(async (args: { by: string[]; _sum?: unknown }) => {
      if (args.by[0] === 'towTruckId' && args._sum) {
        // first call: who owes; later: the owed sum per driver
        return [{ towTruckId: 4, _sum: { commission: 2400 } }, { towTruckId: 9, _sum: { commission: 0 } }]
      }
      if (args.by[0] === 'towTruckId') return [{ towTruckId: 4, _count: { _all: 3 } }]
      return []
    })
    const findMany = vi.fn(async () => [{ id: 4, driverName: 'Վահե', companyName: null, phone: '+37491000004' }])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy }, towTruck: { findMany } } as never)
    const rows = await repository.debtorBalances()
    expect(groupBy.mock.calls[0]![0]).toMatchObject({
      by: ['towTruckId'],
      where: { AND: [{ commission: { not: null }, commissionPaidAt: null }, { cancelledAt: null }] },
    })
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [4] } } }))
    expect(rows).toEqual([{ towTruckId: 4, name: 'Վահե', phone: '+37491000004', received: 3, sent: 0, owesUs: 2400, weOwe: 0 }])
  })

  it('asks nothing more when nobody owes', async () => {
    const groupBy = vi.fn(async () => [])
    const findMany = vi.fn()
    const rows = await new ReferralsRepository({ dispatchReferral: { groupBy }, towTruck: { findMany } } as never).debtorBalances()
    expect(rows).toEqual([])
    expect(findMany).not.toHaveBeenCalled()
  })
})

describe('re-assigning and cancelling a job (2026-12-16)', () => {
  const service = (repository: Record<string, unknown>) => new ReferralsService(repository as never, COMMISSION)

  it('moves a job to another driver and source, with no money involved', async () => {
    const setParties = vi.fn(async () => referralRow({ towTruckId: 5, source: 'ADMIN' }))
    const result = await service({ find: vi.fn(async () => referralRow()), setParties }).setParties(9, { towTruckId: 5, source: 'ADMIN' } as never, 1)
    expect(setParties).toHaveBeenCalledWith(9, { towTruckId: 5, source: 'ADMIN', referrerTowTruckId: null, referrerShare: null })
    expect(result.towTruckId).toBe(5)
  })

  it('recomputes the money for the new hands: a referrer brings his share with him', async () => {
    const setParties = vi.fn(async () => referralRow({ orderAmount: 20000, commission: 1600, referrerTowTruckId: 7, referrerShare: 1300 }))
    await service({ find: vi.fn(async () => referralRow({ orderAmount: 20000, commission: 1600 })), setParties }).setParties(
      9,
      { towTruckId: 3, source: 'DRIVER', referrerTowTruckId: 7 } as never,
      1,
    )
    const values = (setParties.mock.calls as unknown as [number, Record<string, unknown>][])[0]![1]
    expect(values).toMatchObject({ source: 'DRIVER', referrerTowTruckId: 7, commission: 1600 })
    expect(values.referrerShare).toBeGreaterThan(0)
  })

  it('drops the referrer and his share when the source is no longer «from a driver»', async () => {
    const setParties = vi.fn(async () => referralRow())
    await service({
      find: vi.fn(async () => referralRow({ source: 'DRIVER', orderAmount: 20000, commission: 1600, referrerTowTruckId: 7, referrerShare: 1300 })),
      setParties,
    }).setParties(9, { towTruckId: 3, source: 'SITE', referrerTowTruckId: 7 } as never, 1)
    expect(setParties).toHaveBeenCalledWith(9, expect.objectContaining({ source: 'SITE', referrerTowTruckId: null, referrerShare: null }))
  })

  it('refuses «from a driver» without one, and a driver handing a job to himself', async () => {
    const repository = { find: vi.fn(async () => referralRow()), setParties: vi.fn() }
    await expect(service(repository).setParties(9, { towTruckId: 3, source: 'DRIVER' } as never, 1)).rejects.toBeInstanceOf(BadRequestException)
    await expect(service(repository).setParties(9, { towTruckId: 3, source: 'DRIVER', referrerTowTruckId: 3 } as never, 1)).rejects.toBeInstanceOf(BadRequestException)
    expect(repository.setParties).not.toHaveBeenCalled()
  })

  it('refuses once money moved (the guarded write returns nothing), and a missing job', async () => {
    await expect(
      service({ find: vi.fn(async () => referralRow()), setParties: vi.fn(async () => null) }).setParties(9, { towTruckId: 5, source: 'ADMIN' } as never, 1),
    ).rejects.toBeInstanceOf(ConflictException)
    await expect(
      service({ find: vi.fn(async () => null) }).setParties(9, { towTruckId: 5, source: 'ADMIN' } as never, 1),
    ).rejects.toBeInstanceOf(NotFoundException)
  })

  it('cancels while unpaid, refuses after', async () => {
    expect(await service({ find: vi.fn(async () => referralRow()), cancel: vi.fn(async () => true) }).cancel(9, 1)).toEqual({ cancelled: true })
    await expect(service({ find: vi.fn(async () => referralRow()), cancel: vi.fn(async () => false) }).cancel(9, 1)).rejects.toBeInstanceOf(ConflictException)
  })

  it('both writes are guarded in the database: nothing paid on either side, not cancelled', async () => {
    const updateMany = vi.fn(async () => ({ count: 0 }))
    const repository = new ReferralsRepository({ dispatchReferral: { updateMany } } as never)
    const open = { id: 9, cancelledAt: null, commissionPaidAt: null, referrerSharePaidAt: null }
    await repository.setParties(9, { towTruckId: 5, source: 'ADMIN', referrerTowTruckId: null })
    await repository.cancel(9, 1, new Date('2026-12-16T10:00:00Z'))
    const calls = updateMany.mock.calls as unknown as [{ where: unknown; data: unknown }][]
    expect(calls[0]![0].where).toEqual(open)
    expect(calls[1]![0]).toEqual({ where: open, data: { cancelledAt: new Date('2026-12-16T10:00:00Z'), cancelledByUserId: 1 } })
  })

  it("a cancelled job leaves the driver's own counts too", async () => {
    const groupBy = vi.fn(async () => [])
    const repository = new ReferralsRepository({ dispatchReferral: { groupBy } } as never)
    await repository.statsFor([3])
    await repository.unpaidCommissionByTowTruck([3])
    for (const [args] of groupBy.mock.calls as unknown as [{ where: Record<string, unknown> }][]) {
      expect(args.where.cancelledAt).toBeNull()
    }
  })
})


describe('settling a driver from his card (2026-12-19)', () => {
  const now = new Date('2026-12-19T08:00:00Z')
  const repo = (open: { id: number; commission: number | null; referrerShare: number | null }[]) => {
    const findMany = vi.fn(async () => open)
    const updateMany = vi.fn(async () => ({ count: open.length }))
    return { repository: new ReferralsRepository({ dispatchReferral: { findMany, updateMany } } as never), findMany, updateMany }
  }

  it('marks every open commission of the driver paid, only those ids and only if still unpaid', async () => {
    const { repository, findMany, updateMany } = repo([{ id: 1, commission: 1000, referrerShare: null }, { id: 2, commission: 2200, referrerShare: 900 }])
    expect(await repository.settleDriver(4, 'commission', 3200, now)).toEqual({ count: 2, amount: 3200 })
    const where = { AND: [{ towTruckId: 4 }, { commission: { not: null }, commissionPaidAt: null }, { archivedAt: null }, { cancelledAt: null }] }
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where }))
    expect(updateMany).toHaveBeenCalledWith({ where: { AND: [{ id: { in: [1, 2] } }, where] }, data: { commissionPaidAt: now } })
  })

  it('settles our shares on the jobs he sent us', async () => {
    const { repository, updateMany } = repo([{ id: 7, commission: 1600, referrerShare: 1280 }])
    expect(await repository.settleDriver(5, 'share', 1280, now)).toEqual({ count: 1, amount: 1280 })
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ AND: expect.arrayContaining([{ id: { in: [7] } }]) }), data: { referrerSharePaidAt: now } }),
    )
  })

  it('refuses and writes nothing when the sum is not the one confirmed, or nothing is open', async () => {
    const changed = repo([{ id: 1, commission: 1000, referrerShare: null }])
    expect(await changed.repository.settleDriver(4, 'commission', 3200, now)).toBeNull()
    expect(changed.updateMany).not.toHaveBeenCalled()
    const none = repo([])
    expect(await none.repository.settleDriver(4, 'commission', 1000, now)).toBeNull()
  })

  it('turns a refusal into a conflict the admin can read', async () => {
    const service = new ReferralsService({ settleDriver: vi.fn(async () => null) } as never, COMMISSION)
    await expect(service.settleDriver({ towTruckId: 4, side: 'commission', expectedAmount: 1000 }, 1)).rejects.toThrow('Գումարը փոխվել է')
  })
})

describe('the 1 / 7 / 30 day window (2026-12-19)', () => {
  it('is Armenia calendar days, today included', async () => {
    const { lastArmeniaDays } = await import('../src/referrals/referrals.service')
    const now = new Date('2026-12-19T22:30:00Z') // already 20 Dec in Yerevan
    expect(lastArmeniaDays(1, now)).toEqual({ gte: new Date('2026-12-19T20:00:00Z'), lt: new Date('2026-12-20T20:00:00Z') })
    expect(lastArmeniaDays(7, now).gte).toEqual(new Date('2026-12-13T20:00:00Z'))
  })

  it('narrows the list, the totals and the period numbers alike', async () => {
    const list = vi.fn(async () => [])
    const summary = vi.fn(async () => ({ noAmount: 0, unpaidCount: 0, unpaidTotal: 0, sharesOwed: 0 }))
    const periodStats = vi.fn(async () => ({}))
    await new ReferralsService({ list, summary, periodStats } as never, COMMISSION).list({ days: 7 } as never)
    for (const call of [list, summary, periodStats]) {
      expect((call.mock.calls as unknown as [{ createdAt?: unknown }][])[0]![0].createdAt).toEqual({ gte: expect.any(Date), lt: expect.any(Date) })
    }
  })

  it('counts the work done, paid or not', async () => {
    const groupBy = vi.fn(async () => [{ source: 'ADMIN', _count: { _all: 3 } }, { source: 'DRIVER', _count: { _all: 1 } }])
    const aggregate = vi
      .fn()
      .mockResolvedValueOnce({ _sum: { orderAmount: 50000, commission: 4000, referrerShare: 800 } })
      .mockResolvedValueOnce({ _sum: { commission: 1000 } })
    const stats = await new ReferralsRepository({ dispatchReferral: { groupBy, aggregate } } as never).periodStats({})
    expect(stats).toEqual({
      orders: 4,
      bySource: { ADMIN: 3, SITE: 0, DRIVER: 1 },
      orderTotal: 50000,
      commission: 4000,
      commissionPaid: 1000,
      shares: 800,
      ourNet: 3200,
    })
  })

  it('accepts only 1, 7 or 30', () => {
    const errors = (days: string) => validateSync(plainToInstance(ListReferralsQuery, { days })).map((e) => e.property)
    expect(errors('7')).toEqual([])
    expect(errors('5')).toContain('days')
  })
})


describe('correcting where from → where to (2026-12-19)', () => {
  it('writes the words on any job not cancelled, paid ones included', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }))
    const findUnique = vi.fn(async () => referralRow({ routeFrom: 'Աբովյան', routeTo: 'Միկրո' }))
    const repository = new ReferralsRepository({ dispatchReferral: { updateMany, findUnique } } as never)
    await repository.setRoute(9, 'Աբովյան', 'Միկրո')
    expect(updateMany).toHaveBeenCalledWith({ where: { id: 9, cancelledAt: null }, data: { routeFrom: 'Աբովյան', routeTo: 'Միկրո' } })
  })

  it('an empty «to» clears it; a cancelled job is a conflict, a missing one a 404', async () => {
    const setRoute = vi.fn(async () => referralRow({ routeFrom: 'Աբովյան' }))
    await new ReferralsService({ setRoute } as never, COMMISSION).setRoute(9, { routeFrom: 'Աբովյան', routeTo: '' })
    expect(setRoute).toHaveBeenCalledWith(9, 'Աբովյան', null)
    const refused = (found: unknown) => new ReferralsService({ setRoute: vi.fn(async () => null), find: vi.fn(async () => found) } as never, COMMISSION)
    await expect(refused(referralRow()).setRoute(9, { routeFrom: 'x' })).rejects.toThrow('Չեղարկված')
    await expect(refused(null).setRoute(9, { routeFrom: 'x' })).rejects.toThrow('չի գտնվել')
  })

  it('needs a «from», trims both', () => {
    const dto = plainToInstance(SetReferralRouteDto, { routeFrom: '  Աբովյան ', routeTo: ' Միկրո ' })
    expect(validateSync(dto)).toEqual([])
    expect([dto.routeFrom, dto.routeTo]).toEqual(['Աբովյան', 'Միկրո'])
    expect(validateSync(plainToInstance(SetReferralRouteDto, { routeFrom: '   ' })).map((e) => e.property)).toContain('routeFrom')
  })
})
