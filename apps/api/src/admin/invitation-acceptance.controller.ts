import { Body, Controller, Post, Req } from '@nestjs/common';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { InvitationAcceptanceService } from './invitation-acceptance.service.js';
@Controller('identity/invitations')
@SkipTenant('identity')
export class InvitationAcceptanceController {
  constructor(private readonly service:InvitationAcceptanceService){}
  @Post('accept') accept(@Body() body:{tenantId:string;token:string},@Req() req:AuthenticatedRequest){return this.service.accept(body.tenantId,body.token,req.user!.id);}
}
