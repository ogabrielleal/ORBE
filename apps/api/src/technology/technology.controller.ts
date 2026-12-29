import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { SkipTenant, MemberAccess } from '../common/decorators/skip-tenant.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { TechnologyService } from './technology.service.js';

@SkipTenant('platform')
@Controller('platform/technology')
export class TechnologyController {
 constructor(private readonly s:TechnologyService){}
 private actor(r:AuthenticatedRequest){return r.user!.id;}
 @Get('dashboard') dashboard(@Req() r:AuthenticatedRequest){return this.s.dashboard(this.actor(r));}

 // ITSM extensions only; ticket/asset/license/change/backup CRUD remains in module D.
 @Get('itsm/sla-policies') slaPolicies(@Req() r:AuthenticatedRequest){return this.s.listSlaPolicies(this.actor(r));}
 @Post('itsm/sla-policies') createSla(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createSlaPolicy(this.actor(r),b);}
 @Get('itsm/maintenance-windows') maintenance(@Req() r:AuthenticatedRequest){return this.s.listMaintenanceWindows(this.actor(r));}
 @Post('itsm/maintenance-windows') createMaintenance(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createMaintenanceWindow(this.actor(r),b);}
 @Get('itsm/tickets/:id/history') ticketHistory(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.itsmTicketHistory(this.actor(r),id);}

 // Integration hub.
 @Get('integrations/providers') providers(@Req() r:AuthenticatedRequest){return this.s.providers(this.actor(r));}
 @Get('integrations/connections') connections(@Req() r:AuthenticatedRequest){return this.s.connections(this.actor(r));}
 @Post('integrations/connections') createConnection(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createConnection(this.actor(r),b);}
 @Post('integrations/connections/:id/status') connectionStatus(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.setConnectionStatus(this.actor(r),id,b);}
 @Post('integrations/connections/:id/mappings') mapping(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.createMappingRule(this.actor(r),id,b);}
 @Post('integrations/mappings/:id/publish') publishMapping(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.publishMappingRule(this.actor(r),id);}
 @Post('integrations/connections/:id/runs') run(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.queueIntegrationRun(this.actor(r),id,b);}
 @Get('integrations/runs') runs(@Req() r:AuthenticatedRequest,@Query('limit') n?:string){return this.s.integrationRuns(this.actor(r),Number(n??100));}
 @Post('integrations/runs/:id/result') result(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.integrationRunResult(this.actor(r),id,b);}
 @Post('integrations/runs/:id/retry') retry(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.retryIntegrationRun(this.actor(r),id);}
 @Post('integrations/webhooks/:id/status') webhookStatus(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.setWebhookStatus(this.actor(r),id,b);}
 @Get('integrations/webhooks') webhooks(@Req() r:AuthenticatedRequest){return this.s.webhookEndpoints(this.actor(r));}
 @Post('integrations/webhooks') createWebhook(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createWebhookEndpoint(this.actor(r),b);}

 // BI and reports.
 @Get('bi/dashboard') biDashboard(@Req() r:AuthenticatedRequest){return this.s.biDashboard(this.actor(r));}
 @Get('bi/dashboards') dashboards(@Req() r:AuthenticatedRequest){return this.s.listDashboards(this.actor(r));}
 @Post('bi/dashboards') createDashboard(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createDashboard(this.actor(r),b);}
 @Get('bi/reports') reports(@Req() r:AuthenticatedRequest){return this.s.listReports(this.actor(r));}
 @Post('bi/reports') createReport(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createReport(this.actor(r),b);}
 @Get('bi/report-runs') reportRuns(@Req() r:AuthenticatedRequest){return this.s.reportRuns(this.actor(r));}
 @Get('bi/report-runs/:id') reportRunDetails(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.reportRunDetails(this.actor(r),id);}
 @Post('bi/reports/:id/run') runReport(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.requestReport(this.actor(r),id,b);}

 // Knowledge base.
 @Get('knowledge/articles') articles(@Req() r:AuthenticatedRequest){return this.s.listArticles(this.actor(r));}
 @Post('knowledge/articles') createArticle(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createArticle(this.actor(r),b);}
 @Get('knowledge/articles/:id') getArticle(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.getArticle(this.actor(r),id);}
 @Post('knowledge/articles/:id/versions') newVersion(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.submitArticleVersion(this.actor(r),id,b);}
 @Post('knowledge/versions/:id/decision') decideVersion(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.decideArticleVersion(this.actor(r),id,b);}
 @Post('knowledge/versions/:id/publish') publish(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.publishArticle(this.actor(r),id);}
 @Post('knowledge/versions/:id/assign-reading') assignRead(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.assignRead(this.actor(r),id,b);}
 @Post('knowledge/versions/:id/acknowledge') acknowledge(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.acknowledgeArticle(this.actor(r),id);}

 // Platform inbox, guarded by TechnologyService.platform. Subscription features
 // apply to the tenant inbox in PartnerTechnologyController below.
 @Get('notifications/templates') templates(@Req() r:AuthenticatedRequest){return this.s.listTemplates(this.actor(r));}
 @Post('notifications/templates') createTemplate(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createTemplate(this.actor(r),b);}
 @Post('notifications/enqueue') enqueue(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.enqueueNotification(this.actor(r),b);}
 @Get('notifications/deliveries') deliveries(@Req() r:AuthenticatedRequest){return this.s.notificationDeliveries(this.actor(r));}
 @Get('notifications/inbox') inbox(@Req() r:AuthenticatedRequest){return this.s.notificationInbox(this.actor(r));}
 @Post('notifications/:id/read') read(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.markNotificationRead(this.actor(r),id);}
 @Post('notifications/preferences') preference(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.setPreference(this.actor(r),b);}
}

@Controller('tenants/current')
export class PartnerTechnologyController {
 constructor(private readonly s:TechnologyService){}
 @MemberAccess() @RequireFeatures('notifications.inapp') @Post('notifications/preferences') preference(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.setPartnerPreference(r.user!.id,b);}
 @MemberAccess() @RequireFeatures('notifications.inapp') @Get('notifications/inbox') inbox(@Req() r:AuthenticatedRequest){return this.s.partnerNotificationInbox(r.user!.id);}
 @MemberAccess() @RequireFeatures('notifications.inapp') @Post('notifications/:id/read') read(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.markPartnerNotificationRead(r.user!.id,id);}
 @MemberAccess() @RequireFeatures('knowledge.base') @Get('knowledge/articles') articles(){return this.s.partnerKnowledgeArticles();}
 @MemberAccess() @RequireFeatures('knowledge.base') @Get('knowledge/articles/:id') article(@Param('id') id:string){return this.s.partnerKnowledgeArticle(id);}
}
