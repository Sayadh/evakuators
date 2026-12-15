import { Module, forwardRef } from '@nestjs/common'
import { AdminAuthModule } from '../admin-auth/admin-auth.module'
import { ContactsModeModule } from '../contacts-mode/contacts-mode.module'
import { IdramModule } from '../idram/idram.module'
import { DriverAuthModule } from '../driver-auth/driver-auth.module'
import { TowTrucksModule } from '../tow-trucks/tow-trucks.module'
import { AdminSubscriptionsController } from './admin-subscriptions.controller'
import { AdminSubscriptionsService } from './admin-subscriptions.service'
import { MySubscriptionPaymentsController } from './my-subscription-payments.controller'
import { MySubscriptionPlansController } from './my-subscription-plans.controller'
import { SubscriptionsDataModule } from './subscriptions-data.module'
import { SubscriptionsService } from './subscriptions.service'

// DriverAuthModule for DriverJwtGuard and AdminAuthModule for AdminJwtGuard —
// the same imports every /my/* and /admin/* controller's module makes.
// TowTrucksModule for TowTrucksRepository (the admin grant checks the driver
// exists before recording money against them).
@Module({
  imports: [
    DriverAuthModule,
    AdminAuthModule,
    TowTrucksModule,
    SubscriptionsDataModule,
    ContactsModeModule,
    forwardRef(() => IdramModule),
  ],
  controllers: [
    MySubscriptionPlansController,
    MySubscriptionPaymentsController,
    AdminSubscriptionsController,
  ],
  providers: [
    SubscriptionsService,
    AdminSubscriptionsService,
  ],
  // AdminService reads coverage for the /admin/payments list; SubscriptionsService
  // carries the one confirmation path, which IdramModule calls when a payment lands.
  exports: [SubscriptionsService, SubscriptionsDataModule],
})
export class SubscriptionsModule {}
