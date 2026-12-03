import { Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common'
import { AdminJwtGuard, type AuthenticatedAdminRequest } from '../admin-auth/admin-jwt.guard'
import { CreateDispatchReferralDto } from './dto/create-dispatch-referral.dto'
import { ListReferralsQuery, SetReferralAmountDto, SetReferralPaidDto } from './dto/referral-updates.dto'
import type { ReferralApi, ReferralsApi } from './dispatch.types'
import { ReferralsService } from './referrals.service'

/** Jobs the operator handed to a driver, what they were worth and the commission owed */
@UseGuards(AdminJwtGuard)
@Controller('admin/dispatch/referrals')
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  /** The admin id comes from the session, never from the body */
  @Post()
  record(@Body() dto: CreateDispatchReferralDto, @Req() request: AuthenticatedAdminRequest): Promise<ReferralApi> {
    return this.referrals.record(dto, request.adminUserId)
  }

  @Get()
  list(@Query() query: ListReferralsQuery): Promise<ReferralsApi> {
    return this.referrals.list(query)
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="uxxordumner.csv"')
  exportCsv(@Query() query: ListReferralsQuery): Promise<string> {
    return this.referrals.exportCsv(query)
  }

  @Patch(':id/amount')
  setAmount(@Param('id', ParseIntPipe) id: number, @Body() dto: SetReferralAmountDto): Promise<ReferralApi> {
    return this.referrals.setAmount(id, dto.orderAmount)
  }

  @Patch(':id/paid')
  setPaid(@Param('id', ParseIntPipe) id: number, @Body() dto: SetReferralPaidDto): Promise<ReferralApi> {
    return this.referrals.setPaid(id, dto.paid)
  }
}
