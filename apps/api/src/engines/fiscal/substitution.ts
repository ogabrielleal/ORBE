import { asCents,mulBps,roundRatio,toBigIntCents,type Cents } from '../money.js';

// ICMS under tax substitution that a company in the Simples pays in its own form, outside the DAS.
import { purchaseUse } from './local-taxes.js';
type Bag=Record<string,unknown>;
export interface Reduced { from:string[];rateBps:number }
export const validReduced=(v?:Reduced)=>v===undefined||!!v&&Array.isArray(v.from)&&v.from.length>0&&v.from.every(s=>/^[A-Z]{2}$/.test(s))&&rate(v.rateBps);
/** Lower tax load that the state gives to some products inside it. The reviewer confirms it: many depend on conditions. */
export interface ReducedLoad {bps:number;ncm:string[];except?:string[];basis:string;to?:string}
const validLoads=(loads:unknown)=>loads===undefined||Array.isArray(loads)&&loads.length>0&&loads.every((l:ReducedLoad)=>!!l&&rate(l.bps)&&!!l.basis?.trim()
  &&[l.ncm,l.except??['00']].every(list=>Array.isArray(list)&&list.length>0&&list.every(code=>/^\d{2,8}$/.test(code)))&&(l.to===undefined||/^20\d{2}-\d{2}-\d{2}$/.test(l.to)));
/** Loads whose NCM covers the product on the day of the invoice. */
export function loadsOf(loads:ReducedLoad[]|undefined,ncm:unknown,day?:string){
  const code=text(ncm).replace(/\D/g,''),covers=(list?:string[])=>!!list?.some(prefix=>code.startsWith(prefix));
  return code?(loads??[]).filter(l=>covers(l.ncm)&&!covers(l.except)&&(!l.to||!day||day<=l.to)):[];
}
export interface AdvanceConfig {
  state:string;internalBps:number[];importedRateBps:number;reduced?:Reduced;
  /** Goods for resale that are not under substitution pay the partial anticipation. */
  partial?:{
    /** A company in the Simples deducts the interstate rate, whatever the supplier paid. */
    presumedCredit?:boolean;
    /** The tax becomes a credit in the month of the payment. */
    creditable?:boolean;
    /** Discount for paying on time. Shown to the reviewer, never applied. */
    onTimeDiscountBps?:number;
    /** RICMS/BA, art. 268, § 3º: the lower load of sales inside the state also counts in the partial anticipation. */
    loads?:ReducedLoad[];
  };
}
export interface SubstitutionRule {
  code:string;method:string;taxCode?:string;match?:{operation?:string};roundingScope?:string;
  internalRateBps?:number;interstateRateBps?:number;
  /** Purchase from another state of goods under substitution here, when the supplier did not withhold the tax. */
  purchaseAdvance?:AdvanceConfig;
  /** Sale in which the company is the substitute and charges the tax of the next sales. */
  saleSubstitution?:{state:string;internalBps:number[];
    /** Sales inside other states, with the rates of each one. */
    others?:Record<string,number[]>};
}
export interface Advance {
  note?:string;internalRateBps?:number;interstateRateBps?:number;marginBps?:number;
  /** Final price set by the authority. It replaces the margin. */
  finalPriceCents?:Cents;
  /** The margin is meant for sales inside the state, so a purchase with a lower rate needs the adjusted one. */
  adjust?:boolean;
  creditCents?:Cents;assumed?:boolean;
  /** The product has a CEST and nobody said whether it is under substitution. */
  unconfirmed?:boolean;
  /** Partial anticipation: rate difference on goods for resale. It does not end the taxation. */
  partial?:boolean;onTimeDiscountBps?:number;creditable?:boolean;
  /** Nobody said what the goods are for, so resale was assumed. */
  assumedUse?:boolean;
  /** Legal basis of the lower load that the reviewer confirmed. */
  loadBasis?:string;
  /** The product may have a lower load and nobody confirmed the rate. */
  possibleLoad?:string;
  /** The rate informed is neither in the table nor a known load of the product. */
  unlisted?:boolean;
}
export interface Withheld { dueCents:Cents;note?:string;
  /** The amount in the invoice does not follow from its own base. */
  divergent?:boolean }

const text=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():'';
const rate=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>0&&Number(value)<10000;
const money=(part:Bag,field:string)=>part[field]==null||part[field]===''?undefined:toBigIntCents(part[field] as Cents,field);
const codeOf=(meta:Bag)=>text(meta.csosn)||text(meta.cst).slice(-2);
/** The invoice says the goods are under substitution, at least in the state of origin. */
const declared=new Set(['10','30','60','70','201','202','203','500']);
/** Resolution 13/2012 of the Senate. Origins 6 and 7 have no national equivalent and keep 12%. */
const imported=new Set(['1','2','3','8']);

/** 4% for imported goods: by the origin of the product or, without it, by the rate in the invoice. */
export function isImported(part:Bag,importedBps:number,regularBps:number){
  const goods=text((part.metadata as Bag|undefined)?.goodsOrigin);
  if(goods)return imported.has(goods);
  const base=money(part,'icmsBaseCents')??0n,tax=money(part,'icmsCents')??0n;
  const near=(bps:number)=>{const gap=tax-mulBps(base,bps);return gap>=-1n&&gap<=1n;};
  return base>0n&&tax>0n&&near(importedBps)&&!near(regularBps);
}

/** Interstate rate of the purchase: 4% for imported goods, the reduced one for some origins, or the general one. */
export function interstateOf(part:Bag,origin:string,config:{importedRateBps:number;reduced?:Reduced},generalBps:number){
  const regular=config.reduced?.from.includes(origin)?config.reduced.rateBps:generalBps;
  return isImported(part,config.importedRateBps,regular)?config.importedRateBps:regular;
}

export function validateSubstitution(rule:SubstitutionRule){
  const advance=rule.purchaseAdvance,sale=rule.saleSubstitution;
  if(advance===undefined&&sale===undefined)return;
  const config=advance??sale,common=rule.taxCode?.trim()&&rule.match?.operation&&rule.roundingScope!=='PERIOD'&&!(advance&&sale)
    &&/^[A-Z]{2}$/.test(config?.state??'')&&Array.isArray(config?.internalBps)&&config.internalBps.length&&config.internalBps.every(rate);
  if(!common||(advance?rule.method!=='ANTICIPATION_TOTAL'||!validReduced(advance.reduced)||(advance.partial!==undefined&&(!advance.partial||typeof advance.partial!=='object'||(advance.partial.onTimeDiscountBps!==undefined&&!rate(advance.partial.onTimeDiscountBps))||!validLoads(advance.partial.loads)))||!rate(advance.importedRateBps)||!rate(rule.interstateRateBps)||!advance.internalBps.includes(rule.internalRateBps??0):rule.method!=='MVA_ST'||(sale!.others!==undefined&&Object.entries(sale!.others).some(([state,list])=>!/^[A-Z]{2}$/.test(state)||!Array.isArray(list)||!list.length||!list.every(rate)))))
    throw new Error('Revise a UF, as alíquotas e o método da substituição tributária na regra '+rule.code+'.');
}

/** What the reviewer said about the goods: under substitution, not under it, or nothing. */
export function substitutionAnswer(part:Bag):'YES'|'NO'|'ASK'|undefined{
  const meta=(part.metadata??{}) as Bag,margin=text(meta.stMarginBps);
  if(margin)return Number(margin)>0?'YES':(money(part,'icmsStBaseCents')??0n)>0n?'YES':'NO';
  if((money(part,'icmsStBaseCents')??0n)>0n)return 'YES';
  return declared.has(codeOf(meta))?'ASK':undefined;
}
export const askMargin=(where:string,state:string)=>
  new Error('Informe o IVA-ST do produto '+where+', ou zero se ele não está em substituição tributária em '+state+'.');

/** RICMS/SP, art. 426-A: IA = VA x (1 + IVA-ST) x ALQ - IC. */
export function readAdvance(rule:SubstitutionRule,part:Bag,gross:bigint,where:string,day?:string):{base:bigint;advance:Advance}{
  const meta=(part.metadata??{}) as Bag,config=rule.purchaseAdvance!;
  const nothing=(note:string,extra:Advance={})=>({base:0n,advance:{note,...extra}});
  const origin=text(meta.origin).toUpperCase(),destination=text(meta.destination).toUpperCase()||config.state;
  if(!origin)throw new Error('Informe a UF de origem '+where+' para conferir a antecipação do ICMS.');
  if(destination!==config.state)throw new Error('Confira a UF da nota. O pacote só tem a antecipação de '+config.state+'.');
  if(origin===config.state)return nothing('Compra dentro do estado');
  if((money(part,'icmsStCents')??0n)>0n)return nothing('ICMS-ST já retido pelo fornecedor: confira se foi recolhido para '+config.state);
  const use=config.partial?purchaseUse(meta):undefined;
  if(use==='USE'||use==='ASSET')return nothing('Uso, consumo ou ativo: sem antecipação. Confira o DIFAL');
  if(use==='INPUT')return nothing('Insumo da industrialização: sem antecipação');
  const answer=substitutionAnswer(part);
  if(answer==='ASK')throw askMargin(where,config.state);
  const partial=answer!=='YES'?config.partial:undefined;
  if(answer!=='YES'&&!partial)return nothing('Produto não informado como sujeito à substituição em '+config.state,!answer&&text(meta.cest)?{unconfirmed:true}:{});
  const informed=text(meta.internalRateBps),internal=informed?Number(informed):rule.internalRateBps!;
  if(!config.internalBps.includes(internal)&&(!informed||!config.partial))
    throw new Error('Confira a alíquota interna do produto '+where+'. O pacote aceita '+config.internalBps.map(b=>b/100+'%').join(', ')+'.');
  const unlisted=!config.internalBps.includes(internal),loads=partial?loadsOf(partial.loads,meta.ncm,day):[],load=informed?loads.find(l=>l.bps===internal):undefined;
  const rated:Advance=load?{loadBasis:load.basis}:unlisted?{unlisted:true}:!informed&&loads.length?{possibleLoad:loads.map(l=>l.bps/100+'% ('+l.basis+')').join(' ou ')}:{};
  const interstate=interstateOf(part,origin,config,rule.interstateRateBps!);
  const code=codeOf(meta),simples=!!text(meta.csosn),margin=Number(text(meta.stMarginBps)||0);
  if(!code)throw new Error('Informe o CST ou o CSOSN '+where+' para calcular a antecipação do ICMS.');
  if(partial&&['40','41','50','300','400'].includes(code))return nothing('Operação isenta ou não tributada na origem: confira se também é em '+config.state);
  let credit:bigint|undefined;
  // From a supplier in the Simples, the deduction is the interstate rate, whatever was paid (art. 426-A, § 3º, 2).
  if(simples||partial?.presumedCredit)credit=mulBps(gross,interstate);
  else credit=['40','41','50'].includes(code)?0n:money(part,'icmsCents');
  if(credit===undefined)throw new Error('Informe o valor de ICMS da operação do fornecedor '+where+'. Ele é descontado da antecipação.');
  // Bahia, Lei 7.014/1996, art. 12-A and 23, III: value of the operation x internal rate - ICMS of the origin. No margin.
  if(partial)return {base:gross+(partial.presumedCredit?0n:money(part,'ipiCents')??0n),advance:{internalRateBps:internal,interstateRateBps:interstate,creditCents:asCents(credit),marginBps:0,partial:true,...rated,
    ...(partial.onTimeDiscountBps?{onTimeDiscountBps:partial.onTimeDiscountBps}:{}),...(partial.creditable?{creditable:true}:{}),
    ...(use?{}:{assumedUse:true}),...(!answer&&text(meta.cest)?{unconfirmed:true}:{}),...(informed?{}:{assumed:true})}};
  const price=money(part,'icmsStBaseCents');
  return {base:gross+(money(part,'ipiCents')??0n),advance:{internalRateBps:internal,interstateRateBps:interstate,creditCents:asCents(credit),...rated,
    // A supplier in the Simples keeps the original margin (Convênio ICMS 142/2018, cl. 11, § 1º).
    ...(margin>0||!price?{marginBps:margin,adjust:!simples&&internal>interstate}:{finalPriceCents:asCents(price)}),...(informed?{}:{assumed:true})}};
}
export function advanceTax(value:bigint,item:Advance,components:Record<string,string|number>):{base:bigint;tax:bigint}{
  if(item.note)components.note=item.note;
  if(item.unconfirmed)components.checkMargin=1;
  if(item.unlisted)components.unlistedRate=1;
  if(!item.internalRateBps||!item.interstateRateBps||item.creditCents===undefined)return {base:0n,tax:0n};
  const {internalRateBps:internal,interstateRateBps:interstate}=item;
  const margin=BigInt(10000+(item.marginBps??0));
  const base=item.finalPriceCents!==undefined?toBigIntCents(item.finalPriceCents,'finalPriceCents')
    // Adjusted margin = (1 + margin) x (1 - interstate) / (1 - internal) - 1. Rounded only at the end.
    :item.adjust?roundRatio(value*margin*BigInt(10000-interstate),10000n*BigInt(10000-internal)):roundRatio(value*margin,10000n);
  const total=mulBps(base,internal),credit=toBigIntCents(item.creditCents,'creditCents');
  Object.assign(components,{grossCents:asCents(value),totalTaxCents:asCents(total),previousTaxCents:asCents(credit),internalRateBps:internal,interstateRateBps:interstate,
    ...(item.finalPriceCents===undefined?{mvaBps:item.marginBps!,...(item.adjust?{adjustedMargin:1}:{})}:{})});
  if(item.partial){
    const due=total>credit?total-credit:0n;
    components.partial=1;components.note='Antecipação parcial: compra de outro estado para revenda'+(item.loadBasis?', com carga de '+String(internal/100).replace('.',',')+'% ('+item.loadBasis+')':'');
    if(item.possibleLoad)components.possibleLoad=item.possibleLoad;
    if(item.creditable)components.creditable=1;
    if(item.assumedUse)components.assumedUse=1;
    if(item.onTimeDiscountBps)components.onTimeCents=asCents(due-mulBps(due,item.onTimeDiscountBps));
    if(item.assumed)components.generalRate=1;
    return {base,tax:due};
  }
  if(item.assumed){components.generalRate=1;components.note='Alíquota geral do estado: confira se é a do produto';}
  return {base,tax:total>credit?total-credit:0n};
}

/** Resolution CGSN 140/2018, art. 28. The customer was charged the amount in the invoice, so that is what must be paid. */
export function readWithheld(rule:SubstitutionRule,part:Bag,gross:bigint,where:string):{base:bigint;withheld:Withheld}{
  const meta=(part.metadata??{}) as Bag,config=rule.saleSubstitution!,code=codeOf(meta);
  const due=money(part,'icmsStCents'),base=money(part,'icmsStBaseCents')??0n;
  const nothing=(note:string)=>({base:0n,withheld:{dueCents:'0',note}});
  if(due===undefined&&['10','30','70','201','202','203'].includes(code))throw new Error('Informe o valor de ICMS-ST '+where+'. O código da nota indica cobrança por substituição.');
  if(!due)return nothing(['60','500'].includes(code)?'ICMS já recolhido por substituição':'Venda sem ICMS-ST na nota');
  const origin=text(meta.origin).toUpperCase()||config.state,destination=text(meta.destination).toUpperCase()||config.state;
  const rates=origin!==destination?undefined:origin===config.state?config.internalBps:config.others?.[origin];
  if(!rates)throw new Error('Confira a UF da nota. O pacote só tem o ICMS-ST de '+config.state+'.');
  // A company in the Simples deducts the internal rate over its own sale. A barred one deducts the tax of the invoice.
  const own=text(meta.csosn)?undefined:money(part,'icmsCents');
  const matches=rates.some(bps=>[0,200].some(fund=>{
    const gap=due-(mulBps(base,bps)-(own??mulBps(gross,bps))+mulBps(base,fund));
    return gap>=-2n&&gap<=2n;
  }));
  return {base,withheld:{dueCents:asCents(due),...(matches?{}:{divergent:true,note:'Valor da nota diferente do calculado pela base: confira'})}};
}
