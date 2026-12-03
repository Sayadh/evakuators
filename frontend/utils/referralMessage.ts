import { SITE_NAME } from '~/constants/site'
import type { Referral } from '~/types/referral'
import { formatDateTimeNumeric } from '~/utils/formatters'
import { formatPrice } from '~/utils/formatPrice'
import {
  COMMISSION_FLAT_AMD,
  COMMISSION_FLAT_MAX_ORDER_AMD,
  COMMISSION_PERCENT,
  commissionBasis,
} from '~/utils/referralCommission'

type MessageInput = Pick<Referral, 'locationName' | 'routeFrom' | 'routeTo' | 'orderAmount' | 'commission'> &
  Partial<Pick<Referral, 'createdAt'>>

/** The text the operator sends the driver after a referral */
export function referralMessage(referral: MessageInput): string {
  const lines = [`Պատվեր ${SITE_NAME}-ից`]
  if (referral.createdAt) lines.push(`Ամսաթիվ՝ ${formatDateTimeNumeric(referral.createdAt)}`)
  const from = referral.routeFrom ?? referral.locationName
  if (from) lines.push(`Որտեղից՝ ${from}`)
  if (referral.routeTo) lines.push(`Ուր՝ ${referral.routeTo}`)

  if (referral.orderAmount !== undefined && referral.commission !== undefined) {
    lines.push(`Գումարը՝ ${formatPrice(referral.orderAmount)}`)
    lines.push(`Միջնորդավճար՝ ${formatPrice(referral.commission)} (${commissionBasis(referral.orderAmount)})`)
  } else {
    lines.push(
      `Միջնորդավճար՝ ${formatPrice(COMMISSION_FLAT_AMD)} մինչև ${formatPrice(COMMISSION_FLAT_MAX_ORDER_AMD)} ` +
        `պատվերի համար, ավելի բարձրի դեպքում՝ ${COMMISSION_PERCENT}%`,
    )
  }
  return lines.join('\n')
}
