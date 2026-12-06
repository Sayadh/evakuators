import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import type { CreateReferralDto } from './dto/create-referral.dto'
import type { ListReferralsQuery } from './dto/referral-updates.dto'
import { ReferralsRepository, type ReferralFilters, type ReferralWithDriver } from './referrals.repository'
import type { CommissionQuoteApi, ReferralApi, ReferralBalanceApi, ReferralsApi } from './referrals.types'
import { toExcelCsv } from '../common/csv'
import { commissionFor, isPercentCommission, referrerShareFor, type CommissionRule } from '../commission/commission-rule'
import { CommissionService } from '../commission/commission.service'
import { referralExportRows } from './referral-export.rows'

export const REFERRALS_LIST_LIMIT = 300
export const REFERRALS_EXPORT_LIMIT = 10_000

/** The shared rule applied to one price, with the percent when it is the percent band */
export function quoteCommission(amount: number, rule: CommissionRule): CommissionQuoteApi {
  const commission = commissionFor(amount, rule)
  return {
    commission,
    ...(isPercentCommission(amount, rule) ? { commissionPercent: rule.percent } : {}),
    referrerShare: referrerShareFor(commission, rule),
  }
}

export function toReferralApi(referral: ReferralWithDriver, rule: CommissionRule): ReferralApi {
  return {
    id: referral.id,
    towTruckId: referral.towTruckId,
    driverName: referral.towTruck.companyName ?? referral.towTruck.driverName,
    driverPhone: referral.towTruck.phone,
    ...(referral.locationName ? { locationName: referral.locationName } : {}),
    ...(referral.routeFrom ? { routeFrom: referral.routeFrom } : {}),
    ...(referral.routeTo ? { routeTo: referral.routeTo } : {}),
    source: referral.source,
    ...(referral.referrerTowTruckId !== null && referral.referrer
      ? {
          referrer: {
            towTruckId: referral.referrerTowTruckId,
            name: referral.referrer.companyName ?? referral.referrer.driverName,
            phone: referral.referrer.phone,
          },
        }
      : {}),
    ...(referral.orderAmount !== null ? { orderAmount: referral.orderAmount } : {}),
    ...(referral.commission !== null ? { commission: referral.commission } : {}),
    ...(referral.orderAmount !== null && isPercentCommission(referral.orderAmount, rule) ? { commissionPercent: rule.percent } : {}),
    ...(referral.commissionPaidAt ? { commissionPaidAt: referral.commissionPaidAt.toISOString() } : {}),
    ...(referral.referrerShare !== null ? { referrerShare: referral.referrerShare } : {}),
    ...(referral.referrerSharePaidAt ? { referrerSharePaidAt: referral.referrerSharePaidAt.toISOString() } : {}),
    createdAt: referral.createdAt.toISOString(),
  }
}

@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name)

  constructor(
    private readonly referralsRepository: ReferralsRepository,
    private readonly commission: CommissionService,
  ) {}

  rule(): Promise<CommissionRule> {
    return this.commission.rule()
  }

  async quote(amount: number): Promise<CommissionQuoteApi> {
    return quoteCommission(amount, await this.commission.rule())
  }

  async record(dto: CreateReferralDto, adminUserId: number): Promise<ReferralApi> {
    const referrerTowTruckId = dto.source === 'DRIVER' ? dto.referrerTowTruckId : undefined
    if (referrerTowTruckId === dto.towTruckId) {
      throw new BadRequestException('Վարորդը չի կարող պատվերը փոխանցել ինքն իրեն')
    }
    const rule = await this.commission.rule()
    const amounts = dto.orderAmount ? this.amounts(dto.orderAmount, referrerTowTruckId !== undefined, rule) : null
    const created = await this.referralsRepository
      .create({
        ...dto,
        referrerTowTruckId,
        adminUserId,
        ...(amounts ? { commission: amounts.commission } : {}),
        ...(amounts?.referrerShare ? { referrerShare: amounts.referrerShare } : {}),
      })
      .catch(() => null)
    if (!created) throw new NotFoundException('Վարորդը չի գտնվել')

    this.logger.log(
      `Referral #${created.id}: TowTruck #${dto.towTruckId}, ${dto.source}, ${dto.locationName ?? dto.routeFrom}, ` +
        `amount ${dto.orderAmount ?? '-'}, by admin #${adminUserId}`,
    )
    return toReferralApi((await this.referralsRepository.find(created.id))!, rule)
  }

  async list(query: ListReferralsQuery): Promise<ReferralsApi> {
    const filters = this.filters(query)
    const [rows, summary, rule] = await Promise.all([
      this.referralsRepository.list({ ...filters, status: query.status }, REFERRALS_LIST_LIMIT),
      this.referralsRepository.summary(filters),
      this.commission.rule(),
    ])
    return { items: rows.map((row) => toReferralApi(row, rule)), summary }
  }

  /** The filtered referrals as an Excel-ready CSV, oldest first, with a total row */
  async exportCsv(query: ListReferralsQuery): Promise<string> {
    const rows = await this.referralsRepository.list(
      { ...this.filters(query), status: query.status },
      REFERRALS_EXPORT_LIMIT,
    )
    return toExcelCsv(referralExportRows(rows.reverse()))
  }

  async setAmount(id: number, orderAmount: number): Promise<ReferralApi> {
    const existing = await this.referralsRepository.find(id)
    if (!existing) throw new NotFoundException('Պատվերը չի գտնվել')
    const rule = await this.commission.rule()
    const updated = await this.referralsRepository.setAmount(id, {
      orderAmount,
      ...this.amounts(orderAmount, existing.referrerTowTruckId !== null, rule),
    })
    if (updated) return toReferralApi(updated, rule)
    throw new ConflictException('Միջնորդավճարն արդեն վճարված է, գումարը փոխել հնարավոր չէ')
  }

  /** Drivers who hand us jobs, the biggest open balance first */
  async balances(search?: string): Promise<ReferralBalanceApi[]> {
    const rows = await this.referralsRepository.driverBalances(search?.trim() || undefined)
    return rows
      .map((row) => ({ ...row, net: row.owesUs - row.weOwe }))
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || a.name.localeCompare(b.name, 'hy'))
  }

  async setReferrerSharePaid(id: number, paid: boolean): Promise<ReferralApi> {
    const updated = await this.referralsRepository.setReferrerSharePaid(id, paid ? new Date() : null)
    if (updated) return toReferralApi(updated, await this.commission.rule())
    throw (await this.referralsRepository.find(id))
      ? new ConflictException('Այս պատվերում վարորդի բաժին չկա')
      : new NotFoundException('Պատվերը չի գտնվել')
  }

  private filters(query: ListReferralsQuery): Omit<ReferralFilters, 'status'> {
    return {
      source: query.source,
      role: query.role,
      towTruckId: query.towTruckId,
      search: query.search?.trim() || undefined,
    }
  }

  /** The commission on an amount and, for a job a driver handed to us, that driver's share of it */
  private amounts(
    orderAmount: number,
    hasReferrer: boolean,
    rule: CommissionRule,
  ): { commission: number; referrerShare: number | null } {
    const commission = commissionFor(orderAmount, rule)
    return { commission, referrerShare: hasReferrer ? referrerShareFor(commission, rule) : null }
  }

  async setPaid(id: number, paid: boolean): Promise<ReferralApi> {
    const updated = await this.referralsRepository.setPaid(id, paid ? new Date() : null)
    if (updated) return toReferralApi(updated, await this.commission.rule())
    throw (await this.referralsRepository.find(id))
      ? new ConflictException('Նախ մուտքագրեք պատվերի գումարը')
      : new NotFoundException('Պատվերը չի գտնվել')
  }
}
