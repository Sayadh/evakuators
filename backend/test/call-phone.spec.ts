import { BadRequestException } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { CALL_PHONE_KEY, CallPhoneService, PRIMARY_CALL_PHONE, parseCallPhone } from '../src/call-phone/call-phone.service'

const SECOND = '+37455000111'

function setup(stored?: unknown) {
  const table = new Map<string, unknown>()
  if (stored !== undefined) table.set(CALL_PHONE_KEY, stored)
  let failing = false
  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (failing) throw new Error('db down')
    if (text.startsWith('SELECT')) {
      return table.has(CALL_PHONE_KEY) ? [{ value: table.get(CALL_PHONE_KEY), updatedAt: new Date('2026-12-15T10:00:00Z') }] : []
    }
    table.set(params[0] as string, JSON.parse(params[1] as string))
    return []
  })
  const service = new CallPhoneService({} as never)
  ;(service as unknown as { db: { query: typeof query } }).db = { query }
  return { service, query, table, fail: () => (failing = true) }
}

describe('parseCallPhone', () => {
  it('nothing stored, or anything malformed, dials the primary', () => {
    for (const value of [undefined, null, 'x', 42, {}, { useSecondary: 'yes', secondary: SECOND }]) {
      expect(parseCallPhone(value).active).toBe(PRIMARY_CALL_PHONE)
    }
  })

  it('switched on with a valid second number dials it', () => {
    expect(parseCallPhone({ useSecondary: true, secondary: SECOND }).active).toBe(SECOND)
  })

  it('switched on with an invalid number falls back to the primary — never an empty button', () => {
    const state = parseCallPhone({ useSecondary: true, secondary: '055 000 111' })
    expect(state.active).toBe(PRIMARY_CALL_PHONE)
    expect(state.useSecondary).toBe(false)
  })

  it('switched off keeps the second number for next time', () => {
    const state = parseCallPhone({ useSecondary: false, secondary: SECOND })
    expect(state).toMatchObject({ active: PRIMARY_CALL_PHONE, secondary: SECOND, useSecondary: false })
  })
})

describe('CallPhoneService', () => {
  it('switch on → the second line at once; switch off → back to the primary, number kept', async () => {
    const { service } = setup()
    expect(await service.activePhone()).toBe(PRIMARY_CALL_PHONE)
    expect((await service.set({ useSecondary: true, secondary: SECOND }, 1)).active).toBe(SECOND)
    expect(await service.activePhone()).toBe(SECOND)
    const off = await service.set({ useSecondary: false }, 1)
    expect(off).toMatchObject({ active: PRIMARY_CALL_PHONE, secondary: SECOND })
  })

  it('refuses to switch on without a second number', async () => {
    const { service } = setup()
    await expect(service.set({ useSecondary: true }, 1)).rejects.toBeInstanceOf(BadRequestException)
  })

  it('refuses a malformed number and the primary itself', async () => {
    const { service } = setup()
    await expect(service.set({ useSecondary: false, secondary: '055000111' }, 1)).rejects.toBeInstanceOf(BadRequestException)
    await expect(service.set({ useSecondary: true, secondary: PRIMARY_CALL_PHONE }, 1)).rejects.toBeInstanceOf(BadRequestException)
  })

  it('a failed read keeps the last known number; with nothing known, the primary', async () => {
    const { service, fail } = setup({ useSecondary: true, secondary: SECOND })
    const now = Date.now()
    expect(await service.activePhone(now)).toBe(SECOND)
    fail()
    expect(await service.activePhone(now + 60_000)).toBe(SECOND)

    const fresh = setup()
    fresh.fail()
    expect(await fresh.service.activePhone()).toBe(PRIMARY_CALL_PHONE)
  })
})
