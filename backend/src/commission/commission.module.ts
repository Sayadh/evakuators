import { Module } from '@nestjs/common'
import { CommissionService } from './commission.service'

/** The one commission rule, shared by referrals and the driver wallet — see commission-rule.ts */
@Module({
  providers: [CommissionService],
  exports: [CommissionService],
})
export class CommissionModule {}
