import { Injectable } from '@nestjs/common'
import { ExpiringProduct, PaymentKind, SubscriptionPaymentStatus } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { ExpiringDriver, ExpiringItem } from './expiry-notice.rules'

@Injectable()
export class ExpiryNoticesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Placements a driver PAID for that end inside the window. One an admin gave
   * for free has no payment behind it, so there is no term to warn about.
   */
  async findEndingPromotions(after: Date, before: Date, boughtBefore: Date): Promise<ExpiringItem[]> {
    const window = { gt: after, lt: before }
    const bought = { kind: PaymentKind.PROMOTION, status: SubscriptionPaymentStatus.PAID }
    const trucks = await this.prisma.towTruck.findMany({
      where: {
        isActive: true,
        OR: [{ isFeatured: true, featuredUntil: window }, { areaFeaturedUntil: window }],
        subscriptionPayments: { some: bought, none: { ...bought, createdAt: { gte: boughtBefore } } },
      },
      select: { id: true, isFeatured: true, featuredUntil: true, areaFeaturedUntil: true },
    })
    const ending = (endsAt: Date | null): endsAt is Date => endsAt !== null && endsAt > after && endsAt < before
    return trucks.flatMap((truck) => [
      ...(truck.isFeatured && ending(truck.featuredUntil)
        ? [{ towTruckId: truck.id, product: ExpiringProduct.PROMOTION_HOME, endsAt: truck.featuredUntil }]
        : []),
      ...(ending(truck.areaFeaturedUntil)
        ? [{ towTruckId: truck.id, product: ExpiringProduct.PROMOTION_AREA, endsAt: truck.areaFeaturedUntil }]
        : []),
    ])
  }

  /** Active drivers only: a deactivated one is off the site whether he pays or not */
  async findDrivers(ids: number[]): Promise<Map<number, ExpiringDriver>> {
    if (ids.length === 0) return new Map()
    const drivers = await this.prisma.towTruck.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true, driverName: true, companyName: true, phone: true, telegramChatId: true, worksOnCommission: true },
    })
    return new Map(drivers.map((driver) => [driver.id, driver]))
  }

  /** True for exactly one caller per notice — the unique index decides, not this process's memory */
  async claim(item: ExpiringItem, daysBefore: number): Promise<boolean> {
    const { count } = await this.prisma.expiryNotice.createMany({ data: [{ ...item, daysBefore }], skipDuplicates: true })
    return count === 1
  }
}
