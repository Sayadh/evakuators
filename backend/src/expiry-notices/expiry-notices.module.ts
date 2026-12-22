import { Module } from '@nestjs/common'
import { AdminAuthModule } from '../admin-auth/admin-auth.module'
import { ContactsModeModule } from '../contacts-mode/contacts-mode.module'
import { SubscriptionsDataModule } from '../subscriptions/subscriptions-data.module'
import { TelegramModule } from '../telegram/telegram.module'
import { ExpiryNoticesRepository } from './expiry-notices.repository'
import { ExpiryNoticesService } from './expiry-notices.service'

/** A leaf: it reads the other modules and nothing imports it, so it closes no cycle */
@Module({
  imports: [AdminAuthModule, ContactsModeModule, SubscriptionsDataModule, TelegramModule],
  providers: [ExpiryNoticesRepository, ExpiryNoticesService],
})
export class ExpiryNoticesModule {}
