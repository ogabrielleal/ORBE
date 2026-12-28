import type {FormData} from './department-actions';
import type {Source} from './item-analysis';
export const codeLabels={cfop:'CFOP',ncm:'NCM',cest:'CEST',cst:'CST ICMS',csosn:'CSOSN',serviceCode:'Serviço',
  reformCst:'CST IBS/CBS',taxClass:'cClassTrib',isClass:'cClassTrib IS'};
export type Code=keyof typeof codeLabels;
export const codes=Object.keys(codeLabels) as Code[];
type Rule={legalBasis?:string;sourceUrl?:string;unitOnly?:boolean;code:string;tax:string;match:Record<string,string>;description:string};
export type Guidance={version:number;pack:string;regime:string;rules:Rule[];sources:Source[]};
const words=(s:string)=>new Set(s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .split(/[^a-z0-9]+/).filter(t=>t.length>=3&&!['para','por','com','das','dos','produto','produtos','servico','servicos','venda','compra','saida','entrada','mercadoria'].includes(t)));
const valid:Record<Code,RegExp>={cfop:/^[123567]\d{3}$/,ncm:/^\d{8}$/,cest:/^\d{7}$/,cst:/^\d{2,3}$/,csosn:/^\d{3}$/,
  serviceCode:/^[\d.]{2,15}$/,reformCst:/^\d{3}$/,taxClass:/^\d{6}$/,isClass:/^\d{6}$/};

export function inspectCodes(meta:FormData,service:boolean,reform:boolean){
  const issues:string[]=[];
  if(!String(meta.operation??'').trim())issues.push('Natureza da operação ausente');
  for(const k of codes)if(meta[k]&&!valid[k].test(String(meta[k])))issues.push(codeLabels[k]+' inválido');
  if(service&&!meta.serviceCode)issues.push('Código do serviço ausente');
  if(!service){
    if(!meta.cfop)issues.push('CFOP ausente');
    if(!meta.ncm)issues.push('NCM ausente');
    if(!meta.cst&&!meta.csosn)issues.push('CST ou CSOSN ausente');
    if(meta.cst&&meta.csosn)issues.push('Confira CST e CSOSN simultâneos');
  }
  if(reform&&(!meta.taxClass||!meta.reformCst))issues.push('Confira a classificação de IBS/CBS');
  if(meta.taxClass&&meta.reformCst&&!String(meta.taxClass).startsWith(String(meta.reformCst)))issues.push('CST IBS/CBS incompatível com cClassTrib');
  return issues;
}

// Local nearest-neighbour search. A text score alone never supplies a tax code.
export function guideItem(description:string,meta:FormData,service:boolean,guide?:Guidance){
  const terms=words(description);
  if(!guide?.sources.length||!terms.size)return [];
  const candidates=guide.rules.flatMap(rule=>{
    if(rule.sourceUrl&&!guide.sources.some(ref=>ref.url===rule.sourceUrl))return [];
    const tokens=words(rule.description);
    const common=[...tokens].filter(t=>terms.has(t));
    const score=common.length/Math.sqrt(tokens.size*terms.size);
    if(!common.length||score<0.6||(common.length===1&&(terms.size>1||tokens.size>1||common[0]!.length<5)))return [];
    const changes:Partial<Record<Code,string>>={};
    for(const [name,value] of Object.entries(rule.match)){
      const key=name==='taxClass'&&rule.tax==='IS'?'isClass':name;
      if(!Object.hasOwn(codeLabels,key)){
        if((key==='regimeCode'?guide.regime:meta[key])!==value)return [];
        continue;
      }
      const field=key as Code;
      if((service&&['ncm','cfop','cest','cst','csosn'].includes(key))||(!service&&field==='serviceCode')||
        (field==='cst'&&meta.csosn)||(field==='csosn'&&meta.cst)||!valid[field].test(value))return [];
      if(meta[field]!==value)changes[field]=value;
    }
    const merged={...meta,...changes};
    if(merged.reformCst&&merged.taxClass&&!String(merged.taxClass).startsWith(String(merged.reformCst)))return [];
    return [{rule,score,common,changes}];
  });
  // A conflicting candidate, including one matching current values, requires human review.
  return candidates.filter(c=>Object.keys(c.changes).length&&
    !candidates.some(other=>other!==c&&(other.rule.tax===c.rule.tax||
      Object.entries(c.changes).some(([key,value])=>{
        if((key==='taxClass'&&other.rule.tax==='IS')||(key==='isClass'&&other.rule.tax!=='IS'))return false;
        const field=key==='isClass'?'taxClass':key;
        return other.rule.match[field]&&other.rule.match[field]!==value;
      })))).sort((a,b)=>b.score-a.score);
}
