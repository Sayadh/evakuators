import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator'

/**
 * The slugs of the drivers on the page an admin is looking at.
 *
 * Capped at the listing's own row cap with room to spare: a public page never
 * shows more cards than one listing response holds, and a request asking for
 * the whole fleet in one go is not something the public site ever sends.
 */
export const ADMIN_CONTACTS_MAX_SLUGS = 300

export class AdminContactsDto {
  @IsArray()
  @ArrayMaxSize(ADMIN_CONTACTS_MAX_SLUGS)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  slugs!: string[]
}
