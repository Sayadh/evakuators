import { Injectable } from '@nestjs/common'
import { CallPhoneService } from '../call-phone/call-phone.service'
import { PLATFORM_CONTACT_PHONE } from '../common/platform-phone'
import { ContactsModeService } from '../contacts-mode/contacts-mode.service'
import { SubscriptionsRepository } from '../subscriptions/subscriptions.repository'

/**
 * A driver's own contacts are public only while a PAID subscription runs; every
 * other driver gets the operator's number and nothing else. Applied to every
 * public read before any cache sees it. Admins read real contacts through
 * `POST /admin/tow-trucks/contacts`. See docs/api-reference.md
 * § "Whose phone the public site shows".
 *
 * The paid-only rule itself is switchable from /admin (ContactsModeService;
 * `CONTACTS_PAID_ONLY` in the env is only its default). "Everyone" publishes
 * every driver's own contacts and changes nothing else: whatever follows
 * payment (the Telegram contact notices) asks `paidIds`, never the public
 * visibility.
 */

/** Sync point: `CONTACT_PHONE` in frontend/constants/site.ts (checked by contact-visibility.spec.ts). */
export { PLATFORM_CONTACT_PHONE }

export interface PublicContacts {
  phone: string
  secondaryPhone?: string
  whatsapp?: string
  telegram?: string
}

/**
 * `platformPhone` is what a masked card dials: the business number by default,
 * or the second call line while /admin points the call buttons at it
 * (CallPhoneService) — the masked card IS a call button to us.
 */
export function withPublicContacts<T extends PublicContacts>(
  value: T,
  visible: boolean,
  platformPhone: string = PLATFORM_CONTACT_PHONE,
): T {
  if (visible) return value
  // Deleted rather than set to undefined, so the keys are absent from the JSON.
  const masked: T = { ...value, phone: platformPhone }
  delete masked.secondaryPhone
  delete masked.whatsapp
  delete masked.telegram
  return masked
}

@Injectable()
export class ContactVisibilityService {
  constructor(
    private readonly subscriptionsRepository: SubscriptionsRepository,
    private readonly contactsMode: ContactsModeService,
    private readonly callPhone: CallPhoneService,
  ) {}

  /** The number a masked card shows — the call line the buttons dial right now */
  platformPhone(): Promise<string> {
    return this.callPhone.activePhone()
  }

  /** Whether only paying drivers' own contacts are public right now (switched from /admin) */
  paidOnly(): Promise<boolean> {
    return this.contactsMode.paidOnly()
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
    return (await this.paidOnly()) ? this.paidIds(towTruckIds, now) : new Set(towTruckIds)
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
    const [visible, platformPhone] = await Promise.all([
      this.visibleIds(items.map(towTruckIdOf), now),
      this.platformPhone(),
    ])
    return items.map((item) => withPublicContacts(item, visible.has(towTruckIdOf(item)), platformPhone))
  }
}
