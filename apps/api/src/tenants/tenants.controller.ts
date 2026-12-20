import { Controller, Get, NotFoundException } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { TenantsService } from './tenants.service.js';

@Controller('tenants/current')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Get()
  @RequirePermissions('tenant.read')
  async getCurrent() {
    const tenant = await this.tenantsService.getCurrent();
    if (!tenant) throw new NotFoundException('Tenant not found in the active context.');
    return tenant;
  }

  @Get('summary')
  @RequirePermissions('tenant.read')
  getSummary() {
    return this.tenantsService.getSummary();
  }
}
