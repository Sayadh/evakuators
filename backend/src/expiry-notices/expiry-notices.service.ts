import { Injectable, Logger } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { AdminNotificationService } from '../admin-auth/admin-notification.service'
import { ARMENIA_TIMEZONE } from '../common/armenia-day'
import { ContactsModeService } from '../contacts-mode/contacts-mode.service'
import { SubscriptionsRepository } from '../subscriptions/subscriptions.repository'
import { TelegramService } from '../telegram/telegram.service'
import {
  MIN_PURCHASE_AGE_MS,
  adminEntry,
  driverMessage,
  dueNotice,
  noticeTime,
  noticeWindowEnd,
  type DeliveryOutcome,
  type ExpiringDriver,
  type ExpiringItem,
} from './expiry-notice.rules'
import { ExpiryNoticesRepository } from './expiry-notices.repository'

/**
 * Tells a driver, 7 and 3 days before and on the last day, that what he paid
 * for is running out — and tells the admins about every one of them, marking
 * who could not be reached and has to be phoned.
 */
@Injectable()
export class ExpiryNoticesService {
  private readonly logger = new Logger(ExpiryNoticesService.name)

  constructor(
    private readonly repository: ExpiryNoticesRepository,
    private readonly subscriptionsRepository: SubscriptionsRepository,
    private readonly contactsMode: ContactsModeService,
    private readonly telegram: TelegramService,
    private readonly adminNotification: AdminNotificationService,
  ) {}

  /**
   * Hourly through the day although one run does all the work: a restart at
   * 10:00 then costs an hour, not the notice. Repeats are free — `claim` lets
   * each notice through once.
   */
  @Cron('0 10-20 * * *', { timeZone: ARMENIA_TIMEZONE })
  async sendDue(): Promise<void> {
    await this.run(new Date())
  }

  async run(now: Date): Promise<void> {
    const at = noticeTime(now)
    if (!at) return

    const until = noticeWindowEnd(at)
    const [subscriptions, promotions] = await Promise.all([
      this.subscriptionsRepository.findCoverageEndingBetween(now, until),
      this.repository.findEndingPromotions(now, until, new Date(now.getTime() - MIN_PURCHASE_AGE_MS)),
    ])
    const due = [...subscriptions.map((row) => ({ ...row, product: 'SUBSCRIPTION' as const })), ...promotions]
      .map((item) => ({ item, daysBefore: dueNotice(item.endsAt, at) }))
      .sort((a, b) => a.item.endsAt.getTime() - b.item.endsAt.getTime())
    const drivers = await this.repository.findDrivers([...new Set(due.map(({ item }) => item.towTruckId))])
    const paidContactsOnly = await this.contactsMode.paidOnly()

    const entries: string[] = []
    // One at a time: a handful a day, and Telegram limits bursts
    for (const { item, daysBefore } of due) {
      const driver = drivers.get(item.towTruckId)
      if (!driver || daysBefore === null) continue
      // Claimed before sending: a crash in between loses one notice, the other
      // order would repeat it every hour
      if (!(await this.repository.claim(item, daysBefore))) continue
      const outcome = await this.notifyDriver(item, driver, paidContactsOnly, now)
      entries.push(adminEntry(item, driver, outcome, now))
    }
    if (entries.length === 0) return

    await this.adminNotification.notifyExpiring(entries)
    this.logger.log(`Expiry notices: ${entries.length} sent out`)
  }

  private async notifyDriver(
    item: ExpiringItem,
    driver: ExpiringDriver,
    paidContactsOnly: boolean,
    now: Date,
  ): Promise<DeliveryOutcome> {
    if (driver.telegramChatId === null) return 'no-telegram'
    try {
      await this.telegram.sendMessage(driver.telegramChatId, driverMessage(item, driver, paidContactsOnly, now), {
        text: 'Երկարաձգել',
        url: this.telegram.loginUrl,
      })
      return 'sent'
    } catch (error) {
      // Not retried: the admins' message says he was not reached
      this.logger.warn(`Expiry notice to TowTruck #${driver.id} failed: ${String(error)}`)
      return 'failed'
    }
  }
}
