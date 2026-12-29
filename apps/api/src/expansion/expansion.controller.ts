import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { ExpansionService } from './expansion.service.js';

@RequireFeatures('services.specialized')
@Controller('tenants/current/expansion')
export class ExpansionController {
  constructor(private readonly service: ExpansionService) {}

  @Get('dashboard') @RequirePermissions('expansion.read') dashboard(@Query('establishmentId') establishmentId?: string) { return this.service.dashboard(establishmentId); }
  @Get('engagements') @RequirePermissions('expansion.read') listEngagements(@Query('establishmentId') establishmentId?: string, @Query('serviceType') serviceType?: string, @Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listEngagements({ establishmentId, serviceType, status, limit: Number(limit ?? 50) }); }
  @Post('engagements') @RequirePermissions('expansion.engagement.manage') createEngagement(@Req() req: AuthenticatedRequest, @Body() body: any) { return this.service.createEngagement(req.user!.id, body); }
  @Get('engagements/:id') @RequirePermissions('expansion.read') getEngagement(@Param('id') id: string, @Query('establishmentId') establishmentId?: string) { return this.service.getEngagement(id, establishmentId); }
  @Post('engagements/:id/transitions') @RequirePermissions('expansion.engagement.manage') transition(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.transitionEngagement(req.user!.id, id, body.toStatus, body.reason); }
  @Patch('engagements/:engagementId/checklist/:itemId') @RequirePermissions('expansion.engagement.manage') checklist(@Req() req: AuthenticatedRequest, @Param('engagementId') engagementId: string, @Param('itemId') itemId: string, @Body() body: any) { return this.service.updateChecklistItem(req.user!.id, engagementId, itemId, body); }

  @Get('engagements/:engagementId/workpapers') @RequirePermissions('expansion.read') workpapers(@Param('engagementId') id: string) { return this.service.listWorkpapers(id); }
  @Post('engagements/:engagementId/workpapers') @RequirePermissions('expansion.workpaper.manage') createWorkpaper(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.createWorkpaper(req.user!.id, id, body); }
  @Post('workpapers/:id/submit') @RequirePermissions('expansion.workpaper.manage') submitWorkpaper(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.submitWorkpaper(req.user!.id, id, body); }
  @Post('workpapers/:id/review') @RequirePermissions('expansion.workpaper.review') reviewWorkpaper(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.reviewWorkpaper(req.user!.id, id, body.decision, body.notes); }

  @Get('engagements/:engagementId/findings') @RequirePermissions('expansion.read') findings(@Param('engagementId') id: string) { return this.service.listFindings(id); }
  @Post('engagements/:engagementId/findings') @RequirePermissions('expansion.workpaper.manage') createFinding(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.createFinding(req.user!.id, id, body); }
  @Patch('findings/:id') @RequirePermissions('expansion.workpaper.manage') updateFinding(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.updateFinding(req.user!.id, id, body); }

  @Get('engagements/:engagementId/recommendations') @RequirePermissions('expansion.read') recommendations(@Param('engagementId') id: string) { return this.service.listRecommendations(id); }
  @Post('engagements/:engagementId/recommendations') @RequirePermissions('expansion.workpaper.manage') createRecommendation(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.createRecommendation(req.user!.id, id, body); }
  @Patch('recommendations/:id') @RequirePermissions('expansion.workpaper.manage') updateRecommendation(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.updateRecommendation(req.user!.id, id, body); }

  @Post('engagements/:engagementId/deliverables') @RequirePermissions('expansion.workpaper.manage') createDeliverable(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.createDeliverable(req.user!.id, id, body); }
  @Post('deliverables/:id/submit') @RequirePermissions('expansion.workpaper.manage') submitDeliverable(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.submitDeliverable(req.user!.id, id, body.documentId); }
  @Post('deliverables/:id/decision') @RequirePermissions('expansion.deliverable.approve') decideDeliverable(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.approveDeliverable(req.user!.id, id, body.decision, body.notes); }
  @Post('deliverables/:id/deliver') @RequirePermissions('expansion.deliverable.approve') deliver(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.markDeliverableDelivered(req.user!.id, id); }

  @Get('engagements/:engagementId/time-entries') @RequirePermissions('expansion.read') timeEntries(@Param('engagementId') id: string) { return this.service.listTimeEntries(id); }
  @Post('engagements/:engagementId/time-entries') @RequirePermissions('expansion.workpaper.manage') timeEntry(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.recordTimeEntry(req.user!.id, id, body); }
  @Post('time-entries/:id/decision') @RequirePermissions('expansion.workpaper.review') timeEntryDecision(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.approveTimeEntry(req.user!.id, id, body.decision); }

  @Get('engagements/:engagementId/audit-procedures') @RequirePermissions('expansion.read') auditProcedures(@Param('engagementId') id: string) { return this.service.listAuditProcedures(id); }
  @Post('engagements/:engagementId/audit-procedures') @RequirePermissions('expansion.workpaper.manage') createAuditProcedure(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.createAuditProcedure(req.user!.id, id, body); }
  @Post('audit-procedures/:id/submit') @RequirePermissions('expansion.workpaper.manage') submitAuditProcedure(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.submitAuditProcedure(req.user!.id, id, body); }
  @Post('audit-procedures/:id/decision') @RequirePermissions('expansion.workpaper.review') reviewAuditProcedure(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.reviewAuditProcedure(req.user!.id, id, body.decision); }

  @Get('engagements/:engagementId/expert-case') @RequirePermissions('expansion.read') expertCase(@Param('engagementId') id: string) { return this.service.getExpertCase(id); }
  @Post('engagements/:engagementId/expert-case/transitions') @RequirePermissions('expansion.workpaper.manage') transitionExpertCase(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.transitionExpertCase(req.user!.id, id, body.toStatus, body.reportDocumentId); }
  @Post('engagements/:engagementId/expert-case') @RequirePermissions('expansion.workpaper.manage') createExpertCase(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.createExpertCase(req.user!.id, id, body); }
  @Post('engagements/:engagementId/expert-questions') @RequirePermissions('expansion.workpaper.manage') addExpertQuestion(@Req() req: AuthenticatedRequest, @Param('engagementId') id: string, @Body() body: any) { return this.service.addExpertQuestion(req.user!.id, id, body); }
  @Post('expert-questions/:id/answer') @RequirePermissions('expansion.workpaper.manage') answerExpertQuestion(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: any) { return this.service.answerExpertQuestion(req.user!.id, id, body); }
}
