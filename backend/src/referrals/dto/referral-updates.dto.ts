import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsInt, IsOptional, IsPositive, IsString, Max, MaxLength } from 'class-validator'
import { REFERRAL_MAX_ORDER_AMD } from './create-referral.dto'

export const REFERRAL_STATUSES = ['no-amount', 'unpaid', 'paid'] as const
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number]

export class ListReferralsQuery {
  @IsOptional()
  @IsIn(REFERRAL_STATUSES)
  status?: ReferralStatus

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
