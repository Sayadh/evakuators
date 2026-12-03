import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common'
import { AdminJwtGuard } from '../admin-auth/admin-jwt.guard'
import { AdminDriversService, type AdminDriversApi } from './admin-drivers.service'
import { AdminDriversQuery } from './dto/admin-drivers.query'

/** The operator's call list: active drivers with their real contacts */
@UseGuards(AdminJwtGuard)
@Controller('admin/drivers')
export class AdminDriversController {
  constructor(private readonly adminDriversService: AdminDriversService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: AdminDriversQuery): Promise<AdminDriversApi> {
    return this.adminDriversService.list(query)
  }
}
