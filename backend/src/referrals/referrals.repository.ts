import { Injectable } from '@nestjs/common'
import type { DispatchReferral, Prisma, ReferralSource } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { ReferralLocationType } from './dto/create-referral.dto'

/** Per-driver referral totals, in one grouped pass */
export interface ReferralStatsRow {
  towTruckId: number
  total: number
  lastReferralAt: Date
}

export interface ReferralFilters {
  status?: 'no-amount' | 'unpaid' | 'paid'
  towTruckId?: number
  search?: string
}

const WITH_DRIVER = {
  towTruck: { select: { driverName: true, companyName: true, phone: true } },
} satisfies Prisma.DispatchReferralInclude

export type ReferralWithDriver = Prisma.DispatchReferralGetPayload<{ include: typeof WITH_DRIVER }>

function referralWhere(filters: ReferralFilters): Prisma.DispatchReferralWhereInput {
  const where: Prisma.DispatchReferralWhereInput = {}
  if (filters.status === 'no-amount') where.orderAmount = null
  if (filters.status === 'unpaid') Object.assign(where, { commission: { not: null }, commissionPaidAt: null })
  if (filters.status === 'paid') where.commissionPaidAt = { not: null }
  if (filters.towTruckId) where.towTruckId = filters.towTruckId
  if (filters.search) {
    where.towTruck = {
      OR: [
        { driverName: { contains: filters.search, mode: 'insensitive' } },
        { companyName: { contains: filters.search, mode: 'insensitive' } },
        { phone: { contains: filters.search } },
      ],
    }
  }
  return where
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
    orderAmount?: number
    commission?: number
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
  ): Promise<{ noAmount: number; unpaidCount: number; unpaidTotal: number }> {
    const [noAmount, unpaid] = await Promise.all([
      this.prisma.dispatchReferral.count({ where: referralWhere({ ...filters, status: 'no-amount' }) }),
      this.prisma.dispatchReferral.aggregate({
        where: referralWhere({ ...filters, status: 'unpaid' }),
        _count: { _all: true },
        _sum: { commission: true },
      }),
    ])
    return { noAmount, unpaidCount: unpaid._count._all, unpaidTotal: unpaid._sum.commission ?? 0 }
  }

  /** Refused (null) once the commission is paid — a paid amount is history */
  async setAmount(id: number, orderAmount: number, commission: number): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, commissionPaidAt: null },
      data: { orderAmount, commission },
    })
    return count === 0 ? null : this.find(id)
  }

  /** Refused (null) while no commission is set */
  async setPaid(id: number, paidAt: Date | null): Promise<ReferralWithDriver | null> {
    const { count } = await this.prisma.dispatchReferral.updateMany({
      where: { id, commission: { not: null } },
      data: { commissionPaidAt: paidAt },
    })
    return count === 0 ? null : this.find(id)
  }

  async unpaidCommissionByTowTruck(towTruckIds: number[]): Promise<Map<number, number>> {
    if (towTruckIds.length === 0) return new Map()
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds }, commission: { not: null }, commissionPaidAt: null },
      _sum: { commission: true },
    })
    return new Map(rows.map((row) => [row.towTruckId, row._sum.commission ?? 0]))
  }

  async statsFor(towTruckIds: number[]): Promise<Map<number, ReferralStatsRow>> {
    if (towTruckIds.length === 0) return new Map()
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['towTruckId'],
      where: { towTruckId: { in: towTruckIds } },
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

  /** Per source, inside a half-open instant window or over all time. Analytics converts its date keys at its own boundary. */
  async countBySource(towTruckId: number, range?: { gte: Date; lt: Date }): Promise<{ site: number; admin: number }> {
    const rows = await this.prisma.dispatchReferral.groupBy({
      by: ['source'],
      where: { towTruckId, ...(range ? { createdAt: { gte: range.gte, lt: range.lt } } : {}) },
      _count: { _all: true },
    })
    const count = (source: ReferralSource): number => rows.find((row) => row.source === source)?._count._all ?? 0
    return { site: count('SITE'), admin: count('ADMIN') }
  }
}
