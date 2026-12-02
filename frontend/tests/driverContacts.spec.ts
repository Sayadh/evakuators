import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CONTACT_PHONE } from '~/constants/site'
import { isPlatformPhone, revealContacts } from '~/utils/driverContacts'

/**
 * Driver contacts on the public site (utils/driverContacts.ts). The backend
 * decides who is masked; what is pinned here is what the browser adds on top —
 * recognising a masked driver, and an admin's real numbers replacing the
 * operator's without leaving any of the masked values behind.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('isPlatformPhone', () => {
  it('recognises the operator number however it is written', () => {
    expect(isPlatformPhone(CONTACT_PHONE)).toBe(true)
    expect(isPlatformPhone('+37477135466')).toBe(true)
  })

  it("does not mistake a driver's number for it", () => {
    expect(isPlatformPhone('+37491000001')).toBe(false)
  })

  it('treats nothing as not the operator', () => {
    expect(isPlatformPhone(undefined)).toBe(false)
    expect(isPlatformPhone('')).toBe(false)
  })
})

describe('revealContacts', () => {
  const masked = { slug: 'aram', phone: '+37477135466', driverName: 'Արամ' }

  it('leaves the page as every visitor sees it until the real contacts arrive', () => {
    expect(revealContacts(masked, undefined)).toBe(masked)
  })

  it("lays the driver's real contacts over the operator's", () => {
    const revealed = revealContacts(masked, {
      slug: 'aram',
      phone: '+37491000001',
      whatsapp: '+37491000002',
      telegram: 'aram_tow',
    })
    expect(revealed).toEqual({
      slug: 'aram',
      phone: '+37491000001',
      whatsapp: '+37491000002',
      telegram: 'aram_tow',
      driverName: 'Արամ',
    })
  })

  it("clears a field the driver does not have, rather than keeping the source's", () => {
    const source = { slug: 'aram', phone: '+37491000001', whatsapp: '+37491000009' }
    const revealed = revealContacts(source, { slug: 'aram', phone: '+37491000001' })
    expect(revealed).not.toHaveProperty('whatsapp')
  })

  it("never applies another driver's contacts", () => {
    expect(revealContacts(masked, { slug: 'other', phone: '+37491000001' })).toBe(masked)
  })
})

describe('wiring', () => {
  it('every contact button goes through useDriverContacts', () => {
    // usePhoneActions is the single funnel for cards, the profile and the
    // sticky bar; reading the raw prop there would show an admin the
    // operator's number on every button.
    expect(read('../composables/usePhoneActions.ts')).toMatch(/useDriverContacts\(source\)/)
  })

  it('the profile prints the number it dials', () => {
    const page = read('../pages/tow-trucks/[slug].vue')
    expect(page).toContain('{{ contacts.phone }}')
    expect(page).not.toContain('{{ towTruck.phone }}')
  })

  it('the free-route card dials through it too', () => {
    expect(read('../components/free-routes/FreeRouteCard.vue')).toMatch(/useDriverContacts\(/)
  })

  it("keeps the operator's number out of a driver's Google business data", () => {
    expect(read('../utils/schemaOrg.ts')).toMatch(/isPlatformPhone\(truck\.phone\) \? \{\} : \{ telephone: truck\.phone \}/)
  })

  it('asks for the real numbers only on the client, ADMIN only, without a redirect on expiry', () => {
    const store = read('../stores/adminContacts.ts')
    expect(store).toContain('import.meta.client')
    expect(store).toContain("role !== 'ADMIN'")
    expect(read('../repositories/admin.repository.ts')).toMatch(
      /'\/admin\/tow-trucks\/contacts'[\s\S]{0,200}redirectOnExpiredSession: false/,
    )
  })
})
