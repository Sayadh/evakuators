import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import type { CreateReferralDto } from './dto/create-referral.dto'
import type { ListReferralsQuery } from './dto/referral-updates.dto'
import { ReferralsRepository, type ReferralWithDriver } from './referrals.repository'
import type { CommissionQuoteApi, ReferralApi, ReferralsApi } from './referrals.types'
import { toExcelCsv } from '../common/csv'
import { commissionFor, isPercentCommission, type CommissionRule } from '../commission/commission-rule'
import { CommissionService } from '../commission/commission.service'
import { referralExportRows } from './referral-export.rows'

export const REFERRALS_LIST_LIMIT = 300
export const REFERRALS_EXPORT_LIMIT = 10_000

/** The shared rule applied to one price, with the percent when it is the percent band */
export function quoteCommission(amount: number, rule: CommissionRule): CommissionQuoteApi {
  return {
    commission: commissionFor(amount, rule),
    ...(isPercentCommission(amount, rule) ? { commissionPercent: rule.percent } : {}),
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
    ...(referral.orderAmount !== null ? { orderAmount: referral.orderAmount } : {}),
    ...(referral.commission !== null ? { commission: referral.commission } : {}),
    ...(referral.orderAmount !== null && isPercentCommission(referral.orderAmount, rule) ? { commissionPercent: rule.percent } : {}),
    ...(referral.commissionPaidAt ? { commissionPaidAt: referral.commissionPaidAt.toISOString() } : {}),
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
    const rule = await this.commission.rule()
    const created = await this.referralsRepository
      .create({
        ...dto,
        adminUserId,
        ...(dto.orderAmount ? { commission: commissionFor(dto.orderAmount, rule) } : {}),
      })
      .catch(() => null)
    if (!created) throw new NotFoundException(`Էվակուատոր #${dto.towTruckId}-ը չի գտնվել`)

    this.logger.log(
      `Referral #${created.id}: TowTruck #${dto.towTruckId}, ${dto.source}, ${dto.locationName ?? dto.routeFrom}, ` +
        `amount ${dto.orderAmount ?? '-'}, by admin #${adminUserId}`,
    )
    return toReferralApi((await this.referralsRepository.find(created.id))!, rule)
  }

  async list(query: ListReferralsQuery): Promise<ReferralsApi> {
    const filters = { towTruckId: query.towTruckId, search: query.search?.trim() || undefined }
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
      { status: query.status, towTruckId: query.towTruckId, search: query.search?.trim() || undefined },
      REFERRALS_EXPORT_LIMIT,
    )
    return toExcelCsv(referralExportRows(rows.reverse()))
  }

  async setAmount(id: number, orderAmount: number): Promise<ReferralApi> {
    const rule = await this.commission.rule()
    const updated = await this.referralsRepository.setAmount(id, orderAmount, commissionFor(orderAmount, rule))
    if (updated) return toReferralApi(updated, rule)
    throw (await this.referralsRepository.find(id))
      ? new ConflictException('Միջնորդավճարն արդեն վճարված է, գումարը փոխել հնարավոր չէ')
      : new NotFoundException('Պատվերը չի գտնվել')
  }

  async setPaid(id: number, paid: boolean): Promise<ReferralApi> {
    const updated = await this.referralsRepository.setPaid(id, paid ? new Date() : null)
    if (updated) return toReferralApi(updated, await this.commission.rule())
    throw (await this.referralsRepository.find(id))
      ? new ConflictException('Նախ մուտքագրեք պատվերի գումարը')
      : new NotFoundException('Պատվերը չի գտնվել')
  }
}
