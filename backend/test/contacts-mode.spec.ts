import { describe, expect, it, vi } from 'vitest'
import { CONTACTS_PAID_ONLY_KEY, ContactsModeService, parsePaidOnly } from '../src/contacts-mode/contacts-mode.service'

/** A ContactsModeService over a fake SiteSetting table */
function setup(envDefault: boolean, stored: unknown = undefined) {
  const table = new Map<string, unknown>()
  if (stored !== undefined) table.set(CONTACTS_PAID_ONLY_KEY, stored)
  let failing = false
  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (failing) throw new Error('db down')
    if (text.startsWith('SELECT')) {
      return table.has(params[0] as string)
        ? [{ value: table.get(params[0] as string), updatedAt: new Date('2026-12-15T10:00:00Z') }]
        : []
    }
    table.set(params[0] as string, JSON.parse(params[1] as string))
    return []
  })
  const prisma = { $queryRawUnsafe: query }
  const service = new ContactsModeService(prisma as never, { getOrThrow: () => envDefault } as never)
  // The service talks to PrismaSqlDatabase; swap its query for the fake table
  ;(service as unknown as { db: { query: typeof query } }).db = { query }
  return { service, query, fail: () => (failing = true) }
}

describe('ContactsModeService', () => {
  it('uses the env default until an admin picks a value', async () => {
    const { service } = setup(true)
    expect(await service.state()).toEqual({ paidOnly: true, source: 'env', updatedAt: null })
    expect(await setup(false).service.paidOnly()).toBe(false)
  })

  it("the admin's choice overrides the env, in both directions", async () => {
    expect(await setup(true, false).service.paidOnly()).toBe(false)
    expect(await setup(false, true).service.paidOnly()).toBe(true)
    expect((await setup(true, false).service.state()).source).toBe('admin')
  })

  it('a switch applies at once — the write drops the cache', async () => {
    const { service } = setup(true)
    expect(await service.paidOnly()).toBe(true)
    await service.set(false, 1)
    expect(await service.paidOnly()).toBe(false)
  })

  it('reads the table at most once per cache window', async () => {
    const { service, query } = setup(true, true)
    const now = Date.now()
    await service.paidOnly(now)
    await service.paidOnly(now + 5_000)
    expect(query).toHaveBeenCalledTimes(1)
    await service.paidOnly(now + 11_000)
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('a failed read keeps the last known value — never silently publishes everyone', async () => {
    const { service, fail } = setup(false, true)
    const now = Date.now()
    expect(await service.paidOnly(now)).toBe(true)
    fail()
    expect(await service.paidOnly(now + 60_000)).toBe(true)
  })

  it('a failed first read falls back to the env default', async () => {
    const { service, fail } = setup(true)
    fail()
    expect(await service.paidOnly()).toBe(true)
  })

  it('ignores a stored value that is not a boolean', () => {
    expect(parsePaidOnly(true)).toBe(true)
    expect(parsePaidOnly('false')).toBe(false)
    expect(parsePaidOnly('yes')).toBeNull()
    expect(parsePaidOnly(1)).toBeNull()
  })
})
