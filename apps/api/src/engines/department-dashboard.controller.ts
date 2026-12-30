import {productIndex} from './fiscal/product-reference.js';
import {siegClassifier,currentReview} from './fiscal/sieg-analysis.js';
import {documentItems,publicSources} from './fiscal/document-review.js';
import { creditJournal, creditSources, journalOf } from './fiscal/advance-credit.js';
import { pendingSources, statementReviews, reconciliationReviews } from './accounting/period-review.js';
import { journalExample, taxExample } from './finance-demo.js';
import { simulatePayroll } from './payroll-demo.js';
import { BadRequestException, Body, ConflictException, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { EnginesService } from './engines.service.js';
import { calculateFiscal, batchRounding, type FiscalInput } from './fiscal/fiscal.engine.js';
import { verifyAssessments,transitionIssue,isSimple,type FiscalSnapshot } from './fiscal/verification.js';
import { classificationRules } from './fiscal/classification.js';
import {checkCityRate,cityRates} from './fiscal/local-rates.js';
import { batchItems, type BatchDocument } from './fiscal/batch-items.js';
import type { Movement } from './fiscal/tax-balance.js';

const money=z.string().regex(/^\d{1,16}$/).optional();
const selection=z.object({
  competence:z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
  establishmentId:z.string().uuid().optional(), rbt12Cents:money, fs12Cents:money, sublimitStatus:z.enum(['WITHIN','EXCEEDED']).optional()
}).strict();
type Company={id:string;name:string;cnpj:string;state:string;city:string};
type TaxRow={lines?:unknown[];sources?:unknown;regime?:string;version?:number;id?:string;batch:string|null;code:string|null;status:string;tax:string;credits:string;base:string|null};
type Batch={id:string;status:string;count:number;docs:BatchDocument[]};
type Settings={electronicBookState?:string;electronicBookCode?:string;issCity?:string;fiscalPack?:string;regimeCode?:string;jurisdictionType?:FiscalInput['jurisdiction']['type'];jurisdictionCode?:string};

// Dashboard requests never call the engine's persistence or approval paths.
@Controller('tenants/current/department-dashboard')
export class DepartmentDashboardController {
  constructor(private readonly db:TenantDatabaseService,private readonly engine:EnginesService){}

  private async context(raw:unknown){
    const parsed=selection.safeParse(raw);
    if(!parsed.success)throw new BadRequestException('Confira empresa, competência e valores informados.');
    const input=parsed.data;
    const tenant=this.db.currentTenantId();
    const {rows:companies}=await this.db.query<Company>(
      `SELECT id,legal_name AS name,cnpj,state,municipality_code AS city FROM core.establishments
       WHERE tenant_id=$1 AND status='active' ORDER BY legal_name,id`,[tenant]);
    const company=input.establishmentId?companies.find(c=>c.id===input.establishmentId):companies[0];
    return {input,header:{companies,company:company??null,competence:input.competence},args:[tenant,company?.id,input.competence]};
  }

  @Get('accounting')
  @RequireFeatures('department.accounting')
  @RequirePermissions('accounting.journal.read')
  async accounting(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return header;
    const totals=await this.db.query(`SELECT count(*) FILTER(WHERE status='posted')::int AS posted,
        count(*) FILTER(WHERE status IN ('draft','validated','requires_review','approved'))::int AS pending,
        EXISTS(SELECT 1 FROM accounting.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3) AS closed
      FROM accounting.journal_entries WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,args);
    const accounts=await this.db.query(`SELECT l.account_code AS code,c.account_name AS name,
        sum(l.debit_cents)::text AS debit,sum(l.credit_cents)::text AS credit
      FROM accounting.journal_entries e JOIN accounting.journal_lines l ON l.tenant_id=e.tenant_id AND l.journal_entry_id=e.id
      LEFT JOIN accounting.chart_of_accounts c ON c.tenant_id=l.tenant_id AND c.account_code=l.account_code
      WHERE e.tenant_id=$1 AND e.establishment_id=$2 AND e.competence=$3 AND e.status='posted'
      GROUP BY 1,2 ORDER BY sum(l.debit_cents+l.credit_cents) DESC,1`,args);
    const ledger=await this.db.query(`SELECT l.account_code AS code,e.entry_number AS number,e.entry_date::text AS date,e.description,l.document_reference AS reference,
        l.debit_cents::text AS debit,l.credit_cents::text AS credit
      FROM accounting.journal_entries e JOIN accounting.journal_lines l ON l.tenant_id=e.tenant_id AND l.journal_entry_id=e.id
      WHERE e.tenant_id=$1 AND e.establishment_id=$2 AND e.competence=$3 AND e.status='posted'
      ORDER BY l.account_code,e.entry_date,e.entry_number`,args);
    const entries=await this.db.query(`SELECT id,entry_number AS number,entry_date::text AS date,description,status,
      total_debits_cents::text AS debit,total_credits_cents::text AS credit,source_type AS source
      FROM accounting.journal_entries WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 ORDER BY entry_date DESC,entry_number`,args);
    const portfolio=await this.db.query(`SELECT establishment_id AS id,count(*) FILTER(WHERE status='posted')::int AS posted,
      count(*) FILTER(WHERE status IN ('draft','validated','requires_review','approved'))::int AS pending,
      coalesce(sum(total_debits_cents) FILTER(WHERE status='posted'),0)::text AS debit,
      coalesce(sum(total_credits_cents) FILTER(WHERE status='posted'),0)::text AS credit
      FROM accounting.journal_entries WHERE tenant_id=$1 AND competence=$2 GROUP BY establishment_id`,[args[0],args[2]]);
    const months=await this.db.query<{competence:string}>(`SELECT DISTINCT competence FROM accounting.journal_entries
      WHERE tenant_id=$1 AND establishment_id=$2 AND status<>'reversed' ORDER BY competence DESC LIMIT 24`,args.slice(0,2));
    return {...header,months:months.rows.map(r=>r.competence),portfolio:portfolio.rows,ledger:ledger.rows,accounting:{...totals.rows[0],sources:await pendingSources(this.db,{establishmentId:header.company.id,competence:header.competence}),accounts:accounts.rows,entries:entries.rows}};
  }

  @Get('statements')
  @RequireFeatures('department.accounting')
  @RequirePermissions('accounting.engine.calculate')
  async statements(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return [];
    return statementReviews(this.db,{establishmentId:header.company.id,competence:header.competence});
  }

  @Get('reconciliations')
  @RequireFeatures('department.accounting')
  @RequirePermissions('accounting.reconciliation.manage')
  async reconciliations(@Query() query:unknown){
    const {header}=await this.context(query);
    if(!header.company)return [];
    return reconciliationReviews(this.db,{establishmentId:header.company.id,competence:header.competence},true);
  }

  @Get('posting-sources')
  @RequireFeatures('department.accounting')
  @RequirePermissions('accounting.source.post')
  async postingSources(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return [];
    const rows=await this.db.query(`WITH sources AS (
      SELECT a.id,'FISCAL_ASSESSMENT' AS kind,coalesce(x.result_payload->>'taxCode',a.regime_code) AS label,
        coalesce(x.result_payload->>'netTaxCents',a.total_tax_cents::text) AS amount
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status='approved'
      UNION ALL
      SELECT r.id,'PAYROLL_RUN',e.payroll_code||' · '||r.run_type,r.total_gross_cents::text
      FROM payroll.runs r JOIN payroll.employers e ON e.tenant_id=r.tenant_id AND e.id=r.employer_id
      JOIN engine.executions x ON x.tenant_id=r.tenant_id AND x.id=r.execution_id
      WHERE r.tenant_id=$1 AND e.establishment_id=$2 AND r.competence=$3 AND r.status='closed'
        AND (r.total_gross_cents+r.total_deductions_cents+coalesce((x.result_payload->>'totalEmployerChargesCents')::bigint,0))>0
      UNION ALL
      SELECT p.id,'${creditJournal}','Crédito da antecipação paga em '||to_char((p.input_payload->>'paidOn')::date,'DD/MM/YYYY'),p.result_payload->>'creditCents'
      ${creditSources} AND NOT EXISTS(SELECT 1 ${journalOf('p.tenant_id','p.id')})
    ) SELECT * FROM sources s WHERE (s.kind='PAYROLL_RUN' OR s.amount::bigint<>0) AND NOT EXISTS(
      SELECT 1 FROM accounting.source_postings p WHERE p.tenant_id=$1 AND p.source_type=s.kind AND p.source_id=s.id
    ) ORDER BY kind,label,id`,args);
    return rows.rows;
  }

  @Get('assets')
  @RequireFeatures('department.accounting')
  @RequirePermissions('accounting.engine.calculate')
  async assets(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return [];
    const result=await this.db.query(`SELECT a.id,a.asset_code AS code,a.description,a.cost_cents::text AS cost,a.status,
      a.acquisition_date::text AS date,r.depreciation_cents::text AS depreciation,r.id AS "runId",r.status AS "runStatus"
      FROM accounting.fixed_assets a LEFT JOIN accounting.depreciation_runs r
        ON r.tenant_id=a.tenant_id AND r.asset_id=a.id AND r.competence=$3
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND to_char(a.acquisition_date,'YYYY-MM')<=$3 ORDER BY a.asset_code`,args);
    return result.rows;
  }

  @Post('accounting-demo')
  @RequireFeatures('department.accounting')
  @RequirePermissions('accounting.journal.read')
  simulateAccounting(@Body() body:unknown){return journalExample(body);}

  @Post('fiscal-demo')
  @RequireFeatures('department.fiscal')
  @RequirePermissions('fiscal.engine.calculate')
  simulateFiscal(@Body() body:unknown){return taxExample(body);}

  @Post('payroll-demo')
  @RequireFeatures('department.payroll')
  @RequirePermissions('payroll.run.read')
  simulate(@Body() body:unknown){return simulatePayroll(body);}

  @Get('payroll')
  @RequireFeatures('department.payroll')
  @RequirePermissions('payroll.run.read')
  async payroll(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return header;
    const employers=await this.db.query(`SELECT e.id,e.payroll_code AS code,e.status,EXISTS(SELECT FROM payroll.period_closures c
      WHERE c.tenant_id=e.tenant_id AND c.employer_id=e.id AND c.competence=$3) AS closed FROM payroll.employers e
      WHERE e.tenant_id=$1 AND e.establishment_id=$2 ORDER BY e.payroll_code`,args);
    const staff=await this.db.query(`SELECT e.id,e.employer_id AS "employerId",p.payroll_code AS employer,e.employee_code AS code,
        e.admission_date::text AS admission,e.termination_date::text AS termination,e.category_code AS category,
        e.monthly_salary_cents::text AS salary,e.status
      FROM payroll.employees e JOIN payroll.employers p ON p.tenant_id=e.tenant_id AND p.id=e.employer_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND to_char(e.admission_date,'YYYY-MM')<=$3
        AND (e.termination_date IS NULL OR to_char(e.termination_date,'YYYY-MM')>=$3)
      ORDER BY p.payroll_code,e.employee_code`,args);
    const runs=await this.db.query(`SELECT r.id,p.payroll_code AS employer,r.run_type AS type,r.status,
        r.total_gross_cents::text AS gross,r.total_deductions_cents::text AS deductions,r.total_net_cents::text AS net,
        x.result_payload->>'totalEmployerChargesCents' AS charges,
        (SELECT jsonb_agg(jsonb_build_object('code',e.employee_code,'employeeId',i.employee_id,'gross',i.gross_cents::text,
          'lines',i.result_payload->'lines','absencePeriods',i.result_payload->'absencePeriods',
          'deductions',i.deductions_cents::text,'net',i.net_cents::text,'installment',i.result_payload->>'installment',
          'inss',i.result_payload->>'socialSecurityCents','irrf',i.result_payload->>'incomeTaxCents',
          'fgts',i.result_payload->>'fgtsEmployerChargeCents','advance',i.result_payload->>'advancePaidCents',
          'socialBase',i.result_payload->>'socialSecurityBaseCents','incomeBase',i.result_payload->>'incomeTaxBaseCents',
          'incomeDeduction',i.result_payload->>'incomeDeductionCents','incomeMethod',i.result_payload->>'incomeDeductionMethod',
          'fgtsBase',i.result_payload->>'fgtsBaseCents','salaryBase',i.result_payload->>'salaryBaseCents',
          'cpp',i.result_payload#>>'{employerBreakdown,cppCents}','rat',i.result_payload#>>'{employerBreakdown,ratAdjustedCents}',
          'third',i.result_payload#>>'{employerBreakdown,thirdPartyCents}','employerCost',i.result_payload->>'otherEmployerChargesCents',
          'dependents',(SELECT employee->>'dependentCount' FROM jsonb_array_elements(x.input_payload->'employees') employee
                        WHERE employee->>'employeeId'=i.employee_id::text LIMIT 1)) ORDER BY e.employee_code)
          FROM payroll.run_items i JOIN payroll.employees e ON e.tenant_id=i.tenant_id AND e.id=i.employee_id
          WHERE i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id) AS items
      FROM payroll.runs r JOIN payroll.employers p ON p.tenant_id=r.tenant_id AND p.id=r.employer_id
      JOIN engine.executions x ON x.tenant_id=r.tenant_id AND x.id=r.execution_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND r.competence=$3 AND r.status<>'cancelled'
      ORDER BY (r.run_type='MONTHLY') DESC,p.payroll_code,r.run_type,r.created_at`,args);
    // Sum monthly pay only. Special runs and settlements are shown on their own lines.
    const portfolio=await this.db.query(`WITH headcount AS (
      SELECT p.establishment_id AS id,count(*) FILTER(WHERE e.category_code<>'PRO_LABORE'
        AND (e.termination_date IS NULL OR to_char(e.termination_date,'YYYY-MM')>$2))::int AS staff
      FROM payroll.employers p LEFT JOIN payroll.employees e ON e.tenant_id=p.tenant_id AND e.employer_id=p.id
        AND to_char(e.admission_date,'YYYY-MM')<=$2 WHERE p.tenant_id=$1 GROUP BY 1
    ), processed AS (
      SELECT p.establishment_id AS id,count(*)::int AS runs,
        sum(r.total_net_cents) FILTER(WHERE r.run_type='MONTHLY')::text AS net,
        count(*) FILTER(WHERE r.status='requires_review')::int AS pending
      FROM payroll.runs r JOIN payroll.employers p ON p.tenant_id=r.tenant_id AND p.id=r.employer_id
      WHERE r.tenant_id=$1 AND r.competence=$2 AND r.status<>'cancelled' GROUP BY 1
    ), deductions AS (
      SELECT p.establishment_id AS id,
        CASE WHEN count(*)=count(i.result_payload->>'socialSecurityCents')
          THEN sum((i.result_payload->>'socialSecurityCents')::numeric)::text END AS inss,
        CASE WHEN count(*)=count(i.result_payload->>'incomeTaxCents')
          THEN sum((i.result_payload->>'incomeTaxCents')::numeric)::text END AS irrf,
        CASE WHEN count(*)=count(i.result_payload->>'fgtsEmployerChargeCents')
          THEN sum((i.result_payload->>'fgtsEmployerChargeCents')::numeric)::text END AS fgts
      FROM payroll.runs r
      JOIN payroll.employers p ON p.tenant_id=r.tenant_id AND p.id=r.employer_id
      LEFT JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
      WHERE r.tenant_id=$1 AND r.competence=$2 AND r.status<>'cancelled' GROUP BY 1
    ) SELECT id,staff,runs,net,pending,inss,irrf,fgts FROM headcount LEFT JOIN processed USING(id) LEFT JOIN deductions USING(id)`,[args[0],args[2]]);
    const months=await this.db.query<{competence:string}>(`SELECT DISTINCT r.competence FROM payroll.runs r
      JOIN payroll.employers p ON p.tenant_id=r.tenant_id AND p.id=r.employer_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND r.status<>'cancelled'
      ORDER BY r.competence DESC LIMIT 24`,args.slice(0,2));
    return {...header,months:months.rows.map(r=>r.competence),portfolio:portfolio.rows,staff:staff.rows,employers:employers.rows,runs:runs.rows};
  }

  @Get('leaves')
  @RequireFeatures('department.payroll')
  @RequirePermissions('payroll.leave.manage')
  async leaves(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return [];
    const result=await this.db.query(`SELECT l.id,e.employee_code AS code,p.payroll_code AS employer,l.leave_type AS type,
        l.starts_on::text AS start,l.ends_on::text AS finish,l.requested_days AS days,l.status
      FROM payroll.leave_periods l JOIN payroll.employees e ON e.tenant_id=l.tenant_id AND e.id=l.employee_id
      JOIN payroll.employers p ON p.tenant_id=e.tenant_id AND p.id=e.employer_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND to_char(l.starts_on,'YYYY-MM')<=$3 AND to_char(l.ends_on,'YYYY-MM')>=$3
      ORDER BY l.starts_on,e.employee_code`,args);
    return result.rows;
  }

  @Get('time')
  @RequireFeatures('department.payroll')
  @RequirePermissions('payroll.time.manage')
  async time(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return [];
    const result=await this.db.query(`SELECT t.id,e.employee_code AS code,p.payroll_code AS employer,t.work_date::text AS date,
      t.rubric_code AS rubric,t.quantity_milli::text AS quantity,t.status
      FROM payroll.time_entries t JOIN payroll.employees e ON e.tenant_id=t.tenant_id AND e.id=t.employee_id
      JOIN payroll.employers p ON p.tenant_id=e.tenant_id AND p.id=e.employer_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND to_char(t.work_date,'YYYY-MM')=$3 ORDER BY t.work_date,e.employee_code`,args);
    return result.rows;
  }

  @Get('agreements')
  @RequireFeatures('department.payroll')
  @RequirePermissions('payroll.collective_agreement.read')
  async agreements(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return [];
    const result=await this.db.query(`SELECT a.id,p.payroll_code AS employer,a.agreement_code AS code,a.union_name AS union,
      a.category_code AS category,a.valid_from::text AS start,a.valid_to::text AS finish,a.status,
      a.rules_json->'progressions' AS progressions,a.rules_json->'additionalRubrics' AS extras
      FROM payroll.collective_agreements a JOIN payroll.employers p ON p.tenant_id=a.tenant_id AND p.id=a.employer_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND to_char(a.valid_from,'YYYY-MM')<=$3
        AND (a.valid_to IS NULL OR to_char(a.valid_to,'YYYY-MM')>=$3) ORDER BY a.agreement_code`,args);
    return result.rows;
  }

  @Get('fiscal-review')
  @RequireFeatures('department.fiscal')
  @RequirePermissions('fiscal.documents.read','fiscal.assessment.read','fiscal.engine.calculate')
  async fiscalReview(@Query() query:unknown){
    const {header,args,input}=await this.context(query);
    if(!header.company||!input.establishmentId)throw new BadRequestException('Selecione a empresa.');
    const config=await this.db.query<{preferences:Settings}>(
      'SELECT preferences FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2',args.slice(0,2));
    const {fiscalPack,regimeCode,jurisdictionType,jurisdictionCode}=config.rows[0]?.preferences??{};
    const rows=await this.db.query<FiscalSnapshot>(`SELECT a.id,a.status,a.total_tax_cents::text AS tax,
        x.input_payload AS input,x.result_payload AS stored,v.rules_json AS rules,v.source_references AS sources,
        p.code AS pack,v.version_number AS version,(v.approved_by<>v.created_by AND v.activated_at IS NOT NULL
          AND v.status IN ('active','retired') AND p.department_code='FISCAL'
          AND v.valid_from<=($3||'-01')::date AND (v.valid_to IS NULL OR v.valid_to>=
          (($3||'-01')::date + interval '1 month - 1 day')::date)) AS authorized
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND a.execution_id=x.id
      JOIN engine.rule_versions v ON v.tenant_id=x.tenant_id AND v.id=x.rule_version_id
      JOIN engine.rule_packs p ON p.tenant_id=v.tenant_id AND p.id=v.rule_pack_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status<>'cancelled'
      ORDER BY x.created_at,x.id`,args);
    const checks=verifyAssessments({company:header.company.id,month:input.competence,regime:regimeCode,
      pack:fiscalPack,jurisdictionType,jurisdictionCode},rows.rows);
    return {checks,simple2026:input.competence.startsWith('2026-')&&isSimple(regimeCode??'')};
  }

  // The optional revenue and payroll figures belong only to this preview, never to the URL.
  @Post('fiscal')
  @RequireFeatures('department.fiscal')
  @RequirePermissions('fiscal.documents.read','fiscal.assessment.read','fiscal.engine.calculate')
  async fiscal(@Body() body:unknown){
    const {header,input,args}=await this.context(body);
    if(!header.company)return header;
    const config=await this.db.query<{settings:Settings;closed:boolean}>(`SELECT
      (SELECT preferences FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2) AS settings,
      EXISTS(SELECT 1 FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3) AS closed`,args);
    const {settings,closed}=config.rows[0]!;
    const {fiscalPack,regimeCode,jurisdictionType,jurisdictionCode}=settings??{};
    const saved=await this.db.query<TaxRow>(`SELECT a.id,a.regime_code AS regime,rv.source_references AS sources,rv.version_number AS version,
        x.result_payload->'lines' AS lines,x.input_payload->'coveredBatchIds' AS covered,a.document_batch_id AS batch,x.result_payload->>'taxCode' AS code,
        CASE WHEN x.result_payload#>>'{lines,0,method}'='SIMPLES_PROGRESSIVE' THEN
          x.result_payload#>>'{lines,0,components,rbt12Cents}' END AS rbt12,
        a.status,a.total_tax_cents::text AS tax,coalesce(x.result_payload->>'totalCreditsCents','0') AS credits,
        (SELECT sum((item->>'baseCents')::numeric)::text FROM jsonb_array_elements(x.result_payload->'lines') item) AS base
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      LEFT JOIN engine.rule_versions rv ON rv.tenant_id=x.tenant_id AND rv.id=x.rule_version_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status<>'cancelled'
      ORDER BY a.id`,args);
    const batches=await this.db.query<Batch>(`SELECT b.id,b.status,b.received_count-b.rejected_count AS count,
        coalesce(jsonb_agg(jsonb_build_object('id',d.id,'status',d.status,'gross',d.gross_amount_cents::text,'issued',d.issued_at::date::text,
          'payload',CASE WHEN b.status IN ('validated','partially_rejected') AND NOT $4::boolean THEN d.normalized_payload END)
          ORDER BY d.document_key,d.id) FILTER(WHERE g.id IS NOT NULL AND d.status='validated' AND NOT integration.sieg_cancelled(d.tenant_id,d.establishment_id,d.document_key)),'[]'::jsonb) AS docs
      FROM tax.fiscal_document_batches b LEFT JOIN tax.fiscal_documents d
        ON d.tenant_id=b.tenant_id AND d.establishment_id=b.establishment_id AND d.competence=b.competence AND d.batch_id=b.id
      LEFT JOIN docs.documents g ON g.tenant_id=d.tenant_id AND g.id=d.source_document_id
        AND g.status='active' AND g.scan_status='clean' AND lower(g.sha256)=lower(d.content_hash)
      WHERE b.tenant_id=$1 AND b.establishment_id=$2 AND b.competence=$3 GROUP BY b.id,b.status,b.received_count,b.rejected_count ORDER BY b.id`,[...args,closed]);
    const documents=await this.db.query(`SELECT d.id,d.batch_id AS batch,d.document_key AS key,d.document_type AS type,
      integration.sieg_cancelled(d.tenant_id,d.establishment_id,d.document_key) AS sieg_event,
      EXISTS(SELECT 1 FROM integration.sieg_files s WHERE s.tenant_id=d.tenant_id AND s.establishment_id=d.establishment_id
        AND s.source_id=d.source_document_id AND s.document_key=d.document_key AND s.outcome='received') AS synced,
      d.issued_at::date::text AS date,d.gross_amount_cents::text AS gross,d.status,d.document_number AS number,
      d.series,d.issuer_cnpj AS issuer,d.recipient_cnpj AS recipient,d.normalized_payload AS payload,
      d.validation_message AS message,d.tax_amount_cents::text AS declared,d.source_document_id AS source
      FROM tax.fiscal_documents d WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND d.competence=$3
      ORDER BY d.issued_at DESC,d.id`,args);
    const portfolio=await this.db.query(`WITH by_code AS (
      SELECT a.establishment_id AS id,coalesce(x.result_payload->>'taxCode',a.id::text) AS code,
        sum(a.total_tax_cents-coalesce((x.result_payload->>'totalCreditsCents')::numeric,0)) AS net,
        count(*) FILTER(WHERE a.status='requires_review') AS pending
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.competence=$2 AND a.status<>'cancelled' GROUP BY 1,2
    ), amounts AS (
      SELECT id,sum(greatest(net,0))::text AS payable,sum(greatest(-net,0))::text AS credits,sum(pending)::int AS pending FROM by_code GROUP BY 1
    ), eligible_batches AS (
      SELECT b.establishment_id AS id,b.id AS batch,count(d.id)::int AS documents,sum(d.gross_amount_cents) AS gross
      FROM tax.fiscal_document_batches b
      JOIN tax.fiscal_documents d ON d.tenant_id=b.tenant_id AND d.establishment_id=b.establishment_id
        AND d.competence=b.competence AND d.batch_id=b.id AND d.status='validated' AND NOT integration.sieg_cancelled(d.tenant_id,d.establishment_id,d.document_key)
      LEFT JOIN docs.documents g ON g.tenant_id=d.tenant_id AND g.id=d.source_document_id
        AND g.status='active' AND g.scan_status='clean' AND lower(g.sha256)=lower(d.content_hash)
      WHERE b.tenant_id=$1 AND b.competence=$2 AND b.status IN ('validated','partially_rejected')
      GROUP BY b.establishment_id,b.id,b.received_count,b.rejected_count
      HAVING count(d.id)=b.received_count-b.rejected_count AND count(g.id)=count(d.id)
    ), docs AS (
      SELECT id,sum(documents)::int AS documents,sum(gross)::text AS gross FROM eligible_batches GROUP BY id
    ) SELECT id,documents,gross,payable,credits,pending FROM amounts FULL JOIN docs USING(id)`,[args[0],args[2]]);
    const valid=batches.rows.filter(b=>['validated','partially_rejected'].includes(b.status) && b.docs.length===Number(b.count) && b.docs.every(d=>d.status==='validated'));
    const eligible=new Set(valid.map(b=>b.id));
    const notices=new Set<string>();
    const fiscal={
      closed,regime:regimeCode,pack:fiscalPack,jurisdictionType,jurisdictionCode,version:null as number|null,
      batches:batches.rows.length,validated:valid.length,documents:valid.reduce((n,b)=>n+b.docs.length,0),
      gross:valid.flatMap(b=>b.docs).reduce((n,d)=>n+BigInt(d.gross),0n).toString(),
      taxes:saved.rows,needsRevenue:false,needsPayroll:false,needsSublimit:false
    };
    const months=await this.db.query<{competence:string}>(`SELECT competence FROM tax.assessments
        WHERE tenant_id=$1 AND establishment_id=$2 AND status<>'cancelled'
      UNION SELECT competence FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2
      ORDER BY competence DESC LIMIT 24`,args.slice(0,2));
    if(documents.rows.some(d=>d.sieg_event&&d.status!=='rejected'))
      notices.add('Cancelamento recebido pelo SIEG. Confira a situação oficial e o efeito sobre apurações e lançamentos já registrados.');
    let classify=siegClassifier();
    const stale=new Set<string>();
    const awaiting=documents.rows.filter(d=>d.synced&&d.status==='received').length;
    if(awaiting)notices.add('SIEG · '+awaiting+' documento(s) aguardam conferência antes da apuração.');
    let guidance:unknown;
    const previews:Movement[]=[],company=header.company.id;
    const balances=async()=>{
      const rows=await this.engine.fiscalBalances(company,input.competence,previews);
      const text=(list:string[])=>[...new Set(list)].sort().map(m=>m.slice(5)+'/'+m.slice(0,4)).join(', ');
      const open=closed?[]:rows.filter(r=>r.waiting.length);
      if(open.length)notices.add('Saldo credor provisório de '+open.map(r=>r.code).join(', ')+'. Feche antes: '+text(open.flatMap(r=>r.waiting))+'.');
      const extinct=rows.filter(r=>['PIS','COFINS'].includes(r.code)&&r.closing!=='0');
      if(input.competence>='2027-03'&&extinct.length)
        notices.add('Sobrou saldo credor de '+extinct.map(r=>r.code).join(' e ')+'. Ele pode ser compensado com a CBS (LC 214/2025, art. 378), mas o sistema não faz essa compensação. Registre com a equipe fiscal.');
      return rows;
    };
    const advances=async()=>{
      const rows=await this.engine.advances(company,input.competence),open=rows.filter(r=>!r.payment);
      if(open.length&&!closed)notices.add('Antecipação parcial sem pagamento registrado em '+open.length+' apuração(ões). Sem o registro, o crédito de ICMS não é lançado.');
      return rows;
    };
    const finish=async()=>({...header,guidance,balances:await balances(),advances:await advances(),
      bookSettings:{state:settings?.electronicBookState,code:settings?.electronicBookCode,city:settings?.issCity},
      months:months.rows.map(r=>r.competence),portfolio:portfolio.rows,documents:documents.rows.map(({payload,...d})=>{
        const detail=documentItems(payload,d.gross);
        const analysis=!d.sieg_event&&(d.status==='received'||stale.has(d.id))&&(d.synced||(detail.explicit&&!closed))?classify(d.type,payload,d.gross,d.date,d.key):undefined;
        const savedReview=d.synced&&['validated','posted'].includes(d.status)?payload?.siegReview:undefined;
        const reviewed=savedReview&&!stale.has(d.id)?{analysis:savedReview.analysis,decisions:savedReview.decisions}:undefined;
        return {...d,...detail,analysis,reviewed,recheck:stale.has(d.id),cancelled:detail.cancelled||!!d.sieg_event,eligible:!d.sieg_event&&!stale.has(d.id)&&d.status==='validated'&&eligible.has(d.batch)};
      }),lots:batches.rows.map(({id,count,status})=>({id,count,status})),fiscal:{...fiscal,taxes:fiscal.taxes.map(t=>({...t,sources:publicSources(t.sources)})),notices:[...notices]}});
    if(valid.some(b=>b.status==='partially_rejected'))notices.add('Lote com rejeições justificadas. Apenas os documentos validados compõem a base.');
    if(batches.rows.length!==valid.length)notices.add('Há lotes fora da prévia. Confira a validação dos documentos e a origem no GED.');
    if(!closed)for(const gap of await this.engine.fiscalGaps(header.company.id,input.competence))notices.add(gap+'.');
    if(!fiscalPack||!regimeCode||!jurisdictionType||!jurisdictionCode){
      notices.add('Defina pacote fiscal, regime e jurisdição nas configurações de cálculo.');
      return finish();
    }
    let approved;
    try{
      approved=await this.engine.fiscalPack({rulePackCode:fiscalPack,competence:input.competence,regimeCode,jurisdictionType,jurisdictionCode});
    }catch(e){
      if(!(e instanceof ConflictException))throw e;
      notices.add('Não há versão aprovada do pacote para esta competência, regime e jurisdição.');
      return finish();
    }
    const {pack,version}=approved;
    fiscal.version=version;
    // Share only selectors and citations for this company's effective pack, never the raw rules.
    const catalog=classificationRules({...pack,rules:pack.rules.filter(r=>r.sublimitStatus!=='EXCEEDED')},approved.sources,header.company.id);
    if(!closed)for(const d of documents.rows){
      if(d.synced&&!d.sieg_event&&d.status==='validated'&&!currentReview(d.payload?.siegReview?.analysis,fiscalPack,version,regimeCode))stale.add(d.id);
    }
    if(stale.size)notices.add('O pacote mudou desde a validação. Confira novamente os itens do SIEG antes de apurar.');
    if(awaiting||stale.size||documents.rows.some(d=>d.status==='received')){
      try{classify=siegClassifier({memory:await this.engine.productMemory(header.company.id),index:await productIndex(),pack:fiscalPack,version,regime:regimeCode,rules:catalog});}
      catch(e){
        if(!(e instanceof ConflictException))throw e;
        notices.add('Catálogo local indisponível. Revise os itens do SIEG manualmente.');
      }
    }
    guidance={version,pack:fiscalPack,regime:regimeCode,sources:publicSources(approved.sources),rules:catalog};
    if(closed||awaiting||stale.size||!valid.length)return finish();
    const codes=new Set(pack.rules.map(r=>r.taxCode));
    for(const code of codes){
      if(!code){notices.add('Há regras sem código de tributo. Confira o pacote para automatizar o cálculo.');continue;}
      const block=transitionIssue(input.competence,regimeCode,code);
      if(block){notices.add(block);continue;}
      const history=await this.engine.batchHistory(header.company.id,input.competence,code);
      const coveredIds = new Set(history.flatMap(h => h.covered));
      const pending = valid.filter(b => !coveredIds.has(b.id));
      if(!pending.length)continue;
      let rules;
      try{rules=this.engine.batchRules(pack,code);}
      catch(e){
        if(!(e instanceof BadRequestException))throw e;
        notices.add(code+' exige apuração consolidada ou preenchimento manual.');
        continue;
      }
      fiscal.needsRevenue ||= rules.some(r=>r.method==='SIMPLES_PROGRESSIVE');
      fiscal.needsSublimit ||= rules.some(r=>r.sublimitCents!==undefined);
      fiscal.needsPayroll ||= rules.some(r=>r.method==='SIMPLES_PROGRESSIVE' && r.factorR);
      const period=batchRounding(rules)==='PERIOD';
      if(period&&history.some(h=>h.status==='requires_review')){
        notices.add(code+' · Revise a apuração anterior antes de consolidar os lotes restantes.');continue;
      }
      const prior=period?history.flatMap(h=>h.items):[];
      const groups=period?[{...pending[0]!,docs:pending.flatMap(b=>b.docs)}]:pending;
      if(period&&pending.length>1)notices.add(code+' · Prévia consolidada dos '+pending.length+' lotes validados. A apuração inclui todos esses lotes.');
      for(const batch of groups){
        try{
          const items=batchItems(batch.docs,{...input,taxCode:code},{pack,regime:regimeCode});
          if(!items.length)continue;
          const result=calculateFiscal({competence:input.competence,regimeCode,jurisdiction:{type:jurisdictionType,code:jurisdictionCode},items},{...pack,rules},prior);
          const separate=result.lines.reduce((n,l)=>n+BigInt(l.components.separateCents??0),0n);
          if(separate)notices.add(code+' · Lote '+batch.id.slice(0,8)+' · A nota tem '+(Number(separate)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+' de ICMS-ST, DIFAL ou FCP. Esse valor fica fora desta apuração. Confira o recolhimento à parte.');
          const general=result.lines.filter(l=>l.components.generalRate).length;
          if(general)notices.add(code+' · Lote '+batch.id.slice(0,8)+' · '+general+' item(ns) com a alíquota geral do estado. Confira a alíquota de cada produto na revisão da nota.');
          const unsure=result.lines.filter(l=>l.components.checkMargin).length;
          if(unsure)notices.add(code+' · Lote '+batch.id.slice(0,8)+' · '+unsure+' item(ns) de outro estado com CEST e sem IVA-ST. Confira se o produto está em substituição tributária.');
          const tag=code+' · Lote '+batch.id.slice(0,8)+' · ',money=(list:string[])=>(Number(list.reduce((n,v)=>n+BigInt(v),0n))/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
          const partial=result.lines.filter(l=>l.components.partial&&l.taxCents!=='0');
          if(partial.length){
            notices.add(tag+'Antecipação parcial de '+money(partial.map(l=>l.taxCents))+' (código 2175 na Bahia).'+
              (partial.some(l=>l.components.onTimeCents)?' Com o desconto por pagar no prazo, '+money(partial.map(l=>String(l.components.onTimeCents??l.taxCents)))+'.':'')+
              (partial.some(l=>l.components.creditable)?' O valor pago vira crédito de ICMS no mês do pagamento. Depois de aprovar a apuração, registre o pagamento para lançar o crédito.':''));
            const total=result.lines.filter(l=>!l.components.partial&&l.taxCents!=='0');
            if(total.length)notices.add(tag+'Antecipação total de '+money(total.map(l=>l.taxCents))+' (código 1145 na Bahia).');
          }
          const guessed=result.lines.filter(l=>l.components.assumedUse).length;
          if(guessed)notices.add(tag+guessed+' item(ns) tratados como compra para revenda. Informe na revisão da nota se é insumo, uso, consumo ou ativo.');
          const lower=result.lines.filter(l=>l.components.possibleLoad);
          if(lower.length)notices.add(tag+lower.length+' item(ns) podem ter carga menor na Bahia: '+[...new Set(lower.map(l=>String(l.components.possibleLoad)))].join('; ')+'. Confira as condições e informe a alíquota na revisão da nota.');
          const odd=result.lines.filter(l=>l.components.unlistedRate).length;
          if(odd)notices.add(tag+odd+' item(ns) com alíquota informada fora da tabela do pacote. Confira a base legal na justificativa da nota.');
          if(code==='ISS'){
            const table=await cityRates(),found=items.map(i=>checkCityRate(table,i)),count=(kind:string)=>found.filter(f=>f===kind).length;
            if(count('different'))notices.add(tag+count('different')+' serviço(s) com ISS diferente da tabela do município. Confira a lei municipal.');
            if(count('unknown'))notices.add(tag+count('unknown')+' serviço(s) sem município na nota ou sem alíquota na tabela. Só o intervalo de 2% a 5% foi conferido.');
          }
          const divergent=result.lines.filter(l=>l.components.divergent).length;
          if(divergent)notices.add(code+' · Lote '+batch.id.slice(0,8)+' · '+divergent+' item(ns) com ICMS-ST diferente do calculado pela base da nota.');
          const kept=result.lines.filter(l=>String(l.components.note??'').includes('não descontado')).length;
          if(kept)notices.add(code+' · Lote '+batch.id.slice(0,8)+' · '+kept+' item(ns) com ISS retido ou ICMS por substituição sem desconto no DAS. O pacote não tem a partilha.');
          previews.push({competence:input.competence,code,debits:result.totalTaxCents,credits:result.totalCreditsCents});
          fiscal.taxes.push({lines:result.lines,regime:regimeCode,sources:approved.sources,version,batch:batch.id,code,status:'preview',tax:result.totalTaxCents,credits:result.totalCreditsCents,
            base:result.lines.reduce((n,l)=>n+BigInt(l.baseCents),0n).toString()});
        }catch(e){
          const message=e instanceof Error?e.message:'';
          const cause=/^Informe (a base específica|se a empresa|o regime do fornecedor|o valor|a UF|o IVA-ST|se o produto|o CST|se a compra)|^Confira (a alíquota|a situação|a UF|o ISS|o item|o código de ICMS)/.test(message)?message:
            /RBT12|FS12/i.test(message)?'Confira a receita e a folha dos últimos 12 meses.':
            /enquadramento|operação/i.test(message)?'Revise o enquadramento dos documentos.':'Revise os itens e as regras do lote.';
          notices.add(code+' · Lote '+batch.id.slice(0,8)+' · '+cause);
        }
      }
    }
    return finish();
  }
}
