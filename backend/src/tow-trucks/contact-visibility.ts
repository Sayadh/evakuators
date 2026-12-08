import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { AppConfig } from '../config/configuration'
import { SubscriptionsRepository } from '../subscriptions/subscriptions.repository'

/**
 * A driver's own contacts are public only while a PAID subscription runs; every
 * other driver gets the operator's number and nothing else. Applied to every
 * public read before any cache sees it. Admins read real contacts through
 * `POST /admin/tow-trucks/contacts`. See docs/api-reference.md
 * § "Whose phone the public site shows".
 *
 * `CONTACTS_PAID_ONLY=false` publishes every driver's own contacts and changes
 * nothing else: whatever follows payment (the Telegram contact notices) asks
 * `paidIds`, never the public visibility.
 */

/** Sync point: `CONTACT_PHONE` in frontend/constants/site.ts (checked by contact-visibility.spec.ts). */
export const PLATFORM_CONTACT_PHONE = '+37477135466'

export interface PublicContacts {
  phone: string
  secondaryPhone?: string
  whatsapp?: string
  telegram?: string
}

export function withPublicContacts<T extends PublicContacts>(value: T, visible: boolean): T {
  if (visible) return value
  // Deleted rather than set to undefined, so the keys are absent from the JSON.
  const masked: T = { ...value, phone: PLATFORM_CONTACT_PHONE }
  delete masked.secondaryPhone
  delete masked.whatsapp
  delete masked.telegram
  return masked
}

@Injectable()
export class ContactVisibilityService {
  readonly paidOnly: boolean

  constructor(
    private readonly subscriptionsRepository: SubscriptionsRepository,
    config: ConfigService,
  ) {
    this.paidOnly = config.getOrThrow<AppConfig['contactsPaidOnly']>('contactsPaidOnly')
  }

  /** Drivers whose PAID subscription runs now — whatever the site happens to publish */
  paidIds(towTruckIds: number[], now: Date = new Date()): Promise<Set<number>> {
    return this.subscriptionsRepository.findPaidThroughAfter([...new Set(towTruckIds)], now)
  }

  async isPaid(towTruckId: number, now: Date = new Date()): Promise<boolean> {
    return (await this.paidIds([towTruckId], now)).has(towTruckId)
  }

  /** Drivers whose own contacts the public reads show */
  async visibleIds(towTruckIds: number[], now: Date = new Date()): Promise<Set<number>> {
    return this.paidOnly ? this.paidIds(towTruckIds, now) : new Set(towTruckIds)
  }

  async isVisible(towTruckId: number, now: Date = new Date()): Promise<boolean> {
    return (await this.visibleIds([towTruckId], now)).has(towTruckId)
  }

  async apply<T extends PublicContacts>(
    items: T[],
    towTruckIdOf: (item: T) => number,
    now: Date = new Date(),
  ): Promise<T[]> {
    if (items.length === 0) return items
    const visible = await this.visibleIds(items.map(towTruckIdOf), now)
    return items.map((item) => withPublicContacts(item, visible.has(towTruckIdOf(item))))
  }
}
