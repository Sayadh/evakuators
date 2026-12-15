import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common'
import { IsBoolean, IsOptional, IsString, ValidateIf } from 'class-validator'
import { AdminJwtGuard, type AuthenticatedAdminRequest } from '../admin-auth/admin-jwt.guard'
import { CallPhoneService, type CallPhoneState } from '../call-phone/call-phone.service'
import { ContactsModeService, type ContactsModeState } from '../contacts-mode/contacts-mode.service'
import { PrismaService } from '../prisma/prisma.service'
import { SubscriptionsRepository } from '../subscriptions/subscriptions.repository'

export class UpdateContactsModeDto {
  @IsBoolean()
  paidOnly!: boolean
}

export class UpdateCallPhoneDto {
  @IsBoolean()
  useSecondary!: boolean

  /** Omitted: keep the stored number. null: forget it. Format is checked by CallPhoneService. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  secondary?: string | null
}

/**
 * The public settings every page's SSR reads. One value since the design
 * switch was removed (2026-12-15): the number the call buttons dial.
 */
export interface PublicSiteSettingsApi {
  callPhone: string
}

export interface AdminContactsModeApi extends ContactsModeState {
  /** CONTACTS_PAID_ONLY from the env — what applies while `source` is `env` */
  envDefault: boolean
  /** Active drivers with no running paid subscription — whose own number "paid only" hides */
  unpaidActiveDrivers: number
}

@Controller()
export class SiteSettingsController {
  constructor(
    private readonly contactsMode: ContactsModeService,
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsRepository,
    private readonly callPhone: CallPhoneService,
  ) {}

  /** Public: every page's SSR reads it (cached a few seconds server-side) */
  @Get('site-settings')
  async get(): Promise<PublicSiteSettingsApi> {
    return { callPhone: await this.callPhone.activePhone() }
  }

  /**
   * ADMIN only (2026-12-15): whose contacts the public site shows, plus how
   * many drivers "paid only" would hide — the confirmation dialog states it.
   */
  @UseGuards(AdminJwtGuard)
  @Get('admin/site-settings/contacts')
  async getContactsMode(): Promise<AdminContactsModeApi> {
    return this.contactsModeView()
  }

  @UseGuards(AdminJwtGuard)
  @Put('admin/site-settings/contacts')
  async setContactsMode(
    @Req() req: AuthenticatedAdminRequest,
    @Body() dto: UpdateContactsModeDto,
  ): Promise<AdminContactsModeApi> {
    await this.contactsMode.set(dto.paidOnly, req.adminUserId)
    return this.contactsModeView()
  }

  /** ADMIN only (2026-12-15): which number the site's call buttons dial */
  @UseGuards(AdminJwtGuard)
  @Get('admin/site-settings/call-phone')
  getCallPhone(): Promise<CallPhoneState> {
    return this.callPhone.state()
  }

  @UseGuards(AdminJwtGuard)
  @Put('admin/site-settings/call-phone')
  setCallPhone(@Req() req: AuthenticatedAdminRequest, @Body() dto: UpdateCallPhoneDto): Promise<CallPhoneState> {
    return this.callPhone.set({ useSecondary: dto.useSecondary, secondary: dto.secondary }, req.adminUserId)
  }

  private async contactsModeView(): Promise<AdminContactsModeApi> {
    const [state, active] = await Promise.all([
      this.contactsMode.state(),
      this.prisma.towTruck.findMany({ where: { isActive: true }, select: { id: true } }),
    ])
    const ids = active.map((truck) => truck.id)
    const paid = await this.subscriptions.findPaidThroughAfter(ids, new Date())
    return { ...state, envDefault: this.contactsMode.envDefault, unpaidActiveDrivers: ids.length - paid.size }
  }
}
