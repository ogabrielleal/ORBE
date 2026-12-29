import { Header, Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { PlatformAdminService } from './platform-admin.service.js';

@Controller('admin/platform')
@SkipTenant('platform')
export class PlatformAdminController {
  constructor(private readonly service: PlatformAdminService) {}
  @Header('Cache-Control','no-store')
  @Get('integration-settings')
  settings(@Req() req:AuthenticatedRequest){return this.service.settings(req.user!.id);}

  @Header('Cache-Control','no-store')
  @Patch('integration-settings/:section')
  saveSettings(@Req() req:AuthenticatedRequest,@Param('section') section:string,@Body() body:unknown){
    return this.service.settings(req.user!.id,{section,body});
  }

  @Header('Cache-Control','no-store')
  @Post('pix-automatic-trial')
  trial(@Req() req:AuthenticatedRequest,@Body() body:unknown){
    return this.service.automaticTrial(req.user!.id,body);
  }

  @Get('service-inquiries') inquiries(@Req() req:AuthenticatedRequest){return this.service.listInquiries(req.user!.id);}
  @Patch('service-inquiries/:id') updateInquiry(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown){
    return this.service.updateInquiry(req.user!.id,id,body);
  }
  @Get('users') users(@Req() req: AuthenticatedRequest) { return this.service.listUsers(req.user!.id); }
  @Get('tenants') list(@Req() req: AuthenticatedRequest) { return this.service.listTenants(req.user!.id); }
  @Post('tenants') create(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) { return this.service.createTenant(req.user!.id, body); }
  @Patch('tenants/:id') update(@Req() req: AuthenticatedRequest,@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateTenantProfile(req.user!.id,id,body); }
  @Patch('tenants/:id/limits') limits(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.setTenantLimits(req.user!.id,id,body); }
  @Post('support-grants') grantSupport(@Req() req:AuthenticatedRequest,@Body() body:Record<string,unknown>) { return this.service.grantSupport(req.user!.id,body); }
  @Post('support-grants/:id/revoke') revokeSupport(@Req() req:AuthenticatedRequest,@Param('id') id:string) { return this.service.revokeSupport(req.user!.id,id); }
  @Patch('tenants/:id/status') status(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { status: string }) { return this.service.setTenantStatus(req.user!.id, id, body.status); }
}
