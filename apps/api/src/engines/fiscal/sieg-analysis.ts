import {BadRequestException,ConflictException} from '@nestjs/common';
import {z} from 'zod';
import {ncmByName,type productIndex} from './product-reference.js';
import {sha256} from '../canonical.js';
import {classificationRules} from './classification.js';
import {formats} from './code-corrections.js';
import {documentItems} from './document-review.js';
import {compare,describe} from './abbreviations.js';
import {checkCodes} from './code-rules.js';
import {recall,type Decision} from './product-memory.js';

type Code=keyof typeof formats;
type Row=ReturnType<typeof documentItems>['items'][number];
type Hint=ReturnType<typeof classificationRules>[number];
type Context={index?:Awaited<ReturnType<typeof productIndex>>;pack:string;version:number;regime:string;rules:Hint[];memory?:Decision[]};
type Evidence={code:string;tax:string;legalBasis?:string;sourceUrl?:string;description:string;proposed:Partial<Record<Code,string>>;similarity:number;expanded?:string[];memory?:boolean};
const value=(row:Row,k:Code)=>k==='cst'?row.icmsCst:row[k];
const codes=Object.keys(formats) as Code[];

// Supervised nearest neighbours. Only approved, cited examples from the effective pack are labels.
export function siegClassifier(context?:Context){
  const examples=(context?.rules??[]).filter(rule=>rule.legalBasis&&rule.sourceUrl)
    .map(rule=>({rule,words:describe(rule.description)})).filter(e=>e.words.core.size||e.words.extra.size);
  // Any shared word starts with the same letter, also when it is abbreviated.
  const byLetter=new Map<string,Set<number>>();
  for(const [n,{words}] of examples.entries())for(const w of [...words.core,...words.extra]){
    if(!byLetter.has(w[0]!))byLetter.set(w[0]!,new Set());
    byLetter.get(w[0]!)!.add(n);
  }
  const known=(word:string)=>!!context?.index?.words?.at.has(word);
  function classify(row:Row,model:string,day:string,documentKey:string){
    const active=(r?:{start:string;end:string|null})=>r&&r.start<=day&&(!r.end||day<=r.end);
    const words=describe(row.description),indices=new Set<number>();
    for(const term of [...words.core,...words.extra])for(const n of byLetter.get(term[0]!)??[])indices.add(n);
    let candidates:Evidence[]=[...indices].flatMap(n=>{
      const {rule,words:sample}=examples[n]!;
      const hit=compare(words,sample,known);
      if(!hit)return [];
      const proposed:Partial<Record<Code,string>>={};
      for(const [k,v] of Object.entries(rule.match)){
        const field=k==='taxClass'&&rule.tax==='IS'?'isClass':k;
        if(!Object.hasOwn(formats,field)){
          if((field==='regimeCode'?context?.regime:row[field as keyof Row])!==v)return [];
          continue;
        }
        const code=field as Code;
        if(!formats[code].test(v)||code==='ncm'&&v==='00000000'||
          (model==='NFSE'&&['cfop','ncm','cest','csosn','cst'].includes(code))||
          (model!=='NFSE'&&code==='serviceCode')||(model==='CTE'&&['ncm','cest'].includes(code))||
          (code==='csosn'&&row.icmsCst)||(code==='cst'&&row.csosn))return [];
        proposed[code]=v;
      }
      if(!Object.keys(proposed).length)return [];
      if(context?.index){
        if(proposed.ncm&&!active(context.index.ncm.get(proposed.ncm)))return [];
        if(proposed.taxClass){
          const ref=context.index.classes.get(proposed.taxClass);
          if(!ref||!active(ref)||!ref.models.includes(model)||!ref.code.startsWith(proposed.reformCst||row.reformCst))return [];
        }
      }
      const {code,tax,legalBasis,sourceUrl,description}=rule;
      return [{code,tax,legalBasis,sourceUrl,description,proposed,...hit}];
    }).sort((a,b)=>b.similarity-a.similarity);
    const expected:Partial<Record<Code,string>>={};
    const issues:string[]=[];
    let ambiguous=false;
    const {decision,changed}=recall(context?.memory??[],row,model,context?.regime,day,documentKey);
    if(changed)issues.push('Há decisão aprovada para este produto, mas mudou: '+changed.join(', ')+'.');
    if(decision){
      const entry:Evidence={code:decision.id.slice(0,8),tax:'MEMÓRIA',legalBasis:decision.basis,sourceUrl:decision.sourceUrl,
        description:'Decisão aprovada em '+decision.approvedAt.split('-').reverse().join('/'),proposed:decision.codes,similarity:100,memory:true};
      const conflict=candidates.filter(hit=>codes.some(k=>hit.proposed[k]&&hit.proposed[k]!==decision.codes[k]));
      if(candidates.length&&conflict.length===candidates.length){
        ambiguous=true;
        issues.push('A decisão salva diverge do catálogo aprovado. Confira qual está vigente.');
      }
      candidates=ambiguous?[entry,...candidates]:[entry];
    }else if(candidates.some(hit=>hit.expanded?.length))issues.push('Descrição abreviada interpretada ('+[...new Set(candidates.flatMap(hit=>hit.expanded??[]))].join(', ')+'). Confirme o produto.');
    if(!candidates.length&&context?.index&&['NFE','NFCE','CFE'].includes(model)){
      for(const entry of ncmByName(context.index,row.description,day)){
        candidates.push({code:entry.code,tax:'NCM',legalBasis:entry.act+' · NCM '+entry.code,
          sourceUrl:'https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico',
          description:entry.description,proposed:{ncm:entry.code},similarity:100});
      }
      if(candidates.length)issues.push('Referência da tabela NCM sem aprovação da empresa. Confira a descrição completa e justifique.');
    }
    const taxes=new Set<string>();
    for(const hit of candidates){
      if(taxes.has(hit.tax))ambiguous=true;
      taxes.add(hit.tax);
      for(const k of codes)if(hit.proposed[k]){
        if(expected[k]&&expected[k]!==hit.proposed[k])ambiguous=true;
        expected[k]=hit.proposed[k];
      }
    }
    const cst=expected.reformCst||row.reformCst,cls=expected.taxClass||row.taxClass;
    if((cst&&cls&&!cls.startsWith(cst))||(expected.cst&&expected.csosn))ambiguous=true;
    if(!context)issues.push('Sem pacote aprovado para esta competência');
    else if(!candidates.length)issues.push('Sem correspondência segura no catálogo com base legal');
    if(ambiguous)issues.push('Classificações concorrentes. Confira a regra aplicável');
    if(!row.description)issues.push('Descrição ausente');
    if(!row.operation)issues.push('Natureza da operação ausente');
    if(model!=='NFSE'&&!row.cfop&&!expected.cfop)issues.push('CFOP ausente');
    if(model==='NFSE'&&!row.serviceCode&&!expected.serviceCode)issues.push('Código do serviço ausente');
    if(!['NFSE','CTE'].includes(model)){
      if((!row.ncm||row.ncm==='00000000')&&!expected.ncm)issues.push('Confira a NCM');
      if(!row.icmsCst&&!row.csosn&&!expected.cst&&!expected.csosn)issues.push('CST ou CSOSN ausente');
    }
    if((row.taxClass||row.reformCst||expected.taxClass||expected.reformCst)&&(!cls||!cst||(row.reformBase===null&&!row.cbsSimples)))
      issues.push('Confira o enquadramento e a base de IBS/CBS');
    if(row.direction==='ENTRADA'&&/^[567]/.test(expected.cfop||row.cfop))issues.push('Confira o CFOP de entrada do adquirente');
    for(const k of codes)if(value(row,k)&&!formats[k].test(value(row,k))&&!expected[k])issues.push('Formato inválido em '+k);
    const merged=ambiguous?row:{...row,...expected,icmsCst:expected.cst||row.icmsCst};
    const checks=checkCodes(merged,{model,day,regime:context?.regime,index:context?.index});
    // An approved decision already answered the alerts that existed when it was made. Errors and new alerts still stop it.
    for(const check of checks)if(check.level==='error'||!decision?.alerts.includes(check.rule))issues.push(check.text);
    const changes=ambiguous?[]:codes.flatMap(field=>{
      const before=value(row,field),after=expected[field];
      return after&&before!==after?[{index:row.index,field,before,after}]:[];
    });
    return {index:row.index,issues,changes,ambiguous,evidence:candidates.slice(0,6),checks};
  }
  return (model:string,payload:unknown,gross:string,day:string,documentKey:string)=>{
    const rows=documentItems(payload,gross).items;
    const items=rows.map(row=>classify(row,model,day,documentKey));
    const summary={pack:context?.pack??null,version:context?.version??null,regime:context?.regime??null,items};
    return {...summary,key:sha256({model,day,documentKey,rows,summary})};
  };
}

export type Analysis=ReturnType<ReturnType<typeof siegClassifier>>;
export function currentReview(review:Analysis|undefined,pack:string,version:number,regime:string){
  return review?.pack===pack&&review.version===version&&review.regime===regime;
}
const decision=z.object({key:z.string(),reasons:z.record(z.string(),z.string().trim().max(1000))}).strict();
export function confirmSieg(analysis:Analysis,model:string,payload:unknown,gross:string,review:unknown,final?:Analysis){
  const parsed=decision.safeParse(review);
  if(!parsed.success||parsed.data.key!==analysis.key)
    throw new ConflictException('Atualize a conferência do SIEG e revise a classificação vigente antes de validar.');
  const rows=documentItems(payload,gross).items;
  return analysis.items.map(item=>{
    const row=rows[item.index-1]!;
    const reason=parsed.data.reasons[String(item.index)]||'';
    const accepted=!item.issues.length&&!item.ambiguous&&item.evidence.length>0&&item.evidence.every(hit=>
      codes.every(field=>!hit.proposed[field]||hit.proposed[field]===value(row,field)));
    if(!['CTE','NFSE'].includes(model)&&row.ncm==='00000000')
      throw new BadRequestException('Substitua a NCM provisória do item '+item.index+' antes de validar.');
    // A manual change can create a contradiction that the first analysis did not have.
    const broken=final?.items[item.index-1]?.checks.find(c=>c.level==='error'&&!item.checks.some(old=>old.rule===c.rule));
    if(broken&&!reason)throw new BadRequestException('Item '+item.index+' · '+broken.text);
    if(!accepted&&!reason)
      throw new BadRequestException('Item '+item.index+' · registre o enquadramento adotado e a base legal da revisão.');
    return {index:item.index,accepted,reason};
  });
}
