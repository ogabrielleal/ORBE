import {BadRequestException,ConflictException} from '@nestjs/common';
import {z} from 'zod';
import {ncmByName,type productIndex} from './product-reference.js';
import {sha256} from '../canonical.js';
import {classificationRules} from './classification.js';
import {formats} from './code-corrections.js';
import {documentItems} from './document-review.js';

type Code=keyof typeof formats;
type Row=ReturnType<typeof documentItems>['items'][number];
type Hint=ReturnType<typeof classificationRules>[number];
type Context={index?:Awaited<ReturnType<typeof productIndex>>;pack:string;version:number;regime:string;rules:Hint[]};
const ignored=new Set('para com dos das por uma produto produtos mercadoria compra venda entrada saida servico servicos'.split(' '));
const tokens=(s:string)=>new Set(s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .split(/[^a-z0-9]+/).filter(w=>!ignored.has(w)&&(w.length>=3||/\d/.test(w))));
const value=(row:Row,k:Code)=>k==='cst'?row.icmsCst:row[k];
const codes=Object.keys(formats) as Code[];

// Supervised nearest neighbours. Only approved, cited examples from the effective pack are labels.
export function siegClassifier(context?:Context){
  const byWord=new Map<string,Set<number>>();
  const examples=(context?.rules??[]).filter(rule=>rule.legalBasis&&rule.sourceUrl).map((rule,index)=>{
    const words=tokens(rule.description);
    for(const w of words){
      if(!byWord.has(w))byWord.set(w,new Set());
      byWord.get(w)!.add(index);
    }
    return {rule,words};
  });
  function classify(row:Row,model:string,day:string){
    const active=(r?:{start:string;end:string|null})=>r&&r.start<=day&&(!r.end||day<=r.end);
    const words=tokens(row.description),indices=new Set<number>();
    for(const term of words)for(const n of byWord.get(term)??[])indices.add(n);
    const candidates=[...indices].flatMap(n=>{
      const {rule,words:sample}=examples[n]!;
      const common=[...sample].filter(w=>words.has(w));
      const score=common.length/Math.sqrt(words.size*sample.size);
      if(score<.7||(common.length===1&&(words.size>1||sample.size>1||common[0]!.length<5)))return [];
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
      return [{code,tax,legalBasis,sourceUrl,description,proposed,similarity:Math.round(100*score)}];
    }).sort((a,b)=>b.similarity-a.similarity);
    const expected:Partial<Record<Code,string>>={};
    const issues:string[]=[];
    if(!candidates.length&&context?.index&&['NFE','NFCE','CFE'].includes(model)){
      for(const entry of ncmByName(context.index,row.description,day)){
        candidates.push({code:entry.code,tax:'NCM',legalBasis:entry.act+' · NCM '+entry.code,
          sourceUrl:'https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico',
          description:entry.description,proposed:{ncm:entry.code},similarity:100});
      }
      if(candidates.length)issues.push('Referência da tabela NCM sem aprovação da empresa. Confira a descrição completa e justifique.');
    }
    let ambiguous=false;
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
    if((row.taxClass||row.reformCst||expected.taxClass||expected.reformCst)&&(!cls||!cst||row.reformBase===null))
      issues.push('Confira o enquadramento e a base de IBS/CBS');
    if(row.direction==='ENTRADA'&&/^[567]/.test(row.cfop))issues.push('Confira o CFOP de entrada do adquirente');
    for(const k of codes)if(value(row,k)&&!formats[k].test(value(row,k))&&!expected[k])issues.push('Formato inválido em '+k);
    const changes=ambiguous?[]:codes.flatMap(field=>{
      const before=value(row,field),after=expected[field];
      return after&&before!==after?[{index:row.index,field,before,after}]:[];
    });
    return {index:row.index,issues,changes,ambiguous,evidence:candidates.slice(0,6)};
  }
  return (model:string,payload:unknown,gross:string,day:string,documentKey:string)=>{
    const rows=documentItems(payload,gross).items;
    const items=rows.map(row=>classify(row,model,day));
    const summary={pack:context?.pack??null,version:context?.version??null,regime:context?.regime??null,items};
    return {...summary,key:sha256({model,day,documentKey,rows,summary})};
  };
}

export type Analysis=ReturnType<ReturnType<typeof siegClassifier>>;
export function currentReview(review:Analysis|undefined,pack:string,version:number,regime:string){
  return review?.pack===pack&&review.version===version&&review.regime===regime;
}
const decision=z.object({key:z.string(),reasons:z.record(z.string(),z.string().trim().max(1000))}).strict();
export function confirmSieg(analysis:Analysis,model:string,payload:unknown,gross:string,review:unknown){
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
    if(!accepted&&!reason)
      throw new BadRequestException('Item '+item.index+' · registre o enquadramento adotado e a base legal da revisão.');
    return {index:item.index,accepted,reason};
  });
}
