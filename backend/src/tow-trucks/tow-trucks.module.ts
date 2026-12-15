import { Module } from '@nestjs/common'
import { CallPhoneModule } from '../call-phone/call-phone.module'
import { ContactsModeModule } from '../contacts-mode/contacts-mode.module'
import { ReviewsModule } from '../reviews/reviews.module'
import { SubscriptionsDataModule } from '../subscriptions/subscriptions-data.module'
import { ContactVisibilityService } from './contact-visibility'
import { TowTrucksController } from './tow-trucks.controller'
import { TowTrucksRepository } from './tow-trucks.repository'
import { TowTrucksService } from './tow-trucks.service'

@Module({
  // For ReviewsRepository only — the listing attaches each card's approved
  // review aggregate. One-directional: ReviewsModule knows nothing about this
  // module, so there is no cycle.
  imports: [ReviewsModule, SubscriptionsDataModule, ContactsModeModule, CallPhoneModule],
  controllers: [TowTrucksController],
  providers: [TowTrucksService, TowTrucksRepository, ContactVisibilityService],
  exports: [TowTrucksService, TowTrucksRepository, ContactVisibilityService],
})
export class TowTrucksModule {}
