import { Module } from '@nestjs/common'
import { RouteMatrixService } from './route-matrix.service'
import { RouteQuotaService } from './route-quota.service'

/**
 * Road distances, and the one daily budget they are paid for from.
 *
 * Kept beside `nearest` rather than inside it: the budget is shared
 * infrastructure (see routing.constants.ts), not a detail of one feature.
 *
 * `RouteQuotaService` is a singleton and must stay one — see its own comment
 * on why the count is in memory and global rather than per visitor.
 */
@Module({
  providers: [RouteMatrixService, RouteQuotaService],
  exports: [RouteMatrixService, RouteQuotaService],
})
export class RoutingModule {}
