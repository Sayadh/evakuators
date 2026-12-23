import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(`${__dirname}/../${path}`, 'utf8')
const card = read('components/admin/ReferralBalanceCard.vue')

describe('referral balance card: the WhatsApp link', () => {
  it('opens in a new tab, so the admin keeps the list he was working through', () => {
    expect(card).toMatch(/class="balance__whatsapp"[\s\S]*?target="_blank"|target="_blank"[\s\S]*?class="balance__whatsapp"/)
    expect(card).toContain('rel="noopener"')
  })

  it('falls back to the main phone, so every card has the link', () => {
    expect(card).toContain('getWhatsAppUrl(props.balance.whatsapp || props.balance.phone)')
  })

  it('is a sibling of the card button, never nested inside it', () => {
    const anchor = card.indexOf('balance__whatsapp')
    const button = card.indexOf('class="balance__open"')
    expect(anchor).toBeGreaterThan(-1)
    expect(anchor).toBeLessThan(button)
  })
})

describe('the balance endpoints carry the number the link needs', () => {
  it('is selected from the driver row and mapped onto the balance', () => {
    const repository = read('../backend/src/referrals/referrals.repository.ts')
    expect(repository).toContain('whatsapp: true')
    expect(repository).toContain('whatsapp: driver.whatsapp ?? undefined')
  })

  it('is declared on both sides of the wire', () => {
    expect(read('../backend/src/referrals/referrals.types.ts')).toContain('whatsapp?: string')
    expect(read('types/referral.ts')).toContain('whatsapp?: string')
  })
})
