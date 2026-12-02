import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator'

export const ADMIN_CONTACTS_MAX_SLUGS = 300

export class AdminContactsDto {
  @IsArray()
  @ArrayMaxSize(ADMIN_CONTACTS_MAX_SLUGS)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  slugs!: string[]
}
