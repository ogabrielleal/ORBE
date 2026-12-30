import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { TenantDatabaseService } from '../../database/tenant-database.service.js';
import type { Movement } from './tax-balance.js';

// Bahia, Lei 7.014/1996, art. 12-A, and RICMS, art. 309, II: the partial anticipation that was really paid becomes a credit of ICMS.
// Each payment is an execution of its own: it keeps who registered it, never changes, and can only be superseded.
export const paymentEngine='ORBE-FISCAL-PAGAMENTO-1';
type Db=Pick<TenantDatabaseService,'query'>;
export type AdvanceRow={id:string;competence:string;batch:string|null;dueCents:string;payment:{id:string;paidOn:string;paidCents:string;journal:string|null}|null};
export type PayableAdvance={establishmentId:string;competence:string;status:string;version:string;dueCents:string;paid:boolean};

const day=z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  .refine(v=>{const d=new Date(v+'T00:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;});
const schema=z.object({paidOn:day,paidCents:z.string().regex(/^[1-9]\d{0,14}$/)}).strict();

// Only the partial anticipation of a company in the regular regime. The total one ends the taxation and gives no credit.
const due=`(SELECT coalesce(sum((l->>'taxCents')::numeric),0) FROM jsonb_array_elements(x.result_payload->'lines') l WHERE l#>>'{components,creditable}'='1')`;
const active=`p.tenant_id=a.tenant_id AND p.department_code='FISCAL' AND p.engine_code='${paymentEngine}' AND p.status='calculated' AND p.input_payload->>'assessmentId'=a.id::text`;

/** Journal type of the credit. The link lives in the journal itself, whose source_reference is the payment. */
export const creditJournal='ADVANCE_CREDIT';
/** Journal of a payment, unless a posted reversal has already undone it. `id` is the SQL expression of the payment. */
export const journalOf=(tenant:string,id:string)=>`FROM accounting.journal_entries j WHERE j.tenant_id=${tenant} AND j.source_type='${creditJournal}' AND j.source_reference=${id}::text
  AND NOT EXISTS(SELECT 1 FROM accounting.journal_reversals v JOIN accounting.journal_entries back ON back.tenant_id=v.tenant_id AND back.id=v.reversal_entry_id
    WHERE v.tenant_id=j.tenant_id AND v.original_entry_id=j.id AND back.status='posted')`;
/** Payments whose credit is not in the books of the month yet, or only as a journal that nobody posted. Arguments: tenant, establishment and month. */
export const creditSources=`FROM engine.executions p JOIN tax.assessments a ON ${active}
  WHERE p.tenant_id=$1 AND a.establishment_id=$2 AND p.competence=$3 AND a.status IN ('approved','transmitted')`;

/** Credits of the months in which the anticipations were paid. */
export async function advanceMovements(db:Db,args:[tenant:string,establishmentId:string,month:string]):Promise<Movement[]>{
  return (await db.query<Movement>(`SELECT p.competence,'ICMS' AS code,'0' AS debits,sum((p.result_payload->>'creditCents')::numeric)::text AS credits
    FROM tax.assessments a JOIN engine.executions p ON ${active}
    WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND p.competence<=$3 AND a.status IN ('approved','transmitted') GROUP BY 1`,args)).rows;
}

/** What to show in the month: anticipations not paid yet, of this month or paid in it. */
export async function listAdvances(db:Db,args:[tenant:string,establishmentId:string,month:string]):Promise<AdvanceRow[]>{
  return (await db.query<AdvanceRow>(`SELECT * FROM (SELECT a.id,a.competence,a.document_batch_id AS batch,${due}::text AS "dueCents",
      (SELECT jsonb_build_object('id',p.id,'paidOn',p.input_payload->>'paidOn','paidCents',p.result_payload->>'creditCents','journal',(SELECT j.status ${journalOf('p.tenant_id','p.id')} LIMIT 1)) FROM engine.executions p WHERE ${active}) AS payment
    FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
    WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence<=$3 AND a.status IN ('approved','transmitted') AND x.result_payload->>'taxCode'='ANTECIPACAO') r
    WHERE r."dueCents"<>'0' AND (r.competence=$3 OR r.payment IS NULL OR left(r.payment->>'paidOn',7)=$3) ORDER BY r.competence,r.id`,args)).rows;
}

export async function findAdvance(db:Db,tenant:string,id:string):Promise<PayableAdvance>{
  const row=(await db.query<PayableAdvance>(`SELECT a.establishment_id AS "establishmentId",a.competence,a.status,x.rule_version_id AS version,
      CASE WHEN x.result_payload->>'taxCode'='ANTECIPACAO' THEN ${due} ELSE 0 END::text AS "dueCents",
      EXISTS(SELECT 1 FROM engine.executions p WHERE ${active}) AS paid
    FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id WHERE a.tenant_id=$1 AND a.id=$2`,[tenant,id])).rows[0];
  if(!row)throw new NotFoundException('Apuração não encontrada.');
  return row;
}

/** The credit is what was paid, without interest or fine, and never more than what was assessed. */
export function checkPayment(advance:PayableAdvance,body:unknown,today:string){
  const parsed=schema.safeParse(body);
  if(!parsed.success)throw new BadRequestException('Informe a data e o valor pago, em centavos.');
  const {paidOn,paidCents}=parsed.data;
  if(!['approved','transmitted'].includes(advance.status))throw new ConflictException('Aprove a apuração da antecipação antes de registrar o pagamento.');
  if(advance.dueCents==='0')throw new ConflictException('Esta apuração não tem antecipação parcial que vire crédito.');
  if(advance.paid)throw new ConflictException('O pagamento desta apuração já foi registrado. Desfaça o registro para corrigir.');
  if(paidOn>today)throw new BadRequestException('A data do pagamento ainda não chegou.');
  if(paidOn.slice(0,7)<advance.competence)throw new BadRequestException('A data do pagamento é anterior ao mês da compra.');
  if(BigInt(paidCents)>BigInt(advance.dueCents))throw new BadRequestException('O valor passa da antecipação parcial apurada. Informe só o imposto, sem juros nem multa.');
  return {paidOn,paidCents,month:paidOn.slice(0,7)};
}
