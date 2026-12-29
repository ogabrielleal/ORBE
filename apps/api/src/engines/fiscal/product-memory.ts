import {sha256} from '../canonical.js';
import {sameText} from './abbreviations.js';
import {validGtin} from './code-rules.js';
import type {formats} from './code-corrections.js';
import type {documentItems} from './document-review.js';

type Row=ReturnType<typeof documentItems>['items'][number];
type Code=keyof typeof formats;
export type Codes=Partial<Record<Code,string>>;
const fields:Code[]=['ncm','cfop','cest','cst','csosn','serviceCode','taxClass','reformCst','isClass'];
const labels={model:'modelo do documento',description:'descrição',operation:'natureza da operação',regime:'regime',
  origin:'UF de origem',destination:'UF de destino'};
export type Conditions=Record<keyof typeof labels,string>;
export type Decision={id:string;product:string;conditions:Conditions;before:Codes;codes:Codes;alerts:string[];
  basis:string;sourceUrl:string;validFrom:string;validTo:string;approvedAt:string};

export function rowCodes(row:Row):Codes{
  return Object.fromEntries(fields.map(k=>[k,k==='cst'?row.icmsCst:row[k]]).filter(([,v])=>v));
}
const same=(a:Codes,b:Codes)=>fields.every(k=>(a[k]??'')===(b[k]??''));

// The supplier owns the product code of a purchase, so its registration (from the access key) is part of the identity.
// Only a hash is stored. The product alone never selects a decision: every condition must match as well.
export function productScope(row:Row,model:string,regime:string|null|undefined,documentKey:string){
  const gtin=validGtin(row.gtin)?row.gtin:'';
  const supplier=/^\d{44}$/.test(documentKey)?documentKey.slice(6,20):'';
  const description=sameText(row.description);
  if(!regime||!description||!row.operation||(!gtin&&!row.sku)||!['SAIDA','ENTRADA'].includes(row.direction)||(row.direction==='ENTRADA'&&!supplier))return undefined;
  const conditions:Conditions={model,description,operation:sameText(row.operation),regime,origin:row.origin,destination:row.destination};
  return {product:sha256({direction:row.direction,supplier:row.direction==='ENTRADA'?supplier:'',item:gtin?'gtin:'+gtin:'sku:'+row.sku}),conditions};
}
export const conditionKey=(conditions:Conditions,before:Codes)=>sha256({conditions,before});

export function recall(decisions:Decision[],row:Row,model:string,regime:string|null|undefined,day:string,documentKey:string){
  const scope=decisions.length?productScope(row,model,regime,documentKey):undefined;
  const saved=scope?decisions.filter(d=>d.product===scope.product):[];
  if(!scope||!saved.length)return {};
  const now=rowCodes(row);
  const compared=saved.map(decision=>{
    const changed:string[]=Object.entries(labels).filter(([k])=>decision.conditions[k as keyof Conditions]!==scope.conditions[k as keyof Conditions]).map(([,name])=>name);
    if(!same(now,decision.before)&&!same(now,decision.codes))changed.push('códigos informados na nota');
    if(day<decision.validFrom||day>decision.validTo)changed.push('vigência da decisão');
    return {decision,changed};
  }).sort((a,b)=>a.changed.length-b.changed.length);
  const {decision,changed}=compared[0]!;
  if(compared.some(c=>!c.changed.length&&!same(c.decision.codes,decision.codes)))return {changed:['há decisões concorrentes para os mesmos dados']};
  return changed.length?{changed}:{decision};
}
