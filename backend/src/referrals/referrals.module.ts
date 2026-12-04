import { Module } from '@nestjs/common'
import { AdminAuthModule } from '../admin-auth/admin-auth.module'
import { CommissionModule } from '../commission/commission.module'
import { ReferralsController } from './referrals.controller'
import { ReferralsRepository } from './referrals.repository'
import { ReferralsService } from './referrals.service'

/** Jobs the operator hands to drivers, and the commission owed on them */
@Module({
  imports: [AdminAuthModule, CommissionModule],
  controllers: [ReferralsController],
  providers: [ReferralsService, ReferralsRepository],
  exports: [ReferralsRepository],
})
export class ReferralsModule {}
