import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import type { CreateReferralDto } from './dto/create-referral.dto'
import type { ListReferralsQuery, SetReferralPartiesDto } from './dto/referral-updates.dto'
import { ReferralsRepository, type ReferralFilters, type ReferralWithDriver } from './referrals.repository'
import type { CommissionQuoteApi, ReferralApi, ReferralBalanceApi, ReferralsApi } from './referrals.types'
import { commissionFor, isPercentCommission, referrerShareFor, type CommissionRule } from '../commission/commission-rule'
import { CommissionService } from '../commission/commission.service'
import { referralReportWorkbook } from './referral-report.workbook'
import type { ExportReferralsQuery } from './dto/export-referrals.query'
import { dateKeyRangeToInstants, dateKeyToDate, dateToDateKey } from '../analytics/analytics.utils'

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

/** Both days or neither; real calendar days, in order. The DTO only checks the shape. */
export function reportPeriod(from?: string, to?: string): { from: string; to: string } | undefined {
  if (from === undefined && to === undefined) return undefined
  if (from === undefined || to === undefined) throw new BadRequestException('Նշեք և սկիզբը, և ավարտը')
  for (const key of [from, to]) {
    const day = dateKeyToDate(key)
    if (Number.isNaN(day.getTime()) || dateToDateKey(day) !== key) throw new BadRequestException(`Սխալ ամսաթիվ՝ ${key}`)
  }
  if (from > to) throw new BadRequestException('Սկիզբը չի կարող լինել ավարտից հետո')
  return { from, to }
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

  /** The report the dialog asked for, as an .xlsx: a summary sheet, then a sheet per driver */
  async exportReport(query: ExportReferralsQuery): Promise<Buffer> {
    const period = reportPeriod(query.from, query.to)
    const rows = await this.referralsRepository.list(
      {
        status: query.status,
        towTruckId: query.towTruckId,
        ...(period ? { createdAt: dateKeyRangeToInstants(period.from, period.to) } : {}),
      },
      REFERRALS_EXPORT_LIMIT,
    )
    return referralReportWorkbook(rows.reverse(), { period, status: query.status, towTruckId: query.towTruckId })
  }

  /**
   * Re-assigns a job (2026-12-16): the driver who did it, its source and the
   * driver who handed it to us. A job with an amount gets its money recomputed
   * for the new hands (a referrer's share appears or disappears with him).
   * Refused once any of its money is paid, or after it was cancelled.
   */
  async setParties(id: number, dto: SetReferralPartiesDto, adminUserId: number): Promise<ReferralApi> {
    const existing = await this.referralsRepository.find(id)
    if (!existing) throw new NotFoundException('Պատվերը չի գտնվել')
    const referrerTowTruckId = dto.source === 'DRIVER' ? (dto.referrerTowTruckId ?? null) : null
    if (dto.source === 'DRIVER' && referrerTowTruckId === null) {
      throw new BadRequestException('Ընտրեք պատվերը փոխանցած վարորդին')
    }
    if (referrerTowTruckId === dto.towTruckId) {
      throw new BadRequestException('Վարորդը չի կարող պատվերը փոխանցել ինքն իրեն')
    }

    const rule = await this.commission.rule()
    const money =
      existing.orderAmount !== null
        ? this.amounts(existing.orderAmount, referrerTowTruckId !== null, rule)
        : { referrerShare: null }
    const updated = await this.referralsRepository
      .setParties(id, { towTruckId: dto.towTruckId, source: dto.source, referrerTowTruckId, ...money })
      .catch((error: unknown) => {
        // A foreign-key failure: the chosen driver does not exist (any more)
        if ((error as { code?: string }).code === 'P2003') throw new NotFoundException('Վարորդը չի գտնվել')
        throw error
      })
    if (!updated) {
      throw new ConflictException('Այս պատվերի գումարն արդեն վճարված է կամ պատվերը չեղարկված է, փոխել հնարավոր չէ')
    }
    this.logger.log(
      `Referral #${id} re-assigned by admin #${adminUserId}: TowTruck #${existing.towTruckId} → #${dto.towTruckId}, ` +
        `${existing.source} → ${dto.source}, referrer ${existing.referrerTowTruckId ?? '-'} → ${referrerTowTruckId ?? '-'}`,
    )
    return toReferralApi(updated, rule)
  }

  /** Calls a job off (2026-12-16) — it then counts nowhere. Refused once any of its money is paid. */
  async cancel(id: number, adminUserId: number): Promise<{ cancelled: true }> {
    const existing = await this.referralsRepository.find(id)
    if (!existing) throw new NotFoundException('Պատվերը չի գտնվել')
    if (!(await this.referralsRepository.cancel(id, adminUserId, new Date()))) {
      throw new ConflictException('Այս պատվերի գումարն արդեն վճարված է կամ պատվերն արդեն չեղարկված է')
    }
    this.logger.log(`Referral #${id} cancelled by admin #${adminUserId} (TowTruck #${existing.towTruckId})`)
    return { cancelled: true }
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
  /** «Archive the ones with no amount» — returns how many were set aside */
  async archiveWithoutAmount(): Promise<{ archived: number }> {
    return { archived: await this.referralsRepository.archiveWithoutAmount(new Date()) }
  }

  async balances(): Promise<ReferralBalanceApi[]> {
    const rows = await this.referralsRepository.driverBalances()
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
