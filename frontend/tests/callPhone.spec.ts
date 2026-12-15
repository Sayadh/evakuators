import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { formatIntlPhone } from '~/utils/formatPhone'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('the call line (2026-12-15)', () => {
  it('formats a stored number the way the site writes its own', () => {
    expect(formatIntlPhone('+37455000111')).toBe('+374 55 00 01 11')
    expect(formatIntlPhone('+374 77 13 54 66')).toBe('+374 77 13 54 66')
    expect(formatIntlPhone('not a phone')).toBe('not a phone')
  })

  it('every call button dials the call line, not the hard-coded business number', () => {
    const cta = read('../components/dispatch/DispatchCallCta.vue')
    expect(cta).toMatch(/useCallPhone\(\)/)
    expect(cta).not.toMatch(/CONTACT_PHONE/)
  })

  it('the places that say who we are keep the business number', () => {
    for (const file of ['../components/layout/AppFooter.vue', '../pages/contact.vue', '../pages/privacy.vue']) {
      expect(read(file), file).not.toMatch(/useCallPhone/)
    }
    expect(read('../utils/schemaOrg.ts')).not.toMatch(/useCallPhone/)
  })

  it('the SSR plugin fills it, and anything that is not +374XXXXXXXX means the business number', () => {
    const plugin = read('../plugins/site-settings.ts')
    expect(plugin).toMatch(/useCallPhoneState\(\)/)
    expect(plugin).toContain('/^\\+374\\d{8}$/.test(settings.callPhone)')
  })
})
