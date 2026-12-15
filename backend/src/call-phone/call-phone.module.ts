import { Module } from '@nestjs/common'
import { CallPhoneService } from './call-phone.service'

/** A leaf (PrismaModule is global): TowTrucksModule, FreeRoutes and SiteSettings read it without a cycle */
@Module({
  providers: [CallPhoneService],
  exports: [CallPhoneService],
})
export class CallPhoneModule {}
