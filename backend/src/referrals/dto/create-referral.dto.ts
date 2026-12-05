import { ReferralSource } from '@prisma/client'
import { IsEnum, IsIn, IsInt, IsOptional, IsPositive, IsString, Length, Max, ValidateIf } from 'class-validator'

export const REFERRAL_MAX_ORDER_AMD = 10_000_000

export const REFERRAL_LOCATION_TYPES = ['city', 'district', 'region', 'route'] as const
export type ReferralLocationType = (typeof REFERRAL_LOCATION_TYPES)[number]

/** A job handed to a driver. The admin id comes from the session, never from here. */
export class CreateReferralDto {
  @IsInt()
  @IsPositive()
  towTruckId!: number

  /** The place is all-or-nothing: give the three together, or none and a `routeFrom` */
  @ValidateIf((dto: CreateReferralDto) => dto.locationSlug !== undefined || dto.routeFrom === undefined)
  @IsString()
  @Length(1, 100)
  locationSlug?: string

  @ValidateIf((dto: CreateReferralDto) => dto.locationSlug !== undefined)
  @IsString()
  @Length(1, 200)
  locationName?: string

  @ValidateIf((dto: CreateReferralDto) => dto.locationSlug !== undefined)
  @IsIn(REFERRAL_LOCATION_TYPES, { message: 'Անհայտ տեղանքի տեսակ' })
  locationType?: ReferralLocationType

  @IsEnum(ReferralSource, { message: 'Նշեք՝ կայքից է, ադմինից, թե վարորդից' })
  source!: ReferralSource

  /** The driver who handed the job to us — required exactly when `source` is DRIVER */
  @ValidateIf((dto: CreateReferralDto) => dto.source === ReferralSource.DRIVER || dto.referrerTowTruckId !== undefined)
  @IsInt({ message: 'Ընտրեք պատվերը փոխանցած վարորդին' })
  @IsPositive()
  referrerTowTruckId?: number

  @IsOptional()
  @IsInt()
  @IsPositive()
  @Max(REFERRAL_MAX_ORDER_AMD)
  orderAmount?: number

  @IsOptional()
  @IsString()
  @Length(1, 200)
  routeFrom?: string

  @IsOptional()
  @IsString()
  @Length(1, 200)
  routeTo?: string
}
