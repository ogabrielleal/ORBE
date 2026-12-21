import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { ProductionService } from './production.service.js';

@RequireFeatures('portal.access')
@Controller('tenants/current/portal')
export class PortalController {
  constructor(private readonly service: ProductionService) {}
  @Get('processes') @RequirePermissions('portal.intake.read') processes(){ return this.service.listProcesses(); }
  @Get('intake-options') @RequirePermissions('portal.intake.read','portfolio.read') options(){ return this.service.intakeOptions(); }
  @Get('intake') @RequirePermissions('portal.intake.read') list(@Query('limit') limit?:string){ return this.service.listIntakes(Number(limit??50)); }
  @Post('intake') @RequirePermissions('portal.intake.write') create(@Req() req:AuthenticatedRequest,@Headers('idempotency-key') key:string,@Body() body:any){
    return this.service.createIntake(req.user!.id,{...body,idempotencyKey:key});
  }
  @Get('notifications') @RequirePermissions('portal.intake.read') notifications(@Query('limit') limit?:string){ return this.service.listNotifications(Number(limit??50)); }
  @Post('notifications/:id/read') @RequirePermissions('portal.intake.read') markRead(@Param('id') id:string){ return this.service.markNotificationRead(id); }
}
