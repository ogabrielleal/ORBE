import { BadRequestException, Body, ConflictException, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { EnginesService } from './engines.service.js';
import { calculateFiscal, type FiscalInput } from './fiscal/fiscal.engine.js';
import { batchItems, type BatchDocument } from './fiscal/batch-items.js';

const money=z.string().regex(/^\d{1,16}$/).optional();
const selection=z.object({
  competence:z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
  establishmentId:z.string().uuid().optional(), rbt12Cents:money, fs12Cents:money
}).strict();
type Company={id:string;name:string;cnpj:string};
type TaxRow={batch:string|null;code:string|null;status:string;tax:string;credits:string;base:string|null};
type Batch={id:string;status:string;count:number;docs:BatchDocument[]};
type Settings={fiscalPack?:string;regimeCode?:string;jurisdictionType?:FiscalInput['jurisdiction']['type'];jurisdictionCode?:string};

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
      `SELECT id,legal_name AS name,cnpj FROM core.establishments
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
        count(*) FILTER(WHERE status IN ('draft','requires_review','approved'))::int AS pending,
        EXISTS(SELECT 1 FROM accounting.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3) AS closed
      FROM accounting.journal_entries WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,args);
    const accounts=await this.db.query(`SELECT l.account_code AS code,c.account_name AS name,
        sum(l.debit_cents)::text AS debit,sum(l.credit_cents)::text AS credit
      FROM accounting.journal_entries e JOIN accounting.journal_lines l ON l.tenant_id=e.tenant_id AND l.journal_entry_id=e.id
      LEFT JOIN accounting.chart_of_accounts c ON c.tenant_id=l.tenant_id AND c.account_code=l.account_code
      WHERE e.tenant_id=$1 AND e.establishment_id=$2 AND e.competence=$3 AND e.status='posted'
      GROUP BY 1,2 ORDER BY sum(l.debit_cents+l.credit_cents) DESC,1`,args);
    return {...header,accounting:{...totals.rows[0],accounts:accounts.rows}};
  }

  @Get('payroll')
  @RequireFeatures('department.payroll')
  @RequirePermissions('payroll.run.read')
  async payroll(@Query() query:unknown){
    const {header,args}=await this.context(query);
    if(!header.company)return header;
    const runs=await this.db.query(`SELECT p.payroll_code AS employer,r.run_type AS type,r.status,
        r.total_gross_cents::text AS gross,r.total_deductions_cents::text AS deductions,r.total_net_cents::text AS net,
        x.result_payload->>'totalEmployerChargesCents' AS charges,
        (SELECT count(*)::int FROM payroll.run_items i WHERE i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id) AS people
      FROM payroll.runs r JOIN payroll.employers p ON p.tenant_id=r.tenant_id AND p.id=r.employer_id
      JOIN engine.executions x ON x.tenant_id=r.tenant_id AND x.id=r.execution_id
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND r.competence=$3 AND r.status<>'cancelled'
      ORDER BY (r.run_type='MONTHLY') DESC,p.payroll_code,r.run_type,r.id`,args);
    return {...header,runs:runs.rows};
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
    const saved=await this.db.query<TaxRow>(`SELECT a.document_batch_id AS batch,x.result_payload->>'taxCode' AS code,
        a.status,a.total_tax_cents::text AS tax,coalesce(x.result_payload->>'totalCreditsCents','0') AS credits,
        (SELECT sum((item->>'baseCents')::numeric)::text FROM jsonb_array_elements(x.result_payload->'lines') item) AS base
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status<>'cancelled'
      ORDER BY a.id`,args);
    const batches=await this.db.query<Batch>(`SELECT b.id,b.status,b.received_count AS count,
        coalesce(jsonb_agg(jsonb_build_object('id',d.id,'status',d.status,'gross',d.gross_amount_cents::text,
          'payload',CASE WHEN b.status='validated' AND NOT $4::boolean THEN d.normalized_payload END)
          ORDER BY d.document_key,d.id) FILTER(WHERE g.id IS NOT NULL),'[]'::jsonb) AS docs
      FROM tax.fiscal_document_batches b LEFT JOIN tax.fiscal_documents d
        ON d.tenant_id=b.tenant_id AND d.establishment_id=b.establishment_id AND d.competence=b.competence AND d.batch_id=b.id
      LEFT JOIN docs.documents g ON g.tenant_id=d.tenant_id AND g.id=d.source_document_id
        AND g.status='active' AND g.scan_status='clean' AND lower(g.sha256)=lower(d.content_hash)
      WHERE b.tenant_id=$1 AND b.establishment_id=$2 AND b.competence=$3 GROUP BY b.id,b.status,b.received_count ORDER BY b.id`,[...args,closed]);
    const valid=batches.rows.filter(b=>b.status==='validated' && b.docs.length===Number(b.count) && b.docs.every(d=>d.status==='validated'));
    const notices=new Set<string>();
    const fiscal={
      closed,regime:regimeCode,pack:fiscalPack,jurisdictionType,jurisdictionCode,version:null as number|null,
      batches:batches.rows.length,validated:valid.length,documents:valid.reduce((n,b)=>n+b.docs.length,0),
      gross:valid.flatMap(b=>b.docs).reduce((n,d)=>n+BigInt(d.gross),0n).toString(),
      taxes:saved.rows,needsRevenue:false,needsPayroll:false
    };
    const finish=()=>({...header,fiscal:{...fiscal,notices:[...notices]}});
    if(batches.rows.length!==valid.length)notices.add('Há lotes fora da prévia. Confira a validação dos documentos e a origem no GED.');
    if(closed)return finish();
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
    if(!valid.length)return finish();
    const codes=new Set(pack.rules.map(r=>r.taxCode));
    for(const code of codes){
      if(!code){notices.add('Há regras sem código de tributo. Confira o pacote para automatizar o cálculo.');continue;}
      const existing=saved.rows.filter(t=>t.status!=='preview' && (t.code===code || !t.code));
      if(existing.some(t=>!t.batch)){
        notices.add(code+' tem apuração sem vínculo de lote. Concilie os documentos antes de somar novas prévias.');
        continue;
      }
      const pending=valid.filter(b=>!existing.some(t=>t.batch===b.id));
      if(!pending.length)continue;
      let rules;
      try{rules=this.engine.batchRules(pack,code);}
      catch(e){
        if(!(e instanceof BadRequestException))throw e;
        notices.add(code+' exige apuração consolidada ou preenchimento manual.');
        continue;
      }
      fiscal.needsRevenue ||= rules.some(r=>r.method==='SIMPLES_PROGRESSIVE');
      fiscal.needsPayroll ||= rules.some(r=>r.method==='SIMPLES_PROGRESSIVE' && r.factorR);
      for(const batch of pending){
        try{
          const items=batchItems(batch.docs,input);
          const result=calculateFiscal({competence:input.competence,regimeCode,jurisdiction:{type:jurisdictionType,code:jurisdictionCode},items},{...pack,rules});
          fiscal.taxes.push({batch:batch.id,code,status:'preview',tax:result.totalTaxCents,credits:result.totalCreditsCents,
            base:result.lines.reduce((n,l)=>n+BigInt(l.baseCents),0n).toString()});
        }catch(e){
          const message=e instanceof Error?e.message:'';
          const cause=/RBT12|FS12/i.test(message)?'Confira a receita e a folha dos últimos 12 meses.':
            /enquadramento|operação/i.test(message)?'Revise o enquadramento dos documentos.':'Revise os itens e as regras do lote.';
          notices.add(code+' · Lote '+batch.id.slice(0,8)+' · '+cause);
        }
      }
    }
    return finish();
  }
}
