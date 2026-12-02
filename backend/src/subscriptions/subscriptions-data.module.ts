import { Module } from '@nestjs/common'
import { SubscriptionsRepository } from './subscriptions.repository'

/** Split out so TowTrucksModule can read payments without importing SubscriptionsModule (a cycle). */
@Module({
  providers: [SubscriptionsRepository],
  exports: [SubscriptionsRepository],
})
export class SubscriptionsDataModule {}
