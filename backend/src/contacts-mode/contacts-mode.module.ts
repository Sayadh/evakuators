import { Module } from '@nestjs/common'
import { ContactsModeService } from './contacts-mode.service'

/**
 * No imports on purpose (PrismaModule is global): TowTrucksModule,
 * SubscriptionsModule and SiteSettingsModule all read it, and a leaf module
 * can never close a cycle between them.
 */
@Module({
  providers: [ContactsModeService],
  exports: [ContactsModeService],
})
export class ContactsModeModule {}
