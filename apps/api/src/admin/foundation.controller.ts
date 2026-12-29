import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { FoundationService } from './foundation.service.js';

@Controller('tenants/current')
export class FoundationController {
  constructor(private readonly service: FoundationService) {}

  @Get('settings') @RequirePermissions('tenant.settings.read') settings() { return this.service.getSettings(); }
  @Patch('settings') @RequirePermissions('tenant.settings.write') updateSettings(@Body() body:Record<string,unknown>) { return this.service.updateSettings(body); }

  @RequireFeatures('crm.access') @Get('crm/leads') @RequirePermissions('crm.read') leads() { return this.service.listLeads(); }
  @RequireFeatures('crm.access') @Post('crm/leads') @RequirePermissions('crm.write') createLead(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createLead(body,req.user!.id); }
  @RequireFeatures('crm.access') @Patch('crm/leads/:id') @RequirePermissions('crm.write') updateLead(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateLead(id,body); }
  @RequireFeatures('crm.access') @Get('crm/leads/:id/contacts') @RequirePermissions('crm.read') contacts(@Param('id') id:string) { return this.service.listContacts(id); }
  @RequireFeatures('crm.access') @Patch('crm/contacts/:id') @RequirePermissions('crm.write') updateContact(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateContact(id,body); }
  @RequireFeatures('crm.access') @Post('crm/leads/:id/contacts') @RequirePermissions('crm.write') createContact(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.createContact(id,body); }
  @RequireFeatures('crm.access') @Get('crm/diagnostics') @RequirePermissions('crm.read') diagnostics() { return this.service.listDiagnostics(); }
  @RequireFeatures('crm.access') @Post('crm/diagnostics') @RequirePermissions('crm.write') createDiagnostic(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createDiagnostic(body,req.user!.id); }
  @RequireFeatures('crm.access') @Get('crm/proposals') @RequirePermissions('crm.read') proposals() { return this.service.listProposals(); }
  @RequireFeatures('crm.access') @Post('crm/proposals') @RequirePermissions('crm.write') createProposal(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createProposal(body,req.user!.id); }
  @RequireFeatures('crm.access') @Patch('crm/proposals/:id') @RequirePermissions('crm.write') updateProposal(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateProposal(id,body); }
  @RequireFeatures('crm.access') @Get('crm/opportunities') @RequirePermissions('crm.read') opportunities() { return this.service.listOpportunities(); }
  @RequireFeatures('crm.access') @Post('crm/opportunities') @RequirePermissions('crm.write') createOpportunity(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createOpportunity(body,req.user!.id); }
  @RequireFeatures('crm.access') @Post('crm/opportunities/:id/convert') @RequirePermissions('crm.write') convertOpportunity(@Param('id') id:string,@Req() req:AuthenticatedRequest) { return this.service.convertWonOpportunity(id,req.user!.id); }
  @RequireFeatures('crm.access') @Patch('crm/opportunities/:id') @RequirePermissions('crm.write') updateOpportunity(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateOpportunity(id,body); }
  @RequireFeatures('crm.access') @Get('crm/activities') @RequirePermissions('crm.read') activities() { return this.service.listActivities(); }
  @RequireFeatures('crm.access') @Post('crm/activities/:id/complete') @RequirePermissions('crm.write') completeActivity(@Param('id') id:string) { return this.service.completeActivity(id); }
  @RequireFeatures('crm.access') @Post('crm/activities') @RequirePermissions('crm.write') createActivity(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createActivity(body,req.user!.id); }

  @RequireFeatures('contracts.core') @Get('services') @RequirePermissions('contracts.read') services() { return this.service.listServices(); }
  @RequireFeatures('contracts.core') @Get('contracts') @RequirePermissions('contracts.read') contracts() { return this.service.listContracts(); }
  @RequireFeatures('contracts.core') @Post('contracts') @RequirePermissions('contracts.write') createContract(@Body() body:Record<string,unknown>) { return this.service.createContract(body); }
  @RequireFeatures('contracts.core') @Patch('contracts/:id') @RequirePermissions('contracts.write') updateContract(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateContract(id,body); }
  @RequireFeatures('contracts.core') @Get('contracts/:id/services') @RequirePermissions('contracts.read') contractServices(@Param('id') id:string) { return this.service.listContractServices(id); }
  @RequireFeatures('contracts.core') @Get('contracts/:id/establishments') @RequirePermissions('contracts.read') contractEstablishments(@Param('id') id:string) { return this.service.listContractEstablishments(id); }
  @RequireFeatures('contracts.core') @Post('contracts/:id/services') @RequirePermissions('contracts.write') addContractService(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.addContractService(id,body); }
  @RequireFeatures('contracts.core') @Post('contracts/:id/establishments') @RequirePermissions('contracts.write') linkEstablishment(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.linkContractEstablishment(id,body); }

  @RequireFeatures('onboarding.core') @Get('onboarding/projects') @RequirePermissions('onboarding.read') projects() { return this.service.listOnboardingProjects(); }
  @RequireFeatures('onboarding.core') @Post('onboarding/projects') @RequirePermissions('onboarding.write') createProject(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createOnboardingProject(body,req.user!.id); }
  @RequireFeatures('onboarding.core') @Patch('onboarding/migration-batches/:id') @RequirePermissions('onboarding.write') updateMigrationBatch(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateMigrationBatch(id,body); }
  @RequireFeatures('onboarding.core') @Patch('onboarding/projects/:id') @RequirePermissions('onboarding.write') updateProject(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateProjectStatus(id,body); }
  @RequireFeatures('onboarding.core') @Post('onboarding/projects/:id/migration-batches') @RequirePermissions('onboarding.write') migrationBatch(@Param('id') id:string,@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.createMigrationBatch(id,body,req.user!.id); }
  @RequireFeatures('onboarding.core') @Get('onboarding/projects/:id/migration-batches') @RequirePermissions('onboarding.read') migrationBatches(@Param('id') id:string) { return this.service.listMigrationBatches(id); }
  @RequireFeatures('onboarding.core') @Get('onboarding/go-live-approvals') @RequirePermissions('onboarding.read') goLiveApprovals() { return this.service.listGoLiveApprovals(); }
  @RequireFeatures('onboarding.core') @Get('onboarding/projects/:id/checklist') @RequirePermissions('onboarding.read') checklist(@Param('id') id:string) { return this.service.listChecklist(id); }
  @RequireFeatures('onboarding.core') @Patch('onboarding/checklist/:id') @RequirePermissions('onboarding.write') updateChecklist(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.service.updateChecklistItem(id,body); }
  @RequireFeatures('onboarding.core') @Post('onboarding/projects/:id/go-live') @RequirePermissions('onboarding.write') requestGoLive(@Param('id') id:string,@Req() req:AuthenticatedRequest) { return this.service.requestGoLive(id,req.user!.id); }
  @RequireFeatures('onboarding.core') @Post('onboarding/go-live-approvals/:id/decision') @RequirePermissions('onboarding.approve') decideGoLive(@Param('id') id:string,@Req() req:AuthenticatedRequest,@Body() body:Record<string,unknown>) { return this.service.decideGoLive(id,req.user!.id,body); }

  @Get('support-grants') @RequirePermissions('identity.read') supportGrants() { return this.service.listSupportGrants(); }
  @Get('memberships') @RequirePermissions('identity.read') members() { return this.service.listMembers(); }
  @Get('memberships/invitations') @RequirePermissions('identity.read') invitations() { return this.service.listInvitations(); }
  @Patch('memberships/:userId/status') @RequirePermissions('identity.manage') updateMembershipStatus(@Param('userId') id:string,@Body() body:Record<string,unknown>) { return this.service.updateMembershipStatus(id,body); }
  @Post('memberships/roles') @RequirePermissions('identity.manage') assignRole(@Body() body:Record<string,unknown>) { return this.service.assignRole(body); }
  @Post('memberships/:userId/roles/revoke') @RequirePermissions('identity.manage') revokeRole(@Param('userId') id:string,@Body() body:Record<string,unknown>) { return this.service.revokeRole(id,body); }
  @Post('memberships/invitations/:id/revoke') @RequirePermissions('identity.manage') revokeInvitation(@Param('id') id:string) { return this.service.revokeInvitation(id); }
  @Post('memberships/invitations') @RequirePermissions('identity.manage') invite(@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest) { return this.service.inviteMember(body,req.user!.id); }
}
