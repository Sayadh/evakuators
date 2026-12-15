import { Transform } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsPositive, Matches } from 'class-validator'

/** `open` is everything not settled yet, the jobs still waiting for an amount included */
export const REFERRAL_REPORT_STATUSES = ['open', 'paid'] as const
export type ReferralReportStatus = (typeof REFERRAL_REPORT_STATUSES)[number]

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

/** The report dialog's choices. Days are Armenia calendar days, both ends included. */
export class ExportReferralsQuery {
  @IsOptional()
  @IsIn(REFERRAL_REPORT_STATUSES)
  status?: ReferralReportStatus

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
}
