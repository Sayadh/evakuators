import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'

const slugList = ({ value }: { value: string }): string[] =>
  value
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean)

const flag = ({ value }: { value: unknown }): boolean => value === true || value === 'true'

export class AdminDriversQuery {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string

  @IsOptional()
  @IsString()
  city?: string

  @IsOptional()
  @IsString()
  district?: string

  @IsOptional()
  @IsString()
  region?: string

  @IsOptional()
  @Transform(slugList)
  @IsString({ each: true })
  regionCities?: string[]

  @IsOptional()
  @IsString()
  zone?: string

  @IsOptional()
  @Transform(slugList)
  @IsString({ each: true })
  regionZones?: string[]

  @IsOptional()
  @Transform(flag)
  @IsBoolean()
  yerevan?: boolean

  /** Comma-separated — a driver of ANY of these types, the specialist ones included */
  @IsOptional()
  @Transform(slugList)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  vehicleTypes?: string[]

  @IsOptional()
  @IsIn(['visible', 'hidden'])
  contact?: 'visible' | 'hidden'

  @IsOptional()
  @Transform(flag)
  @IsBoolean()
  works24?: boolean

  @IsOptional()
  @Transform(flag)
  @IsBoolean()
  partner?: boolean

  @IsOptional()
  @Transform(flag)
  @IsBoolean()
  wheelSkates?: boolean

  /**
   * Capacity band (2026-12-19), as numbers: the bands themselves live only in
   * the frontend (CAPACITY_RANGE_OPTIONS), the backend has no taxonomy. Same
   * rule as the public filter — above `minTons`, up to and including `maxTons`.
   */
  @IsOptional()
  @Transform(({ value }: { value: string }): number => Number(value))
  @IsNumber()
  @Min(0)
  @Max(1000)
  minTons?: number

  @IsOptional()
  @Transform(({ value }: { value: string }): number => Number(value))
  @IsNumber()
  @Min(0)
  @Max(1000)
  maxTons?: number
}
