import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { IrpfService } from './irpf.service.js';

@RequireFeatures('services.irpf')
@Controller('tenants/current/expansion/irpf')
export class IrpfController {
  constructor(private readonly service: IrpfService) {}

  @Get('rule-versions') @RequirePermissions('expansion.read') rules(@Query('taxYear') year?: string) { return this.service.listRuleVersions(year ? Number(year) : undefined); }
  @Post('rule-versions') @RequirePermissions('expansion.rules.manage') createRule(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createRuleVersion(req.user!.id, body); }
  @Post('rule-versions/:id/approve') @RequirePermissions('expansion.rules.manage') approveRule(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.approveRuleVersion(req.user!.id, id); }
  @Post('rule-versions/:id/activate') @RequirePermissions('expansion.rules.manage') activateRule(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.activateRuleVersion(req.user!.id, id); }

  @Get('cases') @RequirePermissions('expansion.read') cases(@Query('establishmentId') establishmentId?: string, @Query('taxYear') taxYear?: string, @Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listCases({ establishmentId, taxYear: taxYear ? Number(taxYear) : undefined, status, limit: Number(limit ?? 50) }); }
  @Post('cases') @RequirePermissions('expansion.irpf.manage') createCase(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createCase(req.user!.id, body); }
  @Get('cases/:id') @RequirePermissions('expansion.read') getCase(@Param('id') id: string, @Query('establishmentId') establishmentId?: string) { return this.service.getCase(id, establishmentId); }
  @Post('cases/:id/items') @RequirePermissions('expansion.irpf.manage') addItem(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.addItem(req.user!.id, id, body); }
  @Post('cases/:id/documents') @RequirePermissions('expansion.irpf.manage') linkDocument(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.linkDocument(req.user!.id, id, body); }
  @Post('cases/:id/calculate') @RequirePermissions('expansion.irpf.manage') calculate(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.calculateCase(req.user!.id, id, body); }
  @Post('cases/:caseId/calculations/:calculationId/approve') @RequirePermissions('expansion.irpf.review') approveCalculation(@Req() req: AuthenticatedRequest, @Param('caseId') caseId: string, @Param('calculationId') calculationId: string, @Body() body: any) { return this.service.approveCalculation(req.user!.id, caseId, calculationId, body.notes); }
  @Post('cases/:id/filing') @RequirePermissions('expansion.irpf.review') recordFiling(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.recordFiling(req.user!.id, id, body); }
}
