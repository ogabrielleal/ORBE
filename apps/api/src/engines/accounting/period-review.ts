import { BadRequestException, ConflictException } from '@nestjs/common';
import type { TenantDatabaseService } from '../../database/tenant-database.service.js';
import { sha256 } from '../canonical.js';
import { isRealIsoDate, toBigIntCents } from '../money.js';
import { buildFinancialStatement, calculateTrialBalance, reconcileExact, statementCoverage, type StatementMappingLine, type TrialBalanceLine } from './accounting.engine.js';

type Period = { establishmentId:string; competence:string };
export type StatementInput = Period & {
  statementType:'BALANCE_SHEET'|'INCOME_STATEMENT'|'CASH_FLOW';
  periodStart?:string;
  mapping:StatementMappingLine[];
  workItemId?:string;
};
type Movement={id:string;amountCents:string|number;date:string;reference?:string};
export type ReconciliationInput=Period & {
  accountCode:string; bank:Movement[]; dateToleranceDays?:number; workItemId?:string;
  replacesExecutionId?:string; reason?:string;
};
type Line=TrialBalanceLine & {id:string;date:string;reference:string|null;entry:string};
type StatementRecord={
  id:string;status:string;input:StatementInput;
  result:ReturnType<typeof buildFinancialStatement> & {ledgerVersion?:string;warnings?:string[]};
  closed:boolean;
};

export async function ledgerLines(db:TenantDatabaseService,period:Period,from:string|null,codes:string[]|null){
  const rows=await db.query<Line>(`SELECT l.id,l.account_code AS "accountCode",c.normal_side AS "normalSide",
    l.debit_cents::text AS "debitCents",l.credit_cents::text AS "creditCents",
    j.entry_date::text AS date,j.entry_number AS entry,l.document_reference AS reference
    FROM accounting.journal_entries j
    JOIN accounting.journal_lines l ON l.tenant_id=j.tenant_id AND l.journal_entry_id=j.id
    JOIN accounting.chart_of_accounts c ON c.tenant_id=l.tenant_id AND c.account_code=l.account_code
    WHERE j.tenant_id=$1 AND j.establishment_id=$2 AND j.competence<=$3 AND ($4::text IS NULL OR j.competence>=$4)
      AND j.status='posted' AND ($5::text[] IS NULL OR l.account_code=ANY($5::text[]))
    ORDER BY j.entry_date,j.id,l.line_number,l.id`,
    [db.currentTenantId(),period.establishmentId,period.competence,from,codes]);
  return rows.rows;
}

export async function statementSnapshot(db:TenantDatabaseService,input:StatementInput){
  if(!Array.isArray(input.mapping)||!['BALANCE_SHEET','INCOME_STATEMENT','CASH_FLOW'].includes(input.statementType))
    throw new BadRequestException('Confira o tipo e o mapeamento da demonstração.');
  if(input.mapping.some(line=>!line||typeof line!=='object'))
    throw new BadRequestException('Confira as linhas do mapeamento.');
  const codes=input.mapping.flatMap(l=>l.lineType==='DETAIL'?l.accountCodes??[]:[]);
  const start=input.periodStart==='INCEPTION'?null:input.periodStart??null;
  const posted=await ledgerLines(db,input,start,null);
  const trial=calculateTrialBalance(posted);
  if(!trial.balanced)throw new ConflictException('O razão do período está desequilibrado. Confira os lançamentos.');
  const mapped=new Set(codes);
  const lines=posted.filter(line=>mapped.has(line.accountCode));
  // Read apart from the ledger lines: a new column there would change every stored ledgerVersion.
  const types=!trial.accounts.length?{rows:[]}:await db.query<{code:string;type:string}>(`SELECT account_code AS code,account_type AS type
    FROM accounting.chart_of_accounts WHERE tenant_id=$1 AND account_code=ANY($2::text[])`,
    [db.currentTenantId(),trial.accounts.map(a=>a.accountCode)]);
  const typeOf=new Map(types.rows.map(r=>[r.code,r.type]));
  const coverage=statementCoverage(input.statementType,
    trial.accounts.map(a=>({...a,accountType:typeOf.get(a.accountCode)??''})),mapped);
  // Preserve versions of complete statements. Unmapped balances also affect the review.
  const ledgerVersion=sha256({lines,mapping:input.mapping,start,
    ...(coverage.unmappedAccounts.length?{unmappedAccounts:coverage.unmappedAccounts}:{})});
  try{
    const result=buildFinancialStatement({statementType:input.statementType,competence:input.competence,
      mapping:input.mapping,balances:trial.accounts.map(a=>({accountCode:a.accountCode,balanceCents:a.balanceCents}))});
    return {...result,...coverage,ledgerVersion,periodStart:start??'INCEPTION'};
  }catch(error){throw new BadRequestException((error as Error).message);}
}

export async function statementReviews(db:TenantDatabaseService,period:Period){
  const records=await db.query<StatementRecord>(`SELECT x.id,x.status,x.input_payload AS input,x.result_payload AS result,
    EXISTS(SELECT 1 FROM accounting.period_closures pc WHERE pc.tenant_id=x.tenant_id AND pc.establishment_id=$2 AND pc.competence=x.competence) AS closed
    FROM engine.executions x WHERE x.tenant_id=$1 AND x.competence=$3 AND x.department_code='ACCOUNTING'
      AND x.status IN ('approved','requires_review') AND lower(x.input_payload->>'establishmentId')=$2::uuid::text
      AND x.result_payload->>'statementType' IN ('INCOME_STATEMENT','BALANCE_SHEET','CASH_FLOW')
      AND NOT EXISTS (
        SELECT 1 FROM engine.executions newer WHERE newer.tenant_id=x.tenant_id AND newer.department_code='ACCOUNTING'
          AND newer.status='approved' AND newer.competence=x.competence
          AND newer.result_payload->>'statementType'=x.result_payload->>'statementType'
          AND newer.result_payload->'replacesExecutionIds' ? x.id::text
      )
    ORDER BY x.created_at DESC,x.id DESC`,[db.currentTenantId(),period.establishmentId,period.competence]);
  const reviews=[];
  for(const row of records.rows){
    const {input,result}=row;
    const current=row.closed?result:await statementSnapshot(db,input);
    const stale=!row.closed && (!result.ledgerVersion || result.ledgerVersion!==current.ledgerVersion);
    reviews.push({id:row.id,status:row.status,type:input.statementType,start:input.periodStart,
      mapping:input.mapping,lines:result.rows,total:result.totalCents,stale,warnings:current.warnings??[],
      difference:String(BigInt(current.totalCents)-BigInt(result.totalCents))});
  }
  return reviews;
}

export async function reconciliationSnapshot(db:TenantDatabaseService,input:ReconciliationInput){
  if(typeof input.accountCode!=='string'||!input.accountCode.trim()||'ledger' in input)
    throw new BadRequestException('Selecione a conta. O razão deve vir dos lançamentos postados no ORBE.');
  if(!Array.isArray(input.bank)||!input.bank.length||input.bank.some(m=>!m||typeof m.id!=='string'||!m.id.trim()||
    typeof m.date!=='string'||!isRealIsoDate(m.date)||m.date.slice(0,7)!==input.competence))
    throw new BadRequestException('Identifique os movimentos do extrato e use datas da competência.');
  const lines=await ledgerLines(db,input,input.competence,[input.accountCode]);
  if(!lines.length)throw new ConflictException('Não há lançamentos postados para a conta e competência escolhidas.');
  const ledger=lines.map(l=>({id:l.id,date:l.date,entry:l.entry,reference:l.reference??'',
    amountCents:String(BigInt(l.debitCents)-BigInt(l.creditCents))}));
  try{
    const bank=input.bank.map(m=>({...m,id:m.id.trim()}));
    const result=reconcileExact({bank,ledger,dateToleranceDays:input.dateToleranceDays});
    const total=(rows:Movement[])=>rows.reduce((n,r)=>n+toBigIntCents(r.amountCents),0n);
    const bankTotal=total(bank),ledgerTotal=total(ledger);
    return {...result,ledger,ledgerVersion:sha256(lines),bankTotalCents:String(bankTotal),
      ledgerTotalCents:String(ledgerTotal),differenceCents:String(bankTotal-ledgerTotal)};
  }catch(error){throw new BadRequestException((error as Error).message);}
}

export async function reconciliationReviews(db:TenantDatabaseService,period:Period,history=false){
  const records=await db.query<{id:string;status:string;account:string|null;version:string|null;
    outcome:string;previous:string|null;reason:string|null;difference:string|null}>(`
    SELECT x.id,x.status,x.input_payload->>'accountCode' AS account,x.result_payload->>'ledgerVersion' AS version,
      x.result_payload->>'status' AS outcome,x.input_payload->>'replacesExecutionId' AS previous,
      x.input_payload->>'reason' AS reason,x.result_payload->>'differenceCents' AS difference
    FROM accounting.reconciliation_runs r JOIN engine.executions x ON x.tenant_id=r.tenant_id AND x.id=r.execution_id
    WHERE r.tenant_id=$1 AND r.establishment_id=$2 AND r.competence=$3
      ORDER BY x.created_at DESC,x.id DESC`,
    [db.currentTenantId(),period.establishmentId,period.competence]);
  const reviews=[];
  for(const {version,...r} of records.rows){
    const replaced=records.rows.some(next=>next.previous===r.id);
    if(!history&&(replaced||!['requires_review','approved'].includes(r.status)))continue;
    const stale=!replaced&&r.status!=='superseded'&&(!version||!r.account||
      version!==sha256(await ledgerLines(db,period,period.competence,[r.account])));
    reviews.push({...r,status:replaced?'superseded':r.status,stale});
  }
  return reviews;
}

export async function pendingSources(db:TenantDatabaseService,period:Period){
  const result=await db.query<{fiscal:boolean;payroll:boolean}>(`SELECT
    (NOT EXISTS(SELECT 1 FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3)
      AND (EXISTS(SELECT 1 FROM tax.assessments WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status<>'cancelled')
        OR EXISTS(SELECT 1 FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status<>'rejected')
        OR EXISTS(SELECT 1 FROM tax.obligations WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status<>'cancelled'))) AS fiscal,
    EXISTS(SELECT 1 FROM payroll.employers e WHERE e.tenant_id=$1 AND e.establishment_id=$2
      AND NOT EXISTS(SELECT 1 FROM payroll.period_closures pc WHERE pc.tenant_id=e.tenant_id AND pc.employer_id=e.id AND pc.competence=$3)
      AND (EXISTS(SELECT 1 FROM payroll.runs r WHERE r.tenant_id=e.tenant_id AND r.employer_id=e.id AND r.competence=$3 AND r.status<>'cancelled')
        -- Same people the payroll close demands: an employee without any run must not go unnoticed.
        OR EXISTS(SELECT 1 FROM payroll.employees emp WHERE emp.tenant_id=e.tenant_id AND emp.employer_id=e.id
          AND emp.admission_date<(($3||'-01')::date+interval '1 month') AND (emp.termination_date IS NULL OR emp.termination_date>=($3||'-01')::date))
        OR EXISTS(SELECT 1 FROM payroll.employees emp JOIN payroll.leave_periods l ON l.tenant_id=emp.tenant_id AND l.employee_id=emp.id
          WHERE emp.tenant_id=e.tenant_id AND emp.employer_id=e.id AND l.status IN ('requested','approved')
            AND l.starts_on < (($3||'-01')::date+interval '1 month') AND l.ends_on>=($3||'-01')::date)
        OR EXISTS(SELECT 1 FROM payroll.employees emp JOIN payroll.time_entries t ON t.tenant_id=emp.tenant_id AND t.employee_id=emp.id
          WHERE emp.tenant_id=e.tenant_id AND emp.employer_id=e.id AND t.status<>'rejected' AND to_char(t.work_date,'YYYY-MM')=$3))) AS payroll`,
    [db.currentTenantId(),period.establishmentId,period.competence]);
  return result.rows[0]!;
}
