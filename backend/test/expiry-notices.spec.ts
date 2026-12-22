import { describe, expect, it, vi } from 'vitest'
import { AdminNotificationService } from '../src/admin-auth/admin-notification.service'
import {
  driverMessage,
  dueNotice,
  endLabel,
  noticeTime,
  noticeWindowEnd,
  type ExpiringDriver,
  type ExpiringItem,
} from '../src/expiry-notices/expiry-notice.rules'
import { ExpiryNoticesService } from '../src/expiry-notices/expiry-notices.service'

/** 22.12.2026, 10:00 in Yerevan */
const AT = new Date('2026-12-22T06:00:00.000Z')
const HOUR = 60 * 60 * 1000
const after = (days: number, hours = 1) => new Date(AT.getTime() + (days * 24 + hours) * HOUR)

const driver = (over: Partial<ExpiringDriver> = {}): ExpiringDriver => ({
  id: 1,
  driverName: 'Արամ',
  companyName: null,
  phone: '+37491000001',
  telegramChatId: 111n,
  worksOnCommission: true,
  ...over,
})
const subscription = (endsAt: Date, towTruckId = 1): ExpiringItem => ({ towTruckId, product: 'SUBSCRIPTION', endsAt })

describe('when a notice is due', () => {
  it('waits for ten in the morning, Armenia time', () => {
    expect(noticeTime(new Date('2026-12-22T05:59:00.000Z'))).toBeNull()
    expect(noticeTime(new Date('2026-12-22T11:20:00.000Z'))).toEqual(AT)
  })

  it('is due 7 and 3 days before, and on the last day — nothing in between', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((days) => dueNotice(after(days), AT))).toEqual([0, null, null, 3, null, null, null, 7, null])
  })

  it('announces a period ending at night the morning before, never after it ended', () => {
    // 23.12, 02:00 in Yerevan
    const night = new Date('2026-12-22T22:00:00.000Z')
    expect(dueNotice(night, AT)).toBe(0)
    expect(endLabel(night, AT)).toBe('վաղը (23.12.2026)')
    expect(dueNotice(night, new Date(AT.getTime() + 24 * HOUR))).toBeNull()
  })

  it('looks far enough ahead to see every notice it can send', () => {
    expect(noticeWindowEnd(AT).getTime()).toBeGreaterThan(after(7, 23).getTime())
  })
})

describe('what the driver is told he loses', () => {
  const item = subscription(after(3))

  it('on commission: he works for a percentage only and gets no direct calls', () => {
    const text = driverMessage(item, driver(), true, AT)
    expect(text).toContain('25.12.2026')
    expect(text).toContain('միայն տոկոսով')
    expect(text).toContain('ուղիղ զանգեր')
    expect(text).not.toContain('կայքում այլևս չի երևա')
  })

  it('by payment only: his page leaves the site', () => {
    const text = driverMessage(item, driver({ worksOnCommission: false }), true, AT)
    expect(text).toContain('կայքում այլևս չի երևա')
    expect(text).not.toContain('տոկոսով')
  })

  it('claims no hidden number while the site shows everyone’s', () => {
    expect(driverMessage(item, driver(), false, AT)).not.toContain('կթաքնվի')
  })

  it('a placement: only the top position', () => {
    const text = driverMessage({ ...item, product: 'PROMOTION_AREA' }, driver(), true, AT)
    expect(text).toContain('Ամբողջ սպասարկման տարածքում')
    expect(text).not.toContain('կթաքնվի')
  })
})

describe('ExpiryNoticesService.run', () => {
  function build(options: { items: ExpiringItem[]; drivers?: ExpiringDriver[]; sendFails?: boolean }) {
    const claimed = new Set<string>()
    const drivers = options.drivers ?? [driver()]
    const sendMessage = vi.fn(async () => {
      if (options.sendFails) throw new Error('blocked')
    })
    const notifyExpiring = vi.fn(async (_entries: string[]) => undefined)
    const service = new ExpiryNoticesService(
      {
        findEndingPromotions: vi.fn(async () => []),
        findDrivers: vi.fn(async (ids: number[]) => new Map(drivers.filter((d) => ids.includes(d.id)).map((d) => [d.id, d]))),
        claim: vi.fn(async (item: ExpiringItem, days: number) => {
          const key = `${item.towTruckId}/${item.product}/${item.endsAt.getTime()}/${days}`
          return !claimed.has(key) && !!claimed.add(key)
        }),
      } as never,
      { findCoverageEndingBetween: vi.fn(async () => options.items) } as never,
      { paidOnly: vi.fn(async () => true) } as never,
      { sendMessage, loginUrl: 'https://evakuators.am/login' } as never,
      { notifyExpiring } as never,
    )
    return { service, sendMessage, notifyExpiring }
  }

  it('tells the driver, and tells the admins he was told', async () => {
    const { service, sendMessage, notifyExpiring } = build({ items: [subscription(after(3))] })
    await service.run(AT)
    expect(sendMessage).toHaveBeenCalledWith(111n, expect.stringContaining('Բաժանորդագրություն'), expect.objectContaining({ url: 'https://evakuators.am/login' }))
    expect(notifyExpiring.mock.calls[0]![0]).toEqual([expect.stringContaining('✅')])
  })

  it('a driver without Telegram goes to the admins, to be phoned', async () => {
    const { service, sendMessage, notifyExpiring } = build({ items: [subscription(after(0))], drivers: [driver({ telegramChatId: null })] })
    await service.run(AT)
    expect(sendMessage).not.toHaveBeenCalled()
    expect(notifyExpiring.mock.calls[0]![0][0]).toMatch(/\+37491000001[\s\S]*տոկոսով[\s\S]*Telegram չունի, պետք է զանգել/)
  })

  it('a blocked bot reads as "not reached", and stops nobody else', async () => {
    const items = [subscription(after(3), 1), subscription(after(3), 2)]
    const { service, notifyExpiring } = build({ items, drivers: [driver(), driver({ id: 2 })], sendFails: true })
    await service.run(AT)
    expect(notifyExpiring.mock.calls[0]![0]).toHaveLength(2)
    expect(notifyExpiring.mock.calls[0]![0][0]).toContain('չի հասել')
  })

  it('sends once however many times the job runs that day', async () => {
    const { service, sendMessage, notifyExpiring } = build({ items: [subscription(after(7))] })
    await service.run(AT)
    await service.run(new Date(AT.getTime() + HOUR))
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(notifyExpiring).toHaveBeenCalledTimes(1)
  })

  it('says nothing for a day that is not 7, 3 or 0, nor about a deactivated driver', async () => {
    const quiet = build({ items: [subscription(after(5))] })
    await quiet.service.run(AT)
    const off = build({ items: [subscription(after(3))], drivers: [] })
    await off.service.run(AT)
    for (const { sendMessage, notifyExpiring } of [quiet, off]) {
      expect(sendMessage).not.toHaveBeenCalled()
      expect(notifyExpiring).not.toHaveBeenCalled()
    }
  })
})

describe('AdminNotificationService.notifyExpiring', () => {
  it('splits a long list so Telegram accepts every message', async () => {
    const sendMessage = vi.fn(async (_chat: bigint, _text: string) => undefined)
    const service = new AdminNotificationService(
      { findAllWithTelegramLinked: async () => [{ id: 1, telegramChatId: 5n }] } as never,
      { isConfigured: true, adminPanelUrl: 'https://evakuators.am/admin', sendMessage } as never,
    )
    await service.notifyExpiring(Array.from({ length: 40 }, (_, i) => `#${i} ${'ա'.repeat(200)}`))
    expect(sendMessage).toHaveBeenCalledTimes(3)
    for (const call of sendMessage.mock.calls) expect(call[1].length).toBeLessThan(4096)
  })
})
