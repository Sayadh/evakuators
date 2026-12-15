import { describe, expect, it, vi } from 'vitest'
import { AnalyticsTrackingService } from '../src/analytics/analytics-tracking.service'
import { AnalyticsEventType } from '../src/analytics/analytics.enums'
import { contactDeviceFromUserAgent } from '../src/analytics/contact-device'
import type { TrackEventDto } from '../src/analytics/dto/track-event.dto'

/**
 * A `tel:` click from a computer almost never becomes a call, so it must not
 * send the driver «ձեր համարը վերցրել են» — and is not counted either.
 * A desktop WhatsApp click IS counted (WhatsApp Web), but notifies nobody.
 */

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

describe('contactDeviceFromUserAgent', () => {
  it('classes phones as mobile', () => {
    expect(contactDeviceFromUserAgent(IPHONE)).toBe('mobile')
    expect(contactDeviceFromUserAgent(ANDROID)).toBe('mobile')
  })

  it('classes computers as desktop', () => {
    expect(contactDeviceFromUserAgent(WINDOWS)).toBe('desktop')
    expect(contactDeviceFromUserAgent(MAC)).toBe('desktop')
  })

  it('treats a missing header as desktop, so a script notifies nobody', () => {
    expect(contactDeviceFromUserAgent(undefined)).toBe('desktop')
    expect(contactDeviceFromUserAgent('')).toBe('desktop')
  })
})

function setup(options: { paid?: boolean; duplicate?: boolean; paidOnly?: boolean } = {}) {
  const recordEvent = vi.fn().mockResolvedValue(!options.duplicate)
  const notifyContactIntent = vi.fn().mockResolvedValue(undefined)
  const isPaid = vi.fn().mockResolvedValue(options.paid ?? true)
  const notifyCardCall = vi.fn().mockResolvedValue(undefined)
  const driver = { driverName: 'Արամ Պետրոսյան', companyName: null, phone: '+37499500001' }
  const service = new AnalyticsTrackingService(
    { recordEvent, countContactEventsOnDay: vi.fn().mockResolvedValue(1) } as never,
    {} as never,
    {
      findStatusById: vi.fn().mockResolvedValue({ id: 7, isActive: true }),
      findContactById: vi.fn().mockResolvedValue(driver),
    } as never,
    { create: vi.fn().mockReturnValue({ statDate: '2026-11-27' }) } as never,
    {} as never,
    { notifyContactIntent } as never,
    { isPaid, paidOnly: async () => options.paidOnly ?? true } as never,
    { notifyCardCall } as never,
  )
  return { service, recordEvent, notifyContactIntent, notifyCardCall, driver }
}

const dto = (eventType: AnalyticsEventType): TrackEventDto => ({
  towTruckId: 7,
  eventType,
  visitorId: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('AnalyticsTrackingService.track — device rules', () => {
  it('mobile phone click: counted and notified', async () => {
    const { service, recordEvent, notifyContactIntent } = setup()
    expect(await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')).toBe(true)
    await flush()
    expect(recordEvent).toHaveBeenCalledOnce()
    expect(notifyContactIntent).toHaveBeenCalledWith(7, AnalyticsEventType.PHONE_CLICK)
  })

  it('desktop phone click: neither counted nor notified', async () => {
    const { service, recordEvent, notifyContactIntent } = setup()
    expect(await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'desktop')).toBe(false)
    await flush()
    expect(recordEvent).not.toHaveBeenCalled()
    expect(notifyContactIntent).not.toHaveBeenCalled()
  })

  it('desktop WhatsApp click: counted, not notified', async () => {
    const { service, recordEvent, notifyContactIntent } = setup()
    expect(await service.track(dto(AnalyticsEventType.WHATSAPP_CLICK), 'desktop')).toBe(true)
    await flush()
    expect(recordEvent).toHaveBeenCalledOnce()
    expect(notifyContactIntent).not.toHaveBeenCalled()
  })

  it('mobile phone click on an unpaid driver: counted, not notified', async () => {
    const { service, recordEvent, notifyContactIntent } = setup({ paid: false })
    expect(await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')).toBe(true)
    await flush()
    expect(recordEvent).toHaveBeenCalledOnce()
    expect(notifyContactIntent).not.toHaveBeenCalled()
  })

  it('mobile phone click on an unpaid driver: the operator is told whose card it was', async () => {
    const { service, notifyCardCall, driver } = setup({ paid: false })
    await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')
    await flush()
    expect(notifyCardCall).toHaveBeenCalledWith(driver)
  })

  it('the same customer pressing again the same day sends the operator nothing more', async () => {
    // recordEvent answers false for a repeat (visitor, truck, event, day) — the dedup the notice rides on
    const { service, notifyCardCall } = setup({ paid: false, duplicate: true })
    await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')
    await flush()
    expect(notifyCardCall).not.toHaveBeenCalled()
  })

  it('the operator is not told about a paid driver, nor about a WhatsApp click', async () => {
    const paid = setup()
    await paid.service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')
    const unpaid = setup({ paid: false })
    await unpaid.service.track(dto(AnalyticsEventType.WHATSAPP_CLICK), 'mobile')
    await flush()
    expect(paid.notifyCardCall).not.toHaveBeenCalled()
    expect(unpaid.notifyCardCall).not.toHaveBeenCalled()
  })

  it('with every number public, an unpaid driver\'s call notifies neither the operator nor the driver', async () => {
    const { service, recordEvent, notifyCardCall, notifyContactIntent } = setup({ paid: false, paidOnly: false })
    expect(await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')).toBe(true)
    await flush()
    expect(recordEvent).toHaveBeenCalledOnce()
    expect(notifyCardCall).not.toHaveBeenCalled()
    expect(notifyContactIntent).not.toHaveBeenCalled()
  })

  it('with every number public, a paid driver is notified exactly as before', async () => {
    const { service, notifyContactIntent } = setup({ paidOnly: false })
    await service.track(dto(AnalyticsEventType.PHONE_CLICK), 'mobile')
    await flush()
    expect(notifyContactIntent).toHaveBeenCalledWith(7, AnalyticsEventType.PHONE_CLICK)
  })

  it('desktop page view: still counted', async () => {
    const { service, recordEvent } = setup()
    expect(await service.track(dto(AnalyticsEventType.PAGE_VIEW), 'desktop')).toBe(true)
    expect(recordEvent).toHaveBeenCalledOnce()
  })
})
