import { Module } from '@nestjs/common'
import { SubscriptionsRepository } from './subscriptions.repository'

/**
 * The payment ledger's repository on its own, with nothing it depends on but
 * Prisma (global).
 *
 * Split out of `SubscriptionsModule` (2026-12) because `TowTrucksModule` now
 * needs it — every public read asks whether a driver has paid before it
 * publishes their phone (`tow-trucks/contact-visibility.ts`) — and
 * `SubscriptionsModule` already imports `TowTrucksModule`. Importing the whole
 * module back would be a cycle; importing just the data access is not one.
 */
@Module({
  providers: [SubscriptionsRepository],
  exports: [SubscriptionsRepository],
})
export class SubscriptionsDataModule {}
