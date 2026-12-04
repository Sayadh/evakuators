import { SITE_NAME } from '~/constants/site'
import type { CommissionRule, Referral } from '~/types/referral'
import { formatDateTimeNumeric } from '~/utils/formatters'
import { formatPrice } from '~/utils/formatPrice'

type MessageInput = Pick<Referral, 'locationName' | 'routeFrom' | 'routeTo' | 'orderAmount' | 'commission' | 'commissionPercent'> &
  Partial<Pick<Referral, 'createdAt'>>

/** The text the operator sends the driver after a referral; `rule` explains the commission while no amount is known */
export function referralMessage(referral: MessageInput, rule: CommissionRule | null): string {
  const lines = [`Պատվեր ${SITE_NAME}-ից`]
  if (referral.createdAt) lines.push(`Ամսաթիվ՝ ${formatDateTimeNumeric(referral.createdAt)}`)
  const from = referral.routeFrom ?? referral.locationName
  if (from) lines.push(`Որտեղից՝ ${from}`)
  if (referral.routeTo) lines.push(`Ուր՝ ${referral.routeTo}`)

  if (referral.orderAmount !== undefined && referral.commission !== undefined) {
    lines.push(`Գումարը՝ ${formatPrice(referral.orderAmount)}`)
    const basis = referral.commissionPercent !== undefined ? `${referral.commissionPercent}%` : 'ֆիքսված'
    lines.push(`Միջնորդավճար՝ ${formatPrice(referral.commission)} (${basis})`)
  } else if (rule) {
    lines.push(
      `Միջնորդավճար՝ ${formatPrice(rule.baseAmd)} մինչև ${formatPrice(rule.baseMaxPriceAmd)} ` +
        `պատվերի համար, ավելի բարձրի դեպքում՝ ${rule.percent}%`,
    )
  }
  return lines.join('\n')
}
