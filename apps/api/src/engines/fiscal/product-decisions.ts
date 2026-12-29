import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import {z} from 'zod';
import type {TenantDatabaseService} from '../../database/tenant-database.service.js';
import {documentItems} from './document-review.js';
import {conditionKey,productScope,rowCodes,type Decision} from './product-memory.js';
import type {Analysis} from './sieg-analysis.js';

type Db=Pick<TenantDatabaseService,'query'>;
export const rememberInput=z.array(z.number().int().min(1).max(990)).max(990);
export const decisionReview=z.object({decision:z.enum(['approved','rejected']),note:z.string().trim().max(1000).optional()}).strict();
export const decisionEnd=z.object({reason:z.string().trim().min(5).max(1000)}).strict();

export async function activeDecisions(db:Db,tenant:string,establishment:string){
  const r=await db.query<Decision>(`SELECT id,product_key AS product,conditions,before_codes AS before,codes,alerts,basis,
      coalesce(source_url,'') AS "sourceUrl",valid_from::text AS "validFrom",valid_to::text AS "validTo",
      (reviewed_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS "approvedAt"
    FROM tax.product_decisions WHERE tenant_id=$1 AND establishment_id=$2 AND status='active' ORDER BY id`,[tenant,establishment]);
  return r.rows;
}

export async function listDecisions(db:Db,tenant:string,establishment:string,user:string){
  const r=await db.query(`SELECT p.id,p.description,p.conditions,p.before_codes AS before,p.codes,p.alerts,p.basis,p.source_url AS "sourceUrl",
      p.valid_from::text AS "validFrom",p.valid_to::text AS "validTo",p.status,p.created_at AS "createdAt",p.reviewed_at AS "reviewedAt",
      p.review_note AS "reviewNote",p.end_reason AS "endReason",p.created_by=$3 AS mine,d.document_number AS number,d.document_type AS model
    FROM tax.product_decisions p JOIN tax.fiscal_documents d ON d.tenant_id=p.tenant_id AND d.id=p.fiscal_document_id
    WHERE p.tenant_id=$1 AND p.establishment_id=$2
    ORDER BY array_position(ARRAY['pending','active']::text[],p.status) NULLS LAST,p.created_at DESC,p.id LIMIT 500`,[tenant,establishment,user]);
  return r.rows;
}

type Source={id:string;establishmentId:string;model:string;key:string;day:string;gross:string;before:unknown;after:unknown;
  analysis:Analysis;final:Analysis;reasons:Record<string,string>;message?:string};
// Runs in the transaction of the review: the note and its proposals are saved together or not at all.
export async function proposeDecisions(db:Db,tenant:string,user:string,indexes:number[],doc:Source){
  const before=documentItems(doc.before,doc.gross).items,after=documentItems(doc.after,doc.gross).items;
  let created=0,existing=0;
  for(const index of new Set(indexes)){
    const row=before[index-1],final=after[index-1],item=doc.analysis.items[index-1],check=doc.final.items[index-1];
    if(!row||!final||!item||!check)throw new BadRequestException('Item '+index+' não existe na nota.');
    const scope=productScope(row,doc.model,doc.analysis.regime,doc.key);
    if(!scope)throw new BadRequestException('Item '+index+' · para lembrar a decisão, a nota precisa de descrição, código ou GTIN do produto, natureza da operação e regime da empresa.');
    const codes=rowCodes(final);
    if(!Object.keys(codes).length)throw new BadRequestException('Item '+index+' sem códigos para lembrar.');
    const error=check.checks.find(c=>c.level==='error');
    if(error)throw new ConflictException('Item '+index+' · corrija antes de lembrar a decisão. '+error.text);
    const approved=item.evidence.find(hit=>!hit.memory&&hit.legalBasis&&!item.ambiguous);
    const basis=(doc.reasons[String(index)]||doc.message||approved?.legalBasis||'').trim();
    if(basis.length<10)throw new BadRequestException('Item '+index+' · informe o motivo e a base legal da decisão que será lembrada.');
    const sourceUrl=approved?.sourceUrl?.startsWith('https://')?approved.sourceUrl:null;
    const original=rowCodes(row),condition=conditionKey(scope.conditions,original);
    const validTo=doc.day.slice(0,4)+'-12-31';
    const active=await db.query(`SELECT 1 FROM tax.product_decisions WHERE tenant_id=$1 AND establishment_id=$2 AND product_key=$3
      AND condition_key=$4 AND valid_to=$5 AND status='active' AND codes=$6::jsonb`,
      [tenant,doc.establishmentId,scope.product,condition,validTo,JSON.stringify(codes)]);
    if(active.rowCount){existing++;continue;}
    const saved=await db.query(`INSERT INTO tax.product_decisions(tenant_id,establishment_id,fiscal_document_id,item_index,product_key,condition_key,
        description,conditions,before_codes,codes,alerts,basis,source_url,valid_from,valid_to,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::text[],$12,$13,$14,$15,$16) ON CONFLICT DO NOTHING RETURNING id`,
      [tenant,doc.establishmentId,doc.id,index,scope.product,condition,row.description,JSON.stringify(scope.conditions),JSON.stringify(original),
        JSON.stringify(codes),[...new Set(check.checks.map(c=>c.rule))],basis.slice(0,1000),sourceUrl,doc.day.slice(0,7)+'-01',validTo,user]);
    if(saved.rowCount)created++;else existing++;
  }
  return {created,existing};
}

async function locked(db:Db,tenant:string,id:string){
  if(!z.string().uuid().safeParse(id).success)throw new BadRequestException('Decisão inválida.');
  const r=await db.query(`SELECT * FROM tax.product_decisions WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[tenant,id]);
  if(!r.rowCount)throw new NotFoundException('Decisão não encontrada.');
  return r.rows[0]!;
}
export async function reviewDecision(db:Db,tenant:string,user:string,id:string,body:unknown){
  const input=decisionReview.safeParse(body);
  if(!input.success)throw new BadRequestException('Escolha aprovar ou rejeitar a decisão.');
  const row=await locked(db,tenant,id);
  const {decision,note}=input.data;
  if(row.status!=='pending')throw new ConflictException('Esta decisão já foi analisada.');
  if(decision==='rejected'&&!note)throw new BadRequestException('Informe o motivo da rejeição.');
  if(decision==='approved'){
    if(row.created_by===user)throw new ForbiddenException('Outra pessoa precisa aprovar a decisão que você registrou.');
    await db.query(`UPDATE tax.product_decisions SET status='replaced',ended_by=$6,ended_at=now(),end_reason='Substituída por nova decisão aprovada'
      WHERE tenant_id=$1 AND establishment_id=$2 AND product_key=$3 AND condition_key=$4 AND valid_to=$5 AND status='active'`,
      [tenant,row.establishment_id,row.product_key,row.condition_key,row.valid_to,user]);
  }
  const status=decision==='approved'?'active':'rejected';
  await db.query(`UPDATE tax.product_decisions SET status=$3,reviewed_by=$4,reviewed_at=now(),review_note=$5 WHERE tenant_id=$1 AND id=$2`,
    [tenant,id,status,user,note||null]);
  return {id,status};
}
export async function endDecision(db:Db,tenant:string,user:string,id:string,body:unknown){
  const input=decisionEnd.safeParse(body);
  if(!input.success)throw new BadRequestException('Informe o motivo para deixar de usar a decisão.');
  if((await locked(db,tenant,id)).status!=='active')throw new ConflictException('Só uma decisão aprovada pode ser encerrada.');
  await db.query(`UPDATE tax.product_decisions SET status='revoked',ended_by=$3,ended_at=now(),end_reason=$4 WHERE tenant_id=$1 AND id=$2`,
    [tenant,id,user,input.data.reason]);
  return {id,status:'revoked'};
}
