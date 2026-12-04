import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { COMMISSION_SETTING_KEYS, DEFAULT_COMMISSION_RULE, type CommissionRule } from './commission-rule'

const CACHE_MS = 5000

/**
 * Reads the current commission rule from `DispatchSetting` — the same rows the
 * driver wallet charges by. Written only through /admin/orders/settings, which
 * validates them; a missing or non-numeric row falls back to the default.
 */
@Injectable()
export class CommissionService {
  private cache: { rule: CommissionRule; at: number } | null = null

  constructor(private readonly prisma: PrismaService) {}

  async rule(): Promise<CommissionRule> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.rule
    const rows = await this.prisma.$queryRaw<{ key: string; value: unknown }[]>`
      SELECT "key", "value" FROM "DispatchSetting" WHERE "key" IN (${Prisma.join(Object.values(COMMISSION_SETTING_KEYS))})
    `
    const stored = new Map(rows.map((row) => [row.key, row.value]))
    const rule = { ...DEFAULT_COMMISSION_RULE }
    for (const [field, key] of Object.entries(COMMISSION_SETTING_KEYS) as [keyof CommissionRule, string][]) {
      const value = stored.get(key)
      if (typeof value === 'number' && Number.isFinite(value)) rule[field] = value
    }
    this.cache = { rule, at: Date.now() }
    return rule
  }
}
