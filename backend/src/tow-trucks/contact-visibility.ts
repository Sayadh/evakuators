import { Injectable } from '@nestjs/common'
import { SubscriptionsRepository } from '../subscriptions/subscriptions.repository'

/**
 * Whose phone number the public site shows (2026-12).
 *
 * ## The rule
 *
 * A driver's own contacts are published only while they hold a PAID
 * subscription whose period has not ended. Everyone else — never paid, lapsed,
 * or covered only by an admin's deadline (`paymentDueAt`) — is still listed,
 * but every call goes to the platform: the main phone becomes
 * `PLATFORM_CONTACT_PHONE` and the secondary phone, WhatsApp and Telegram are
 * removed. «Մեր վարորդ» (`isPartner`) is no exception: it is a ranking, not a
 * payment.
 *
 * Money only, never `coveredUntil`. The deadline exists so an admin can let a
 * driver keep USING the dashboard while they arrange to pay; the number is the
 * thing being paid for, and counting a promise as a payment would give it away.
 *
 * ## Where it is applied — and why at the source
 *
 * In the backend, on every public read, before anything caches the result:
 * `TowTrucksService` (list, profile, the cards the nearest and live searches
 * reuse) and `FreeRoutesService`. Hiding the number in the browser would leave
 * it in the JSON and the SSR payload, one "view source" away — the same leak
 * `TowTruckCardApi` was narrowed for. Masking before the caches is also what
 * keeps them safe: `NearestCacheService` and the live search's cache hold only
 * what any visitor may see, so nothing an admin is shown can be replayed to
 * anyone else.
 *
 * An admin sees the real numbers through a separate, uncached endpoint
 * (`POST /admin/tow-trucks/contacts`), never through a variant of these.
 *
 * The driver's own reads (`/my/*`, the driver app) and everything under
 * `/admin` are deliberately exempt.
 */

/**
 * The operator's phone, in the stored `+374XXXXXXXX` form every driver phone
 * uses (`common/phone.ts`).
 *
 * MANUAL SYNC POINT ↔ `CONTACT_PHONE` in `frontend/constants/site.ts`, which
 * writes the same number for display. The frontend recognises a masked card by
 * comparing against it (to leave the number out of the Google JSON-LD), so a
 * drift would publish the operator's number as every unpaid driver's business
 * phone. `test/contact-visibility.spec.ts` reads the frontend file as text.
 */
export const PLATFORM_CONTACT_PHONE = '+37477135466'

/** The contact fields any public shape may carry — all but `phone` optional */
export interface PublicContacts {
  phone: string
  secondaryPhone?: string
  whatsapp?: string
  telegram?: string
}

/**
 * `value` with its contacts replaced by the operator's, or untouched when the
 * driver has paid.
 *
 * The optional fields are DELETED, not set to undefined: a key that is present
 * but empty is still a key in the JSON, and "absent" is what every consumer
 * already reads as "this driver has no WhatsApp".
 */
export function withPublicContacts<T extends PublicContacts>(value: T, visible: boolean): T {
  if (visible) return value
  const masked: T = { ...value, phone: PLATFORM_CONTACT_PHONE }
  delete masked.secondaryPhone
  delete masked.whatsapp
  delete masked.telegram
  return masked
}

/**
 * The one database question behind the rule, so no public read path has to
 * know which table or which filter answers it.
 */
@Injectable()
export class ContactVisibilityService {
  constructor(private readonly subscriptionsRepository: SubscriptionsRepository) {}

  /** Ids among `towTruckIds` whose own contacts may be published at `now` */
  visibleIds(towTruckIds: number[], now: Date = new Date()): Promise<Set<number>> {
    return this.subscriptionsRepository.findPaidThroughAfter([...new Set(towTruckIds)], now)
  }

  async isVisible(towTruckId: number, now: Date = new Date()): Promise<boolean> {
    return (await this.visibleIds([towTruckId], now)).has(towTruckId)
  }

  /** Masks every item whose driver has not paid — one query for the whole list */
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
