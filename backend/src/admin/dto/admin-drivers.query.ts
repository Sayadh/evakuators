import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator'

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

  @IsOptional()
  @IsString()
  @MaxLength(40)
  vehicleType?: string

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
}
