/**
 * Which kind of device a contact click came from, read off the request's
 * `User-Agent` header — server-side, so the client cannot opt itself into a
 * driver notice.
 *
 * Why it matters: «Զանգահարել» is a `tel:` link. On a phone it opens the
 * dialer; on a computer it usually does nothing (or offers FaceTime/Skype), so
 * a desktop click almost never becomes a call. Those clicks were sending the
 * driver «ձեր համարը վերցրել են» with no call behind it — the exact
 * overpromise the notice wording works hard to avoid.
 *
 * Rules applied in AnalyticsTrackingService.track():
 * - desktop `PHONE_CLICK` — not counted, no notice;
 * - desktop `WHATSAPP_CLICK` — counted (WhatsApp Web/Desktop is a real
 *   contact), but no notice;
 * - everything from a mobile device — unchanged.
 *
 * Known, accepted misses:
 * - iPadOS Safari reports a Macintosh User-Agent and is classed as desktop;
 * - a Mac paired with an iPhone (Continuity) CAN place a `tel:` call, and is
 *   still classed as desktop.
 * A missing header is treated as desktop: no real browser omits it, so the
 * only senders without one are scripts, which should not notify anyone.
 */
export type ContactDevice = 'mobile' | 'desktop'

const MOBILE_USER_AGENT = /Android|iPhone|iPod|iPad|Mobile|Windows Phone|IEMobile|BlackBerry|Opera Mini/i

export function contactDeviceFromUserAgent(userAgent: string | undefined): ContactDevice {
  return userAgent && MOBILE_USER_AGENT.test(userAgent) ? 'mobile' : 'desktop'
}
