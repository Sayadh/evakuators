import { ReferralSource } from '@prisma/client'
import { Transform } from 'class-transformer'
import { IsEnum, IsIn, IsInt, IsOptional, IsPositive, IsString, Matches, MaxLength } from 'class-validator'
import { REFERRAL_ROLES, type ReferralRole } from '../referrals.types'
import { REFERRAL_STATUSES, type ReferralStatus } from './referral-updates.dto'

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

/** The report dialog's choices. Days are Armenia calendar days, both ends included. */
export class ExportReferralsQuery {
  @IsOptional()
  @IsIn(REFERRAL_STATUSES)
  status?: ReferralStatus

  @IsOptional()
  @Matches(DATE_KEY)
  from?: string

  @IsOptional()
  @Matches(DATE_KEY)
  to?: string

  @IsOptional()
  @Transform(({ value }: { value: string }): number => Number(value))
  @IsInt()
  @IsPositive()
  towTruckId?: number

  @IsOptional()
  @IsEnum(ReferralSource)
  source?: ReferralSource

  /** Which side of the driver's account — only with `towTruckId` or `search`, like the list */
  @IsOptional()
  @IsIn(REFERRAL_ROLES)
  role?: ReferralRole

  /** The page's search box: the report keeps only the drivers it matches */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string
}
