import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { ManagementService } from './management.service.js';

@RequireFeatures('partner.success')
@Controller('tenants/current/support')
export class SupportController {
 constructor(private readonly s:ManagementService){}
 @Get('tickets') @RequirePermissions('support.read') list(@Query('status') status?:string,@Query('priority') priority?:string,@Query('limit') limit?:string){return this.s.listTickets({status,priority,limit:Number(limit??50)});}
 @Post('tickets') @RequirePermissions('support.write') create(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createTicket(r.user!.id,b);}
 @Get('tickets/:id') @RequirePermissions('support.read') get(@Param('id') id:string){return this.s.getTicket(id);}
 @Post('tickets/:id/messages') @RequirePermissions('support.write') message(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.addTicketMessage(r.user!.id,id,b);}
 @Patch('tickets/:id') @RequirePermissions('support.assign') update(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.updateTicket(r.user!.id,id,b);}
 @Get('dashboard') @RequirePermissions('support.read') dashboard(){return this.s.supportDashboard();}
 @Get('health') @RequirePermissions('support.read') health(){return this.s.latestCustomerHealth();}
 @Post('health/recalculate') @RequirePermissions('support.assign') recalculate(){return this.s.calculateCustomerHealth();}
 @Post('tickets/:id/surveys') @RequirePermissions('support.close') survey(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.createSurvey(r.user!.id,id);}
 @Post('surveys/:id/answer') @RequirePermissions('support.write') answer(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.answerSurvey(r.user!.id,id,b);}
}

@RequireFeatures('quality.controls')
@Controller('tenants/current/quality')
export class QualityController {
 constructor(private readonly s:ManagementService){}
 @Get('dashboard') @RequirePermissions('quality.read') dashboard(){return this.s.qualityDashboard();}
 @Get('reviews') @RequirePermissions('quality.read') reviews(@Query('limit') limit?:string){return this.s.listReviews(Number(limit??50));}
 @Post('reviews') @RequirePermissions('quality.review') createReview(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createReview(r.user!.id,b);}
 @Post('reviews/:id/decision') @RequirePermissions('quality.review') decide(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.decideReview(r.user!.id,id,b);}
 @Get('nonconformities') @RequirePermissions('quality.read') nonconformities(){return this.s.listNonconformities();}
 @Post('nonconformities') @RequirePermissions('quality.nc.write') createNc(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createNonconformity(r.user!.id,b);}
 @Patch('nonconformities/:id') @RequirePermissions('quality.nc.write') updateNc(@Param('id') id:string,@Body() b:any){return this.s.updateNonconformity(id,b);}
 @Get('actions') @RequirePermissions('quality.read') actions(){return this.s.listCorrectiveActions();}
 @Post('actions') @RequirePermissions('quality.actions.write') action(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createCorrectiveAction(r.user!.id,b);}
 @Post('actions/:id/decision') @RequirePermissions('quality.actions.write') actionDecision(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.decideCorrectiveAction(r.user!.id,id,b);}
 @Get('risks') @RequirePermissions('quality.read') risks(){return this.s.listRisks();}
 @Post('risks') @RequirePermissions('quality.risk.write') risk(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createRisk(r.user!.id,b);}
 @Patch('risks/:id') @RequirePermissions('quality.risk.write') updateRisk(@Param('id') id:string,@Body() b:any){return this.s.updateRisk(id,b);}
}

@SkipTenant('platform')
@Controller('platform/company-finance')
export class CompanyFinanceController {
 constructor(private readonly s:ManagementService){}
 @Get('dashboard') dashboard(@Req() r:AuthenticatedRequest){return this.s.financeDashboard(r.user!.id);}
 @Get('entries') entries(@Req() r:AuthenticatedRequest,@Query('type') type?:string,@Query('status') status?:string,@Query('limit') limit?:string){return this.s.listFinanceEntries(r.user!.id,{type,status,limit:Number(limit??100)});}
 @Post('entries') create(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createFinanceEntry(r.user!.id,b);}
 @Post('entries/:id/approve') approve(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.approveFinanceEntry(r.user!.id,id);}
 @Post('entries/:id/settle') settle(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.settleFinanceEntry(r.user!.id,id,b);}
 @Post('entries/:id/cancel') cancel(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.cancelFinanceEntry(r.user!.id,id,b.reason);}
 @Get('cashflow') cashflow(@Req() r:AuthenticatedRequest,@Query('from') from:string,@Query('to') to:string){return this.s.financeCashflow(r.user!.id,from,to);}
 @Get('dre') dre(@Req() r:AuthenticatedRequest,@Query('competence') competence:string){return this.s.financeDre(r.user!.id,competence);}
 @Get('budget-variance') budgetVariance(@Req() r:AuthenticatedRequest,@Query('competence') competence:string){return this.s.financeBudgetVariance(r.user!.id,competence);}
 @Get('bank-transactions') bankTransactions(@Req() r:AuthenticatedRequest,@Query('unreconciled') unreconciled?:string){return this.s.listBankTransactions(r.user!.id,unreconciled==='true');}
 @Post('bank-transactions/import') importBankTransactions(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.importBankTransactions(r.user!.id,b);}
 @Post('bank-transactions/:id/reconcile') reconcileBank(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.reconcileBankTransaction(r.user!.id,id,b.entryId);}
 @Get('cost-centers') costCenters(@Req() r:AuthenticatedRequest){return this.s.listCostCenters(r.user!.id);}
 @Post('cost-centers') createCostCenter(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createCostCenter(r.user!.id,b);}
 @Get('accounts') accounts(@Req() r:AuthenticatedRequest){return this.s.listFinanceAccounts(r.user!.id);}
 @Get('budgets') budgets(@Req() r:AuthenticatedRequest,@Query('competence') competence?:string){return this.s.listFinanceBudgets(r.user!.id,competence);}
 @Post('budgets') createBudget(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createBudget(r.user!.id,b);}
 @Post('budgets/:id/approve') approveBudget(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.approveBudget(r.user!.id,id);}
 @Post('periods/:competence/close') closePeriod(@Req() r:AuthenticatedRequest,@Param('competence') competence:string){return this.s.closeFinancePeriod(r.user!.id,competence);}
 @Post('periods/:competence/reopen') reopenPeriod(@Req() r:AuthenticatedRequest,@Param('competence') competence:string,@Body() b:any){return this.s.reopenFinancePeriod(r.user!.id,competence,b.reason);}
}

@SkipTenant('platform')
@Controller('platform/hr')
export class InternalHrController {
 constructor(private readonly s:ManagementService){}
 @Get('dashboard') dashboard(@Req() r:AuthenticatedRequest){return this.s.hrDashboard(r.user!.id);}
 @Get('employees') employees(@Req() r:AuthenticatedRequest){return this.s.listEmployees(r.user!.id);}
 @Post('employees') createEmployee(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createEmployee(r.user!.id,b);}
 @Post('employees/:id/activate') activateEmployee(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.activateEmployee(r.user!.id,id);}
 @Post('employees/:id/status') employeeStatus(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.setEmployeeLeave(r.user!.id,id,b);}
 @Post('employees/:id/terminate') terminate(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.terminateEmployee(r.user!.id,id,b);}
 @Get('positions') positions(@Req() r:AuthenticatedRequest){return this.s.listPositions(r.user!.id);}
 @Post('positions') position(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createPosition(r.user!.id,b);}
 @Post('requisitions') requisition(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createRequisition(r.user!.id,b);}
 @Get('requisitions') requisitions(@Req() r:AuthenticatedRequest){return this.s.listRequisitions(r.user!.id);}
 @Post('requisitions/:id/decision') requisitionDecision(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.decideRequisition(r.user!.id,id,b.decision);}
 @Post('training') training(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.addTraining(r.user!.id,b);}
 @Get('training') trainingList(@Req() r:AuthenticatedRequest){return this.s.listTraining(r.user!.id);}
 @Post('training/:id/complete') trainingComplete(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.completeTraining(r.user!.id,id);}
 @Post('performance-reviews') performance(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createPerformanceReview(r.user!.id,b);}
 @Get('performance-reviews') performanceList(@Req() r:AuthenticatedRequest){return this.s.listPerformanceReviews(r.user!.id);}
 @Post('performance-reviews/:id/acknowledge') performanceAck(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.acknowledgePerformanceReview(r.user!.id,id);}
}

@SkipTenant('platform')
@Controller('platform/itsm')
export class InternalItsmController {
 constructor(private readonly s:ManagementService){}
 @Get('dashboard') dashboard(@Req() r:AuthenticatedRequest){return this.s.itsmDashboard(r.user!.id);}
 @Get('tickets') tickets(@Req() r:AuthenticatedRequest){return this.s.listItsmTickets(r.user!.id);}
 @Post('tickets') ticket(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createItsmTicket(r.user!.id,b);}
 @Patch('tickets/:id') updateTicket(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.updateItsmTicket(r.user!.id,id,b);}
 @Post('tickets/:id/comments') comment(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.addItsmComment(r.user!.id,id,b.body);}
 @Get('tickets/:id/comments') comments(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.listItsmComments(r.user!.id,id);}
 @Get('assets') assets(@Req() r:AuthenticatedRequest){return this.s.listAssets(r.user!.id);}
 @Post('assets') asset(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createAsset(r.user!.id,b);}
 @Post('assets/:id/assign') assignAsset(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.assignAsset(r.user!.id,id,b);}
 @Post('assets/:id/return') returnAsset(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.returnAsset(r.user!.id,id,b.notes);}
 @Post('assets/:id/status') assetStatus(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.updateAssetStatus(r.user!.id,id,b);}
 @Get('licenses') licenses(@Req() r:AuthenticatedRequest){return this.s.listLicenses(r.user!.id);}
 @Post('licenses') license(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createLicense(r.user!.id,b);}
 @Post('licenses/:id/assign') assignLicense(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.assignLicense(r.user!.id,id,b.employeeId);}
 @Post('license-assignments/:id/revoke') revokeLicense(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.revokeLicense(r.user!.id,id);}
 @Post('changes') change(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createChange(r.user!.id,b);}
 @Get('changes') changes(@Req() r:AuthenticatedRequest){return this.s.listChanges(r.user!.id);}
 @Post('changes/:id/schedule') schedule(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.scheduleChange(r.user!.id,id,b.plannedAt);}
 @Post('changes/:id/implemented') implemented(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.markChangeImplemented(r.user!.id,id);}
 @Post('changes/:id/decision') decision(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.decideChange(r.user!.id,id,b);}
 @Post('backups') backup(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.recordBackup(r.user!.id,b);}
 @Get('backups') backups(@Req() r:AuthenticatedRequest){return this.s.listBackups(r.user!.id);}
 @Post('automations/run') automations(@Req() r:AuthenticatedRequest){return this.s.runAutomations(r.user!.id);}
}
