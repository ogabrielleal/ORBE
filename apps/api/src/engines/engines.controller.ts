import type { PayrollComparison } from './payroll/reconcile-run.js';
import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { EnginesService } from './engines.service.js';

@Controller('tenants/current/engines')
export class EnginesController {
  constructor(private readonly service:EnginesService){}
  @RequireFeatures('engine.rules') @Get('rules/packs') @RequirePermissions('engine.rules.read') listRules(@Query('departmentCode') departmentCode?:string){return this.service.listRulePacks(departmentCode);}
  @RequireFeatures('engine.rules') @Post('rules/packs') @RequirePermissions('engine.rules.manage') createPack(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.createRulePack(req.user!.id,body);}
  @RequireFeatures('engine.rules') @Get('rules/versions/:id') @RequirePermissions('engine.rules.manage')
  ruleReview(@Param('id') id:string){return this.service.ruleReview(id);}
  @RequireFeatures('engine.rules','department.fiscal') @Post('rules/catalog') @RequirePermissions('engine.rules.manage','fiscal.documents.manage')
  draftCatalog(@Req() req:AuthenticatedRequest,@Body() body:unknown){return this.service.draftCatalog(req.user!.id,body);}
  @RequireFeatures('engine.rules') @Post('rules/packs/:id/versions') @RequirePermissions('engine.rules.manage') createVersion(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createRuleVersion(req.user!.id,id,body);}
  @RequireFeatures('engine.rules') @Post('rules/versions/:id/approve') @RequirePermissions('engine.rules.manage') approveVersion(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveRuleVersion(req.user!.id,id);}
  @RequireFeatures('engine.rules') @Post('rules/versions/:id/activate') @RequirePermissions('engine.rules.manage') activateVersion(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.activateRuleVersion(req.user!.id,id);}
  @RequireFeatures('department.fiscal') @Post('fiscal/calculate') @RequirePermissions('fiscal.engine.calculate') fiscal(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.calculateFiscal(req.user!.id,body);}
  @RequireFeatures('department.fiscal') @Get('fiscal/assessments') @RequirePermissions('fiscal.assessment.read') assessments(@Query('limit') limit?:string){return this.service.listTaxAssessments(Number(limit??50));}
  @RequireFeatures('department.fiscal') @Post('fiscal/assessments/:id/approve') @RequirePermissions('tax.assessment.approve') approveAssessment(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveTaxAssessment(req.user!.id,id);}
  @RequireFeatures('department.fiscal') @Post('fiscal/documents/batches') @RequirePermissions('fiscal.documents.manage') createFiscalBatch(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.createFiscalDocumentBatch(req.user!.id,body);}
  @RequireFeatures('department.fiscal') @Get('fiscal/documents/batches') @RequirePermissions('fiscal.documents.read') fiscalBatches(@Query('establishmentId') establishmentId?:string,@Query('competence') competence?:string){return this.service.listFiscalBatches({establishmentId,competence});}
  @RequireFeatures('department.fiscal') @Get('fiscal/documents') @RequirePermissions('fiscal.documents.read') fiscalDocuments(@Query('establishmentId') establishmentId?:string,@Query('competence') competence?:string,@Query('batchId') batchId?:string){return this.service.listFiscalDocuments({establishmentId,competence,batchId});}
  @RequireFeatures('department.fiscal') @Post('fiscal/documents/:id/review') @RequirePermissions('fiscal.documents.manage') reviewFiscalDocument(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{decision:'validated'|'rejected';message?:string;corrections?:unknown;siegReview?:unknown;remember?:unknown}){return this.service.reviewFiscalDocument(req.user!.id,id,body.decision,body.message,body.corrections,body.siegReview,body.remember);}
  @RequireFeatures('department.fiscal') @Get('fiscal/decisions') @RequirePermissions('fiscal.documents.read')
  productDecisions(@Req() req:AuthenticatedRequest,@Query('establishmentId') establishmentId?:string){return this.service.productDecisions(req.user!.id,establishmentId);}
  @RequireFeatures('department.fiscal') @Post('fiscal/decisions/:id/review') @RequirePermissions('fiscal.documents.manage','tax.assessment.approve')
  reviewProductDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown){return this.service.reviewProductDecision(req.user!.id,id,body);}
  @RequireFeatures('department.fiscal') @Post('fiscal/decisions/:id/end') @RequirePermissions('fiscal.documents.manage')
  endProductDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown){return this.service.endProductDecision(req.user!.id,id,body);}
  @RequireFeatures('department.fiscal') @Post('fiscal/assessments/:id/payment') @RequirePermissions('tax.assessment.approve')
  payAdvance(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown){return this.service.payAdvance(req.user!.id,id,body);}
  @RequireFeatures('department.fiscal') @Post('fiscal/payments/:id/undo') @RequirePermissions('tax.assessment.approve')
  undoAdvance(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{reason?:unknown}){return this.service.undoAdvance(req.user!.id,id,body?.reason);}
  @RequireFeatures('department.fiscal') @Post('fiscal/obligations') @RequirePermissions('fiscal.obligations.manage') createTaxObligation(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.createTaxObligation(req.user!.id,body);}
  @RequireFeatures('department.fiscal') @Get('fiscal/obligations') @RequirePermissions('fiscal.obligations.read') taxObligations(@Query('establishmentId') establishmentId?:string,@Query('competence') competence?:string,@Query('status') status?:string){return this.service.listTaxObligations({establishmentId,competence,status});}
  @RequireFeatures('department.fiscal') @Post('fiscal/obligations/:id/transition') @RequirePermissions('fiscal.obligations.manage') transitionTaxObligation(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.transitionTaxObligation(req.user!.id,id,body);}
  @RequireFeatures('department.fiscal') @Post('fiscal/periods/close') @RequirePermissions('fiscal.period.close') closeFiscalPeriod(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.closeFiscalPeriod(req.user!.id,body);}
  @RequireFeatures('department.accounting') @Get('accounting/chart-of-accounts') @RequirePermissions('accounting.engine.calculate') chart(){return this.service.listChartAccounts();}
  @RequireFeatures('department.accounting') @Post('accounting/chart-of-accounts') @RequirePermissions('accounting.chart.manage') createChart(@Body() body:any){return this.service.createChartAccount(body);}
  @RequireFeatures('department.accounting') @Get('accounting/journals') @RequirePermissions('accounting.journal.read') journals(@Query('establishmentId') id?:string){return this.service.listJournalEntries(id);}
  @RequireFeatures('department.accounting') @Post('accounting/journals/:id/approve') @RequirePermissions('accounting.journal.approve') approveJournal(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveJournal(req.user!.id,id);}
  @RequireFeatures('department.accounting') @Post('accounting/journals/:id/post') @RequirePermissions('accounting.journal.post') postJournal(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.postJournal(req.user!.id,id);}
  @RequireFeatures('department.accounting') @Post('accounting/journals/validate') @RequirePermissions('accounting.journal.manage') journal(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.validateJournal(req.user!.id,body);}
  @RequireFeatures('department.accounting','department.fiscal','department.payroll')
  @Post('accounting/periods/compare') @RequirePermissions('accounting.engine.calculate','fiscal.assessment.read','payroll.run.read')
  comparePeriod(@Body() input:{establishmentId:string;competence:string;reference:unknown}){return this.service.compareClosedPeriod(input);}
  @RequireFeatures('department.accounting') @Post('accounting/trial-balance') @RequirePermissions('accounting.engine.calculate') trialBalance(@Body() body:any){return this.service.buildTrialBalance(body);}
  @RequireFeatures('department.accounting') @Post('accounting/statements/calculate') @RequirePermissions('accounting.engine.calculate') statement(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.calculateStatement(req.user!.id,body);}
  @RequireFeatures('department.accounting')
  @Post('accounting/executions/:id/approve')
  @RequirePermissions('accounting.journal.approve')
  approveAccountingExecution(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.approveAccountingExecution(req.user!.id, id);
  }
  @RequireFeatures('department.accounting') @Post('accounting/fixed-assets') @RequirePermissions('accounting.asset.manage') createAsset(@Body() body:any){return this.service.createFixedAsset(body);}
  @RequireFeatures('department.accounting') @Post('accounting/fixed-assets/:id/depreciation') @RequirePermissions('accounting.engine.calculate') depreciation(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.depreciateFixedAsset(req.user!.id,id,body);}
  @RequireFeatures('department.accounting') @Post('accounting/reconciliations/calculate') @RequirePermissions('accounting.reconciliation.manage') reconciliation(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.reconcile(req.user!.id,body);}
  @RequireFeatures('department.accounting') @Get('accounting/depreciations') @RequirePermissions('accounting.engine.calculate') depreciationRuns(@Query('establishmentId') establishmentId?:string,@Query('competence') competence?:string){return this.service.listDepreciationRuns(establishmentId,competence);}
  @RequireFeatures('department.accounting') @Post('accounting/depreciations/:id/approve') @RequirePermissions('accounting.depreciation.approve') approveDepreciation(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveDepreciationRun(req.user!.id,id);}
  @RequireFeatures('department.accounting') @Post('accounting/source-postings/depreciation/:id') @RequirePermissions('accounting.source.post') postDepreciationSource(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createDepreciationJournalDraft(req.user!.id,id,body);}
  @RequireFeatures('department.accounting') @Post('accounting/journals/:id/reverse') @RequirePermissions('accounting.journal.reverse') reverseJournal(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.reverseJournal(req.user!.id,id,body);}
  @RequireFeatures('department.accounting') @Get('accounting/source-postings') @RequirePermissions('accounting.journal.read') sourcePostings(@Query('sourceType') sourceType?:'FISCAL_ASSESSMENT'|'PAYROLL_RUN'|'DEPRECIATION_RUN'){return this.service.listAccountingSourcePostings(sourceType);}
  @RequireFeatures('department.accounting') @Post('accounting/source-postings/fiscal/:id') @RequirePermissions('accounting.source.post') postFiscalSource(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createFiscalJournalDraft(req.user!.id,id,body);}
  @RequireFeatures('department.accounting') @Post('accounting/source-postings/advance/:id') @RequirePermissions('accounting.source.post') postAdvanceSource(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{icmsCreditAccount?:unknown;anticipationAccount?:unknown}){return this.service.createAdvanceJournalDraft(req.user!.id,id,body);}
  @RequireFeatures('department.accounting') @Post('accounting/source-postings/payroll/:id') @RequirePermissions('accounting.source.post') postPayrollSource(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createPayrollJournalDraft(req.user!.id,id,body);}
  @RequireFeatures('department.accounting') @Post('accounting/periods/close') @RequirePermissions('accounting.period.close') closeAccountingPeriod(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.closeAccountingPeriod(req.user!.id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/employers') @RequirePermissions('payroll.employer.manage') createEmployer(@Body() body:any){return this.service.createPayrollEmployer(body);}
  @RequireFeatures('department.payroll') @Get('payroll/collective-agreements') @RequirePermissions('payroll.collective_agreement.read') collectiveAgreements(@Query('employerId') employerId?:string){return this.service.listCollectiveAgreements(employerId);}
  @RequireFeatures('department.payroll') @Post('payroll/collective-agreements') @RequirePermissions('payroll.collective_agreement.manage') createCollectiveAgreement(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.createCollectiveAgreement(req.user!.id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/collective-agreements/:id/approve') @RequirePermissions('payroll.collective_agreement.approve') approveCollectiveAgreement(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveCollectiveAgreement(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Post('payroll/collective-agreements/:id/activate') @RequirePermissions('payroll.collective_agreement.activate') activateCollectiveAgreement(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.activateCollectiveAgreement(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Get('payroll/salary-adjustments') @RequirePermissions('payroll.salary_adjustment.read') salaryAdjustments(@Query('employerId') employerId?:string,@Query('employeeId') employeeId?:string,@Query('status') status?:string){return this.service.listSalaryAdjustments({employerId,employeeId,status});}
  @RequireFeatures('department.payroll') @Post('payroll/salary-adjustments') @RequirePermissions('payroll.salary_adjustment.manage') createSalaryAdjustment(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.createSalaryAdjustment(req.user!.id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/salary-adjustments/:id/approve') @RequirePermissions('payroll.salary_adjustment.approve') approveSalaryAdjustment(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveSalaryAdjustment(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Post('payroll/salary-adjustments/:id/apply') @RequirePermissions('payroll.salary_adjustment.apply') applySalaryAdjustment(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.applySalaryAdjustment(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Post('payroll/employees/:id/events') @RequirePermissions('payroll.event.manage') createEmploymentEvent(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createEmploymentEvent(req.user!.id,id,body);}
  @RequireFeatures('department.payroll') @Get('payroll/employees/:id/events') @RequirePermissions('payroll.run.read') employmentEvents(@Param('id') id:string){return this.service.listEmploymentEvents(id);}
  @RequireFeatures('department.payroll') @Post('payroll/employment-events/:id/validate') @RequirePermissions('payroll.event.manage') validateEmploymentEvent(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.validateEmploymentEvent(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Post('payroll/employment-events/:id/approve') @RequirePermissions('payroll.run.approve') approveEmploymentEvent(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approveEmploymentEvent(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Get('payroll/employers/:id/employees') @RequirePermissions('payroll.run.read') employees(@Param('id') id:string){return this.service.listPayrollEmployees(id);}
  @RequireFeatures('department.payroll') @Patch('payroll/employees/:id/category') @RequirePermissions('payroll.employee.manage') updateEmployeeCategory(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{categoryCode:string}){return this.service.updatePayrollEmployeeCategory(req.user!.id,id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/employers/:id/employees') @RequirePermissions('payroll.employee.manage') createEmployee(@Param('id') id:string,@Body() body:any){return this.service.createPayrollEmployee(id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/runs/:id/reconcile') @RequirePermissions('payroll.run.read')
  reconcileRun(@Param('id') id:string,@Body() input:PayrollComparison){
    return this.service.reconcilePayrollRun(id,input);
  }
  @RequireFeatures('department.payroll') @Get('payroll/runs') @RequirePermissions('payroll.run.read') payrollRuns(@Query('employerId') id?:string){return this.service.listPayrollRuns(id);}
  @RequireFeatures('department.payroll') @Get('payroll/runs/:id') @RequirePermissions('payroll.run.detail') payrollRunDetails(@Param('id') id:string){return this.service.getPayrollRunDetails(id);}
  @RequireFeatures('department.payroll') @Post('payroll/employees/:id/time-entries') @RequirePermissions('payroll.time.manage') createTimeEntry(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createTimeEntry(req.user!.id,id,body);}
  @RequireFeatures('department.payroll') @Get('payroll/time-entries') @RequirePermissions('payroll.time.manage') timeEntries(@Query('employeeId') employeeId?:string,@Query('employerId') employerId?:string,@Query('competence') competence?:string,@Query('status') status?:string){return this.service.listTimeEntries({employeeId,employerId,competence,status});}
  @RequireFeatures('department.payroll') @Post('payroll/time-entries/:id/review') @RequirePermissions('payroll.time.manage') reviewTimeEntry(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{decision:'approved'|'rejected'}){return this.service.approveTimeEntry(req.user!.id,id,body.decision);}
  @RequireFeatures('department.payroll') @Post('payroll/employees/:id/leave-periods') @RequirePermissions('payroll.leave.manage') createLeavePeriod(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:any){return this.service.createLeavePeriod(req.user!.id,id,body);}
  @RequireFeatures('department.payroll') @Get('payroll/leave-periods') @RequirePermissions('payroll.leave.manage') leavePeriods(@Query('employeeId') employeeId?:string,@Query('employerId') employerId?:string,@Query('status') status?:string){return this.service.listLeavePeriods({employeeId,employerId,status});}
  @RequireFeatures('department.payroll') @Post('payroll/leave-periods/:id/review') @RequirePermissions('payroll.leave.manage') reviewLeavePeriod(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{decision:'approved'|'rejected'}){return this.service.reviewLeavePeriod(req.user!.id,id,body.decision);}
  @RequireFeatures('department.payroll') @Post('payroll/periods/close') @RequirePermissions('payroll.period.close') closePayrollPeriod(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.closePayrollPeriod(req.user!.id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/runs/:id/reject') @RequirePermissions('payroll.run.approve')
  rejectPayroll(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{reason:string}){
    return this.service.rejectPendingCalculation(req.user!.id,id,'PAYROLL',body?.reason);
  }
  @RequireFeatures('department.fiscal') @Post('fiscal/assessments/:id/reject') @RequirePermissions('tax.assessment.approve')
  rejectFiscal(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{reason:string}){
    return this.service.rejectPendingCalculation(req.user!.id,id,'FISCAL',body?.reason);
  }
  @RequireFeatures('department.payroll') @Post('payroll/runs/:id/approve') @RequirePermissions('payroll.run.approve') approvePayroll(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.approvePayrollRun(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Post('payroll/runs/:id/close-termination')
  @RequirePermissions('payroll.run.close','payroll.employee.manage')
  closeTermination(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{confirmTermination?:boolean}){
    if(body?.confirmTermination!==true)throw new BadRequestException('Confirme o desligamento dos vínculos desta rescisão.');
    return this.service.closePayrollRun(req.user!.id,id,true);
  }
  @RequireFeatures('department.payroll') @Post('payroll/runs/:id/close') @RequirePermissions('payroll.run.close') closePayroll(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.closePayrollRun(req.user!.id,id);}
  @RequireFeatures('department.payroll') @Post('payroll/calculate') @RequirePermissions('payroll.engine.calculate') payroll(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.calculatePayroll(req.user!.id,body);}
  @RequireFeatures('department.payroll') @Post('payroll/special-runs/calculate') @RequirePermissions('payroll.engine.calculate') specialPayroll(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.calculateSpecialPayroll(req.user!.id,body);}
  @RequireFeatures('department.corporate') @Get('corporate/cases') @RequirePermissions('corporate.case.read') corporateCases(@Query('limit') limit?:string){return this.service.listCorporateCases(Number(limit??50));}
  @RequireFeatures('department.corporate') @Post('corporate/cases/validate') @RequirePermissions('corporate.case.manage') corporate(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.validateCorporateCase(req.user!.id,body);}
  @RequireFeatures('department.corporate') @Get('corporate/cases/:caseId/documents') @RequirePermissions('corporate.case.read') corporateDocuments(@Param('caseId') caseId:string){return this.service.listCorporateDocuments(caseId);}
  @RequireFeatures('department.corporate')
  @Post('corporate/cases/:caseId/documents')
  @RequirePermissions('corporate.case.manage', 'documents.read')
  attachCorporateDocument(
    @Req() req: AuthenticatedRequest,
    @Param('caseId') caseId: string,
    @Body() body: { documentId: string; requirementCode: string },
  ) {
    return this.service.attachCorporateDocument(req.user!.id, caseId, body);
  }
  @RequireFeatures('department.corporate') @Post('corporate/cases/:caseId/documents/:documentId/review') @RequirePermissions('corporate.case.document.review') reviewCorporateDocument(@Req() req:AuthenticatedRequest,@Param('caseId') caseId:string,@Param('documentId') documentId:string,@Body() body:{decision:'validated'|'rejected';notes?:string}){return this.service.reviewCorporateDocument(req.user!.id,caseId,documentId,body.decision,body.notes);}
  @RequireFeatures('department.corporate') @Get('corporate/cases/:caseId/protocols') @RequirePermissions('corporate.case.read') corporateProtocols(@Param('caseId') caseId:string){return this.service.listCorporateProtocols(caseId);}
  @RequireFeatures('department.corporate') @Post('corporate/cases/:caseId/transition') @RequirePermissions('corporate.case.transition') transitionCorporateCase(@Req() req:AuthenticatedRequest,@Param('caseId') caseId:string,@Body() body:any){return this.service.transitionCorporateCase(req.user!.id,caseId,body);}
}
