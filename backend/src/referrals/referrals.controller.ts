import { Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common'
import { AdminJwtGuard, type AuthenticatedAdminRequest } from '../admin-auth/admin-jwt.guard'
import { CreateReferralDto } from './dto/create-referral.dto'
import { ExportReferralsQuery } from './dto/export-referrals.query'
import {
  CommissionQuoteQuery,
  ListReferralsQuery,
  SetReferralAmountDto,
  SetReferralPaidDto,
  SetReferralPartiesDto,
  SetReferralRouteDto,
  SettleDriverDto,
} from './dto/referral-updates.dto'
import type { CommissionQuoteApi, ReferralApi, ReferralBalanceApi, ReferralsApi } from './referrals.types'
import { ReferralsService } from './referrals.service'
import type { CommissionRule } from '../commission/commission-rule'

/** Jobs the operator handed to a driver, what they were worth and the commission owed */
@UseGuards(AdminJwtGuard)
@Controller('admin/referrals')
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  /** The admin id comes from the session, never from the body */
  @Post()
  record(@Body() dto: CreateReferralDto, @Req() request: AuthenticatedAdminRequest): Promise<ReferralApi> {
    return this.referrals.record(dto, request.adminUserId)
  }

  @Get()
  list(@Query() query: ListReferralsQuery): Promise<ReferralsApi> {
    return this.referrals.list(query)
  }

  /** The shared commission rule — for explaining it in the message to the driver */
  @Get('commission-rule')
  rule(): Promise<CommissionRule> {
    return this.referrals.rule()
  }

  /** The commission the shared rule gives this price — the dialog's preview while typing */
  @Get('commission')
  quote(@Query() query: CommissionQuoteQuery): Promise<CommissionQuoteApi> {
    return this.referrals.quote(query.amount)
  }

  /** Drivers who still owe us commission, the biggest debt first */
  @Get('debtors')
  debtors(): Promise<ReferralBalanceApi[]> {
    return this.referrals.debtors()
  }

  /** Drivers who hand us jobs: jobs each way and the net of what is still open */
  @Get('balances')
  balances(): Promise<ReferralBalanceApi[]> {
    return this.referrals.balances()
  }

  @Get('export.xlsx')
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @Header('Content-Disposition', 'attachment; filename="uxxordumner.xlsx"')
  async exportReport(@Query() query: ExportReferralsQuery): Promise<StreamableFile> {
    return new StreamableFile(await this.referrals.exportReport(query))
  }

  /** Everything one driver owes us, or we owe him, marked paid at once — from his card */
  @Post('settle')
  settle(@Body() dto: SettleDriverDto, @Req() request: AuthenticatedAdminRequest): Promise<{ count: number; amount: number }> {
    return this.referrals.settleDriver(dto, request.adminUserId)
  }

  /** Sets aside every job still waiting for an amount; jobs with an amount stay */
  @Post('archive-no-amount')
  archiveWithoutAmount(): Promise<{ archived: number }> {
    return this.referrals.archiveWithoutAmount()
  }

  /** Re-assign: the driver who did it, its source, who handed it to us. Refused once money is paid. */
  @Patch(':id/parties')
  setParties(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetReferralPartiesDto,
    @Req() request: AuthenticatedAdminRequest,
  ): Promise<ReferralApi> {
    return this.referrals.setParties(id, dto, request.adminUserId)
  }

  /** Call the job off — it then counts nowhere. Refused once money is paid. */
  @Post(':id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedAdminRequest): Promise<{ cancelled: true }> {
    return this.referrals.cancel(id, request.adminUserId)
  }

  /** Where from → where to — words only, so allowed on a paid job too */
  @Patch(':id/route')
  setRoute(@Param('id', ParseIntPipe) id: number, @Body() dto: SetReferralRouteDto): Promise<ReferralApi> {
    return this.referrals.setRoute(id, dto)
  }

  @Patch(':id/amount')
  setAmount(@Param('id', ParseIntPipe) id: number, @Body() dto: SetReferralAmountDto): Promise<ReferralApi> {
    return this.referrals.setAmount(id, dto.orderAmount)
  }

  /** We settled the referring driver's share (or undo) */
  @Patch(':id/referrer-paid')
  setReferrerPaid(@Param('id', ParseIntPipe) id: number, @Body() dto: SetReferralPaidDto): Promise<ReferralApi> {
    return this.referrals.setReferrerSharePaid(id, dto.paid)
  }

  @Patch(':id/paid')
  setPaid(@Param('id', ParseIntPipe) id: number, @Body() dto: SetReferralPaidDto): Promise<ReferralApi> {
    return this.referrals.setPaid(id, dto.paid)
  }
}
