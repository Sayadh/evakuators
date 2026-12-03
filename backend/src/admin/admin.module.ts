import { Module } from '@nestjs/common'
import { AdminAuthModule } from '../admin-auth/admin-auth.module'
import { PrivacyConsentModule } from '../privacy-consent/privacy-consent.module'
import { ProfileChangesModule } from '../profile-changes/profile-changes.module'
import { RegistrationModule } from '../registration/registration.module'
import { ReviewsModule } from '../reviews/reviews.module'
import { StorageModule } from '../storage/storage.module'
import { SubscriptionsModule } from '../subscriptions/subscriptions.module'
import { TelegramModule } from '../telegram/telegram.module'
import { TowTrucksModule } from '../tow-trucks/tow-trucks.module'
import { AdminController } from './admin.controller'
import { AdminService } from './admin.service'
import { AdminDriversController } from './admin-drivers.controller'
import { AdminDriversService } from './admin-drivers.service'
import { ReferralsModule } from '../referrals/referrals.module'

@Module({
  imports: [
    ReferralsModule,
    RegistrationModule,
    ReviewsModule,
    TowTrucksModule,
    TelegramModule,
    AdminAuthModule,
    StorageModule,
    // The driver-edit moderation queue. No cycle: ProfileChangesModule knows
    // nothing about admin auth, it just exposes approve/reject.
    ProfileChangesModule,
    // Only so approve() can move a registration's consent onto the truck it
    // creates. Nothing here ever writes a consent — an admin cannot consent on
    // a driver's behalf, which is why the module exposes no admin route at all.
    PrivacyConsentModule,
    // For SubscriptionsRepository — /admin/payments reads each driver's
    // coverage. Writing a payment lives in that module's own admin service, so
    // there is no cycle: SubscriptionsModule knows nothing about AdminModule.
    SubscriptionsModule,
  ],
  controllers: [AdminController, AdminDriversController],
  providers: [AdminService, AdminDriversService],
  // For the nearest-drivers search in live-dispatch, which needs app positions this module cannot read.
  exports: [AdminDriversService],
})
export class AdminModule {}
