import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { AppConfig } from '../config/configuration'
import { PrismaSqlDatabase } from '../live-dispatch/platform/prisma-sql'
import { PrismaService } from '../prisma/prisma.service'

/**
 * Whose contacts the public site shows (2026-12-15), switched from /admin
 * without a deploy:
 *
 * - `paidOnly: true`  — a paying driver's own phone; everyone else's card shows
 *   the platform number (the operator is told whose card was called).
 * - `paidOnly: false` — every driver's own phone, paid or not.
 *
 * Stored in `SiteSetting` under {@link CONTACTS_PAID_ONLY_KEY}. Until an admin
 * has picked a value, `CONTACTS_PAID_ONLY` from the backend env decides — the
 * env stays the default, the admin's choice overrides it.
 *
 * Read on every public listing, so cached in memory for a few seconds and
 * dropped on every write. A failed read (table missing, DB hiccup) falls back
 * to the last value read, then to the env — never to "show everyone", which
 * is the direction that publishes numbers nobody chose to publish.
 */
export const CONTACTS_PAID_ONLY_KEY = 'contactsPaidOnly'
const CACHE_MS = 10_000

export interface ContactsModeState {
  paidOnly: boolean
  /** `admin` once someone switched it in /admin; `env` while the env default applies */
  source: 'admin' | 'env'
  updatedAt: string | null
}

interface SettingRow {
  value: unknown
  updatedAt: Date | string
}

export function parsePaidOnly(value: unknown): boolean | null {
  const parsed = typeof value === 'string' ? safeJson(value) : value
  return typeof parsed === 'boolean' ? parsed : null
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

@Injectable()
export class ContactsModeService {
  private readonly logger = new Logger(ContactsModeService.name)
  private readonly db: PrismaSqlDatabase
  /** CONTACTS_PAID_ONLY from the env — the value until an admin picks one */
  readonly envDefault: boolean
  private cache: { value: ContactsModeState; at: number } | null = null

  constructor(prisma: PrismaService, config: ConfigService) {
    this.db = new PrismaSqlDatabase(prisma)
    this.envDefault = config.getOrThrow<AppConfig['contactsPaidOnly']>('contactsPaidOnly')
  }

  async paidOnly(now = Date.now()): Promise<boolean> {
    return (await this.state(now)).paidOnly
  }

  async state(now = Date.now()): Promise<ContactsModeState> {
    if (this.cache && now - this.cache.at < CACHE_MS) return this.cache.value
    try {
      const rows = await this.db.query<SettingRow>(
        `SELECT "value", "updatedAt" FROM "SiteSetting" WHERE "key" = $1`,
        [CONTACTS_PAID_ONLY_KEY],
      )
      const stored = rows[0] ? parsePaidOnly(rows[0].value) : null
      const value: ContactsModeState =
        stored === null
          ? { paidOnly: this.envDefault, source: 'env', updatedAt: null }
          : { paidOnly: stored, source: 'admin', updatedAt: new Date(rows[0].updatedAt).toISOString() }
      this.cache = { value, at: now }
      return value
    } catch (error) {
      this.logger.warn(`Reading ${CONTACTS_PAID_ONLY_KEY} failed, using the last known value: ${String(error)}`)
      return this.cache?.value ?? { paidOnly: this.envDefault, source: 'env', updatedAt: null }
    }
  }

  async set(paidOnly: boolean, adminUserId: number | null): Promise<ContactsModeState> {
    await this.db.query(
      `INSERT INTO "SiteSetting" ("key", "value", "updatedAt", "updatedByUserId") VALUES ($1, $2::jsonb, now(), $3::int)
       ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now(), "updatedByUserId" = EXCLUDED."updatedByUserId"`,
      [CONTACTS_PAID_ONLY_KEY, JSON.stringify(paidOnly), adminUserId],
    )
    this.cache = null
    this.logger.log(`Contacts mode set to ${paidOnly ? 'paid only' : 'everyone'} by admin #${adminUserId ?? '?'}`)
    return this.state()
  }
}
