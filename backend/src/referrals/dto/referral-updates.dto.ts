import { Transform } from 'class-transformer'
import { ReferralSource } from '@prisma/client'
import { REFERRAL_ROLES, type ReferralRole } from '../referrals.types'
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsPositive, IsString, Max, MaxLength, ValidateIf } from 'class-validator'
import { REFERRAL_MAX_ORDER_AMD } from './create-referral.dto'

export const REFERRAL_STATUSES = ['no-amount', 'unpaid', 'paid'] as const
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number]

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
