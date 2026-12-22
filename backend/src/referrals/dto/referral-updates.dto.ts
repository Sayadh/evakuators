import { Transform } from 'class-transformer'
import { ReferralSource } from '@prisma/client'
import { REFERRAL_ROLES, type ReferralRole } from '../referrals.types'
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsPositive, IsString, Length, Max, MaxLength, ValidateIf } from 'class-validator'
import { REFERRAL_MAX_ORDER_AMD } from './create-referral.dto'

export const REFERRAL_STATUSES = ['no-amount', 'unpaid', 'paid'] as const
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number]

/** «Today», «7 days», «30 days» (2026-12-19) — Armenia calendar days, today included */
export const REFERRAL_PERIOD_DAYS = [1, 7, 30] as const
export type ReferralPeriodDays = (typeof REFERRAL_PERIOD_DAYS)[number]

export class ListReferralsQuery {
  @IsOptional()
  @IsIn(REFERRAL_STATUSES)
  status?: ReferralStatus

  @IsOptional()
  @IsEnum(ReferralSource)
  source?: ReferralSource

  @IsOptional()
  @IsIn(REFERRAL_ROLES)
  role?: ReferralRole

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string

  @IsOptional()
  @Transform(({ value }: { value: string }): number => Number(value))
  @IsInt()
  @IsPositive()
  towTruckId?: number

  @IsOptional()
  @Transform(({ value }: { value: string }): number => Number(value))
  @IsIn(REFERRAL_PERIOD_DAYS)
  days?: ReferralPeriodDays
}

/**
 * Who did the job and where it came from (2026-12-16) — the fix for a job
 * logged against the wrong driver, instead of cancelling it and logging anew.
 * The referrer is required for, and only kept with, `DRIVER`.
 */
export class SetReferralPartiesDto {
  @IsInt()
  @IsPositive()
  towTruckId!: number

  @IsEnum(ReferralSource, { message: 'Նշեք՝ կայքից է, ադմինից, թե վարորդից' })
  source!: ReferralSource

  @ValidateIf((dto: SetReferralPartiesDto) => dto.source === ReferralSource.DRIVER)
  @IsInt({ message: 'Ընտրեք պատվերը փոխանցած վարորդին' })
  @IsPositive()
  referrerTowTruckId?: number
}

export class SetReferralAmountDto {
  @IsInt()
  @IsPositive()
  @Max(REFERRAL_MAX_ORDER_AMD)
  orderAmount!: number
}

/**
 * Where from → where to (2026-12-19), corrected after the fact. Only words:
 * no money depends on them, so it is allowed on a paid job too. `routeFrom`
 * is required — it is what the row shows when there is no place name.
 */
export class SetReferralRouteDto {
  @Transform(({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 200, { message: 'Նշեք, թե որտեղից է պատվերը' })
  routeFrom!: string

  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  routeTo?: string
}

export class CommissionQuoteQuery {
  @Transform(({ value }: { value: string }): number => Number(value))
  @IsInt()
  @IsPositive()
  @Max(REFERRAL_MAX_ORDER_AMD)
  amount!: number
}

export class SetReferralPaidDto {
  @IsBoolean()
  paid!: boolean
}

/** Which side of a driver's account is settled in one go */
export const SETTLE_SIDES = ['commission', 'share'] as const
export type SettleSide = (typeof SETTLE_SIDES)[number]

/**
 * «He paid everything» / «we paid him everything» (2026-12-19), from his card.
 * `expectedAmount` is the sum the admin saw on the card: if a job was added or
 * paid since, the totals differ and nothing is marked — he re-reads and
 * confirms the new number instead of settling one he never saw.
 */
export class SettleDriverDto {
  @IsInt()
  @IsPositive()
  towTruckId!: number

  @IsIn(SETTLE_SIDES)
  side!: SettleSide

  @IsInt()
  @IsPositive()
  expectedAmount!: number
}
