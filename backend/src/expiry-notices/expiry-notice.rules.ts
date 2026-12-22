import type { ExpiringProduct } from '@prisma/client'
import { dateKeyToInstant, shiftDateKey } from '../analytics/analytics.utils'
import { PROMOTION_SCOPE_LABEL } from '../promotions/promotion-labels'
import { armeniaDateKey, armeniaDateLabel } from '../common/armenia-day'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** Notices go out from this hour, Armenia time: early enough to act on, never at night */
export const NOTICE_HOUR = 10

/** How many days before the end a notice goes out; 0 is the last day */
export const NOTICE_DAYS = [7, 3, 0] as const
export type NoticeDays = (typeof NOTICE_DAYS)[number]

/**
 * A placement can be as short as one day, so «it is ending» must not land right
 * after the purchase. A subscription is a month at least and never hits this.
 */
export const MIN_PURCHASE_AGE_MS = 12 * HOUR_MS

export interface ExpiringItem {
  towTruckId: number
  product: ExpiringProduct
  endsAt: Date
}

export interface ExpiringDriver {
  id: number
  driverName: string
  companyName: string | null
  phone: string
  telegramChatId: bigint | null
  worksOnCommission: boolean
}

/** Today's notice hour in Armenia, or null before it */
export function noticeTime(now: Date): Date | null {
  const at = new Date(dateKeyToInstant(armeniaDateKey(now)).getTime() + NOTICE_HOUR * HOUR_MS)
  return now < at ? null : at
}

/** No end later than this can be due at `at` */
export function noticeWindowEnd(at: Date): Date {
  return new Date(at.getTime() + (Math.max(...NOTICE_DAYS) + 1) * DAY_MS)
}

/**
 * Which notice an end date is due, if any. Counted from the notice hour rather
 * than midnight, so the last one always arrives BEFORE the end: a period that
 * runs out at 02:00 is announced the morning before, not eight hours late.
 */
export function dueNotice(endsAt: Date, at: Date): NoticeDays | null {
  const days = Math.floor((endsAt.getTime() - at.getTime()) / DAY_MS)
  return NOTICE_DAYS.find((due) => due === days) ?? null
}

export function productLabel(product: ExpiringProduct): string {
  if (product === 'SUBSCRIPTION') return 'Բաժանորդագրություն'
  return `Առաջխաղացում «${PROMOTION_SCOPE_LABEL[product === 'PROMOTION_AREA' ? 'AREA' : 'HOME']}»`
}

/** «այսօր (22.12.2026)», «վաղը (23.12.2026)», or the date alone */
export function endLabel(endsAt: Date, now: Date): string {
  const today = armeniaDateKey(now)
  const day = armeniaDateKey(endsAt)
  const date = armeniaDateLabel(endsAt)
  if (day === today) return `այսօր (${date})`
  if (day === shiftDateKey(today, 1)) return `վաղը (${date})`
  return date
}

/**
 * What the driver loses, which is not the same for everyone. On commission he
 * stays on the site and we still hand him jobs for a percentage, but customers
 * reach our line instead of his. By payment only he leaves the site altogether
 * (see tow-trucks/public-listing.ts). `paidContactsOnly` is the admin's switch:
 * while it is off nobody's number is hidden, and claiming so would be false.
 */
function consequence(product: ExpiringProduct, driver: ExpiringDriver, paidContactsOnly: boolean): string | null {
  if (product !== 'SUBSCRIPTION') return 'Չերկարաձգելու դեպքում Ձեր էջն այլևս վերևում չի լինի։'
  if (!driver.worksOnCommission) {
    return 'Չվճարելու դեպքում Ձեր էջը կայքում այլևս չի երևա, և կկորցնեք պատվերներ ստանալու հնարավորությունը։'
  }
  if (!paidContactsOnly) return null
  return (
    'Չվճարելու դեպքում կաշխատեք միայն տոկոսով. Ձեր համարը կայքում կթաքնվի, ' +
    'և կկորցնեք հաճախորդներից ուղիղ զանգեր ու պատվերներ ստանալու հնարավորությունը։'
  )
}

export function driverMessage(item: ExpiringItem, driver: ExpiringDriver, paidContactsOnly: boolean, now: Date): string {
  return [
    `⏳ ${productLabel(item.product)}\nԺամկետը վերջանում է՝ ${endLabel(item.endsAt, now)}։`,
    consequence(item.product, driver, paidContactsOnly),
    'Երկարաձգել կարող եք Ձեր էջում՝ Evakuators.am-ում։',
  ]
    .filter((part) => part !== null)
    .join('\n\n')
}

/** `no-telegram` and `failed` both mean: someone has to call him */
export type DeliveryOutcome = 'sent' | 'no-telegram' | 'failed'

const OUTCOME_LABELS: Record<DeliveryOutcome, string> = {
  sent: '✅ Telegram-ով տեղեկացվել է',
  'no-telegram': '☎️ Telegram չունի, պետք է զանգել',
  failed: '☎️ Telegram-ը չի հասել, պետք է զանգել',
}

/** One driver's paragraph in the admins' message */
export function adminEntry(item: ExpiringItem, driver: ExpiringDriver, outcome: DeliveryOutcome, now: Date): string {
  const name = driver.companyName ? `${driver.driverName} (${driver.companyName})` : driver.driverName
  const terms = driver.worksOnCommission ? 'տոկոսով' : 'միայն վճարով, կանհետանա կայքից'
  return [
    `${name} · ${driver.phone}`,
    `${productLabel(item.product)}՝ մինչև ${endLabel(item.endsAt, now)}`,
    ...(item.product === 'SUBSCRIPTION' ? [`Աշխատում է ${terms}`] : []),
    OUTCOME_LABELS[outcome],
  ].join('\n')
}
