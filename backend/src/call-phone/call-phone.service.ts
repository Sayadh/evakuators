import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { ARMENIAN_PHONE_PATTERN } from '../common/phone'
import { PLATFORM_CONTACT_PHONE } from '../common/platform-phone'
import { PrismaSqlDatabase } from '../live-dispatch/platform/prisma-sql'
import { PrismaService } from '../prisma/prisma.service'

/**
 * Which number the site's CALL buttons dial (2026-12-15), switched from /admin.
 *
 * The business number ({@link PRIMARY_CALL_PHONE}) is fixed in code and is
 * what the site says everywhere: footer, contact page, legal text, the
 * schema.org Organization, the driver app. Only the places a visitor presses
 * to CALL us can be pointed at a second, admin-editable number — a line set
 * aside for handling calls (e.g. the ones that come from unpaid drivers'
 * cards):
 *
 * - the call buttons (header, hero, banners, floating button, /links), and
 * - an unpaid driver's card and profile, which carry the operator's number.
 *
 * Stored in `SiteSetting` under {@link CALL_PHONE_KEY} as
 * `{ useSecondary, secondary }`. Cached for a few seconds, dropped on write.
 * Anything unreadable — a missing row, a malformed value, a DB error with
 * nothing cached — means the primary: a broken setting must never leave a
 * call button dialling nothing.
 */
export const CALL_PHONE_KEY = 'callPhone'
/** The business number — the default, and the fallback for anything unreadable */
export const PRIMARY_CALL_PHONE = PLATFORM_CONTACT_PHONE
const CACHE_MS = 10_000

export interface CallPhoneState {
  /** True while the call buttons dial `secondary` */
  useSecondary: boolean
  /** The second number, kept while switched off so switching back is one click */
  secondary: string | null
  /** What the call buttons dial right now — always a valid `+374XXXXXXXX` */
  active: string
  updatedAt: string | null
}

const PRIMARY_STATE: CallPhoneState = {
  useSecondary: false,
  secondary: null,
  active: PRIMARY_CALL_PHONE,
  updatedAt: null,
}

/** A stored row → state. Pure, so a malformed value is tested rather than hoped about. */
export function parseCallPhone(value: unknown, updatedAt: string | null = null): CallPhoneState {
  const raw = typeof value === 'string' ? safeJson(value) : value
  if (!raw || typeof raw !== 'object') return PRIMARY_STATE
  const { useSecondary, secondary } = raw as { useSecondary?: unknown; secondary?: unknown }
  const validSecondary = typeof secondary === 'string' && ARMENIAN_PHONE_PATTERN.test(secondary) ? secondary : null
  const on = useSecondary === true && validSecondary !== null
  return { useSecondary: on, secondary: validSecondary, active: on ? validSecondary : PRIMARY_CALL_PHONE, updatedAt }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

@Injectable()
export class CallPhoneService {
  private readonly logger = new Logger(CallPhoneService.name)
  private readonly db: PrismaSqlDatabase
  private cache: { value: CallPhoneState; at: number } | null = null

  constructor(prisma: PrismaService) {
    this.db = new PrismaSqlDatabase(prisma)
  }

  /** The number a call button dials right now */
  async activePhone(now = Date.now()): Promise<string> {
    return (await this.state(now)).active
  }

  async state(now = Date.now()): Promise<CallPhoneState> {
    if (this.cache && now - this.cache.at < CACHE_MS) return this.cache.value
    try {
      const rows = await this.db.query<{ value: unknown; updatedAt: Date | string }>(
        `SELECT "value", "updatedAt" FROM "SiteSetting" WHERE "key" = $1`,
        [CALL_PHONE_KEY],
      )
      const value = rows[0] ? parseCallPhone(rows[0].value, new Date(rows[0].updatedAt).toISOString()) : PRIMARY_STATE
      this.cache = { value, at: now }
      return value
    } catch (error) {
      this.logger.warn(`Reading ${CALL_PHONE_KEY} failed, using the last known value: ${String(error)}`)
      return this.cache?.value ?? PRIMARY_STATE
    }
  }

  /**
   * `secondary` omitted keeps the stored one, so the switch alone never
   * forgets the number. Switching on with no valid second number is refused
   * here, not just greyed out in the UI.
   */
  async set(
    input: { useSecondary: boolean; secondary?: string | null },
    adminUserId: number | null,
  ): Promise<CallPhoneState> {
    this.cache = null
    const current = await this.state()
    const secondary = input.secondary === undefined ? current.secondary : input.secondary
    if (secondary !== null && !ARMENIAN_PHONE_PATTERN.test(secondary)) {
      throw new BadRequestException('Հեռախոսահամարը պետք է լինի այս ձևաչափով՝ +37491000001')
    }
    if (input.useSecondary && secondary === null) {
      throw new BadRequestException('Նախ մուտքագրեք երկրորդ համարը')
    }
    if (secondary === PRIMARY_CALL_PHONE) {
      throw new BadRequestException('Երկրորդ համարը չի կարող նույնը լինել, ինչ հիմնականը')
    }
    await this.db.query(
      `INSERT INTO "SiteSetting" ("key", "value", "updatedAt", "updatedByUserId") VALUES ($1, $2::jsonb, now(), $3::int)
       ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now(), "updatedByUserId" = EXCLUDED."updatedByUserId"`,
      [CALL_PHONE_KEY, JSON.stringify({ useSecondary: input.useSecondary, secondary }), adminUserId],
    )
    this.cache = null
    this.logger.log(`Call buttons now dial the ${input.useSecondary ? 'secondary' : 'primary'} number (admin #${adminUserId ?? '?'})`)
    return this.state()
  }
}
