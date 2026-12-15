import { Module } from '@nestjs/common'
import { AdminAuthModule } from '../admin-auth/admin-auth.module'
import { CallPhoneModule } from '../call-phone/call-phone.module'
import { ContactsModeModule } from '../contacts-mode/contacts-mode.module'
import { SubscriptionsDataModule } from '../subscriptions/subscriptions-data.module'
import { SiteSettingsController } from './site-settings.controller'

/** Site-wide settings switched from /admin: the call buttons' number and whose contacts the site shows */
@Module({
  imports: [AdminAuthModule, ContactsModeModule, SubscriptionsDataModule, CallPhoneModule],
  controllers: [SiteSettingsController],
})
export class SiteSettingsModule {}
