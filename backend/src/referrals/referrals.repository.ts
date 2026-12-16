import { Injectable } from '@nestjs/common'
import type { DispatchReferral, Prisma, ReferralSource } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { ReferralLocationType } from './dto/create-referral.dto'
import type { ReferralRole } from './referrals.types'

/** One driver's account with us: jobs each way and what is still open on each side */
export interface ReferralBalanceRow {
  towTruckId: number
  name: string
  phone: string
  /** Jobs we gave him */
  received: number
  /** Jobs he handed to us */
  sent: number
  /** Commission he still owes us */
  owesUs: number
  /** Shares we still owe him */
  weOwe: number
}

/** Per-driver referral totals, in one grouped pass */
export interface ReferralStatsRow {
  towTruckId: number
  total: number
  lastReferralAt: Date
}

export interface ReferralFilters {
  /** `open` = `unpaid` plus the jobs still waiting for an amount */
  status?: 'no-amount' | 'unpaid' | 'open' | 'paid'
  /** Created within this window */
  createdAt?: { gte: Date; lt: Date }
  source?: ReferralSource
  /** A driver on either side — the one who did the job or the one who handed it to us */
  towTruckId?: number
  search?: string
  /** Narrows `towTruckId`/`search` to one side: jobs we gave the driver, or jobs the driver sent us */
  role?: ReferralRole
}

const DRIVER_SELECT = { select: { driverName: true, companyName: true, phone: true } } as const

const WITH_DRIVER = {
  towTruck: DRIVER_SELECT,
  referrer: DRIVER_SELECT,
} satisfies Prisma.DispatchReferralInclude

export type ReferralWithDriver = Prisma.DispatchReferralGetPayload<{ include: typeof WITH_DRIVER }>

/**
 * Every read of DispatchReferral states this (2026-12-16): a cancelled job was
 * a mistake, so it counts nowhere — not in a list, a total, a balance, the
 * report or a driver's own numbers.
 */
const NOT_CANCELLED = { cancelledAt: null } satisfies Prisma.DispatchReferralWhereInput

/**
 * A job whose money has not moved yet: neither the commission nor the
 * referrer's share is marked paid. Only such a job may change hands or be
 * cancelled — a paid one is history.
 */
const OPEN_FOR_CHANGES = {
  cancelledAt: null,
  commissionPaidAt: null,
  referrerSharePaidAt: null,
} satisfies Prisma.DispatchReferralWhereInput

const COMMISSION_OWED: Prisma.DispatchReferralWhereInput = { commission: { not: null }, commissionPaidAt: null }
const SHARE_OWED: Prisma.DispatchReferralWhereInput = { referrerShare: { not: null }, referrerSharePaidAt: null }

/** "Unpaid" is either side still open: the driver owes the commission, or we owe the referrer their share */
function referralWhere(filters: ReferralFilters): Prisma.DispatchReferralWhereInput {
  // Archived jobs are out of every admin list, count and report
  const and: Prisma.DispatchReferralWhereInput[] = [{ archivedAt: null, cancelledAt: null }]
  if (filters.status === 'no-amount') and.push({ orderAmount: null })
  if (filters.status === 'unpaid') and.push({ OR: [COMMISSION_OWED, SHARE_OWED] })
  if (filters.status === 'open') and.push({ OR: [{ orderAmount: null }, COMMISSION_OWED, SHARE_OWED] })
  if (filters.status === 'paid') {
    and.push({ commissionPaidAt: { not: null } }, { OR: [{ referrerShare: null }, { referrerSharePaidAt: { not: null } }] })
  }
  if (filters.source) and.push({ source: filters.source })
  if (filters.createdAt) and.push({ createdAt: filters.createdAt })
  if (filters.towTruckId) {
    const executor = { towTruckId: filters.towTruckId }
    const referrer = { referrerTowTruckId: filters.towTruckId }
    and.push(filters.role === 'executor' ? executor : filters.role === 'referrer' ? referrer : { OR: [executor, referrer] })
  }
  if (filters.search) {
    const driver: Prisma.TowTruckWhereInput = {
      OR: [
        { driverName: { contains: filters.search, mode: 'insensitive' } },
        { companyName: { contains: filters.search, mode: 'insensitive' } },
        { phone: { contains: filters.search } },
      ],
    }
    const executor = { towTruck: driver }
    const referrer = { referrer: driver }
    and.push(filters.role === 'executor' ? executor : filters.role === 'referrer' ? referrer : { OR: [executor, referrer] })
  }
  return { AND: and }
}

/** All DispatchReferral database access lives here */
@Injectable()
export class ReferralsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: {
    towTruckId: number
    locationSlug?: string
    locationName?: string
    locationType?: ReferralLocationType
    adminUserId: number
    source: ReferralSource
    referrerTowTruckId?: number
    orderAmount?: number
    commission?: number
    referrerShare?: number
    routeFrom?: string
    routeTo?: string
  }): Promise<DispatchReferral> {
    return this.prisma.dispatchReferral.create({ data })
  }

  list(filters: ReferralFilters, limit: number): Promise<ReferralWithDriver[]> {
    return this.prisma.dispatchReferral.findMany({
      where: referralWhere(filters),
      include: WITH_DRIVER,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    })
  }

  find(id: number): Promise<ReferralWithDriver | null> {
    return this.prisma.dispatchReferral.findUnique({ where: { id }, include: WITH_DRIVER })
  }

  async summary(
    filters: Omit<ReferralFilters, 'status'>,
  ): Promise<{ noAmount: number; unpaidCount: number; unpaidTotal: number; sharesOwed: number }> {
    const base = referralWhere(filters)
    const [noAmount, unpaidCount, commission, shares] = await Promise.all([
      this.prisma.dispatchReferral.count({ where: referralWhere({ ...filters, status: 'no-amount' }) }),
      this.prisma.dispatchReferral.count({ where: referralWhere({ ...filters, status: 'unpaid' }) }),
      this.prisma.dispatchReferral.aggregate({ where: { AND: [base, COMMISSION_OWED] }, _sum: { commission: true } }),
      this.prisma.dispatchReferral.aggregate({ where: { AND: [base, SHARE_OWED] }, _sum: { referrerShare: true } }),
    ])
    return {
      noAmount,
      unpaidCount,
      unpaidTotal: commission._sum.commission ?? 0,
      sharesOwed: shares._sum.referrerShare ?? 0,
    }
  }

  /**
   * Sets aside every job still waiting for an amount (2026-12-15) — the old
   * ones nobody will ever fill in. One statement, so a job that gets its
   * amount at the same moment is either archived or kept, never half of both.
   * A job WITH an amount is never touched: money owed is not archived.
   */
  async archiveWithoutAmount(now: Date): Promise<number> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { orderAmount: null, archivedAt: null, cancelledAt: null },
      data: { archivedAt: now },
    })
    return count
  }

  /**
   * Who did the job, where it came from and who handed it to us (2026-12-16),
   * with the money recomputed for the new hands. Refused (null) once either
   * side of the money is paid, or the job is cancelled — one conditional write,
   * so a «paid» click landing at the same moment cannot be overwritten.
   */
  async setParties(
    id: number,
    values: {
      towTruckId: number
      source: ReferralSource
      referrerTowTruckId: number | null
      commission?: number
      referrerShare?: number | null
    },
  ): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, ...OPEN_FOR_CHANGES },
      data: values,
    })
    return count === 0 ? null : this.find(id)
  }

  /** Refused (null) once any money on it is paid, or if already cancelled */
  async cancel(id: number, adminUserId: number, now: Date): Promise<boolean> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, ...OPEN_FOR_CHANGES },
      data: { cancelledAt: now, cancelledByUserId: adminUserId },
    })
    return count > 0
  }

  /** Refused (null) once the commission is paid — a paid amount is history */
  async setAmount(
    id: number,
    values: { orderAmount: number; commission: number; referrerShare: number | null },
  ): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, commissionPaidAt: null, ...NOT_CANCELLED },
      data: values,
    })
    return count === 0 ? null : this.find(id)
  }

  /** Refused (null) while no commission is set */
  async setPaid(id: number, paidAt: Date | null): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, commission: { not: null }, ...NOT_CANCELLED },
      data: { commissionPaidAt: paidAt },
    })
    return count === 0 ? null : this.find(id)
  }

  /** Refused (null) while there is no share to settle */
  async setReferrerSharePaid(id: number, paidAt: Date | null): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, referrerShare: { not: null }, ...NOT_CANCELLED },
      data: { referrerSharePaidAt: paidAt },
    })
    return count === 0 ? null : this.find(id)
  }

  async unpaidCommissionByTowTruck(towTruckIds: number[]): Promise<Map<number, number>> {
    if (towTruckIds.length === 0) return new Map()
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds }, commission: { not: null }, commissionPaidAt: null, ...NOT_CANCELLED },
      _sum: { commission: true },
    })
    return new Map(rows.map((row) => [row.towTruckId, row._sum.commission ?? 0]))
  }

  /**
   * Every driver who has handed us a job, with both sides of the account: how
   * many jobs went each way, the commission he still owes us and the shares we
   * still owe him.
   */
  async driverBalances(): Promise<ReferralBalanceRow[]> {
    const referrers = await this.prisma.dispatchReferral.groupBy({
      by: ['referrerTowTruckId'],
      where: { referrerTowTruckId: { not: null }, ...NOT_CANCELLED },
      _count: { _all: true },
    })
    const sent = new Map(referrers.flatMap((row) => (row.referrerTowTruckId === null ? [] : [[row.referrerTowTruckId, row._count._all] as const])))
    const ids = [...sent.keys()]
    if (ids.length === 0) return []
    const [received, owed, shares, drivers] = await Promise.all([
      this.prisma.dispatchReferral.groupBy({ by: ['towTruckId'], where: { towTruckId: { in: ids }, ...NOT_CANCELLED }, _count: { _all: true } }),
      this.prisma.dispatchReferral.groupBy({
        by: ['towTruckId'],
        where: { AND: [{ towTruckId: { in: ids } }, COMMISSION_OWED, NOT_CANCELLED] },
        _sum: { commission: true },
      }),
      this.prisma.dispatchReferral.groupBy({
        by: ['referrerTowTruckId'],
        where: { AND: [{ referrerTowTruckId: { in: ids } }, SHARE_OWED, NOT_CANCELLED] },
        _sum: { referrerShare: true },
      }),
      this.prisma.towTruck.findMany({ where: { id: { in: ids } }, select: { id: true, driverName: true, companyName: true, phone: true } }),
    ])
    const receivedBy = new Map(received.map((row) => [row.towTruckId, row._count._all]))
    const owedBy = new Map(owed.map((row) => [row.towTruckId, row._sum.commission ?? 0]))
    const sharesBy = new Map(shares.map((row) => [row.referrerTowTruckId, row._sum.referrerShare ?? 0]))
    return drivers.map((driver) => ({
      towTruckId: driver.id,
      name: driver.companyName ?? driver.driverName,
      phone: driver.phone,
      received: receivedBy.get(driver.id) ?? 0,
      sent: sent.get(driver.id) ?? 0,
      owesUs: owedBy.get(driver.id) ?? 0,
      weOwe: sharesBy.get(driver.id) ?? 0,
    }))
  }

  async statsFor(towTruckIds: number[]): Promise<Map<number, ReferralStatsRow>> {
    if (towTruckIds.length === 0) return new Map()
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds }, ...NOT_CANCELLED },
      _count: { _all: true },
      _max: { createdAt: true },
    })
    const stats = new Map<number, ReferralStatsRow>()
    for (const row of rows) {
      if (row._max.createdAt === null) continue
      stats.set(row.towTruckId, { towTruckId: row.towTruckId, total: row._count._all, lastReferralAt: row._max.createdAt })
    }
    return stats
  }

  /**
   * Per source, inside a half-open instant window or over all time. A job another
   * driver handed to us was still given out by the admin, so it counts as `admin`.
   */
  async countBySource(towTruckId: number, range?: { gte: Date; lt: Date }): Promise<{ site: number; admin: number }> {
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['source'],
      where: { towTruckId, ...NOT_CANCELLED, ...(range ? { createdAt: { gte: range.gte, lt: range.lt } } : {}) },
      _count: { _all: true },
    })
    const count = (source: ReferralSource): number => rows.find((row) => row.source === source)?._count._all ?? 0
    return { site: count('SITE'), admin: count('ADMIN') + count('DRIVER') }
  }
}
