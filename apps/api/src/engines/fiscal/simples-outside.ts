import { asCents,mulBps,roundRatio,toBigIntCents,type Cents } from '../money.js';
import { askMargin,interstateOf,substitutionAnswer,validReduced,type Reduced } from './substitution.js';
import { purchaseUse } from './local-taxes.js';
import type { SublimitStatus } from './das-composition.js';

// Taxes that a company in the Simples owes outside the DAS.
type Bag=Record<string,unknown>;
export interface PurchaseDifalConfig {
  state:string;internalBps:number[];importedRateBps:number;
  /** Lower interstate rate for goods from some states, such as 7% from the South and Southeast. */
  reduced?:Reduced;
  /** The state charges DIFAL only on goods for use, consumption or fixed assets. Goods for resale follow the anticipation. */
  useOnly?:boolean;
  /** The tax of the destination is part of its own base. */
  doubleBase?:boolean;
  /** Fixed assets owe no DIFAL. */
  assetExempt?:boolean;
}
export interface OutsideRule {
  code:string;method:string;taxCode?:string;match?:{operation?:string};roundingScope?:string;
  /** The rule only applies while ICMS and ISS are collected in the DAS (WITHIN) or after the company is barred from it (EXCEEDED). */
  sublimitStatus?:SublimitStatus;
  /** DIFAL on interstate purchases. internalRateBps is the general rate, used when the review does not inform another one. */
  purchaseDifal?:PurchaseDifalConfig;
  internalRateBps?:number;interstateRateBps?:number;
}
export interface PurchaseDifal { internalRateBps?:number;interstateRateBps?:number;note?:string;
  /** The product rate was not informed, so the general one was used. */
  assumed?:boolean;
  /** Base of the destination, with its own tax included. */
  destinationBaseCents?:string }

const text=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():'';
const rate=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>0&&Number(value)<=10000;
const substitution=new Set(['10','30','60','61','70','201','202','203','500']);
const untaxed:Record<string,string>={'40':'isenta','41':'não tributada','50':'com suspensão','300':'imune','400':'não tributada'};

export function validateOutside(rule:OutsideRule){
  if(rule.sublimitStatus!==undefined&&(!['WITHIN','EXCEEDED'].includes(rule.sublimitStatus)||!rule.taxCode||rule.taxCode==='DAS'||!rule.match?.operation))
    throw new Error('Situação do sublimite na regra '+rule.code+' exige um tributo fora do DAS e a natureza da operação. Use WITHIN ou EXCEEDED.');
  const difal=rule.purchaseDifal;
  if(difal===undefined)return;
  if(rule.method!=='DIFAL'||!rule.taxCode?.trim()||!rule.match?.operation||rule.roundingScope==='PERIOD'||!/^[A-Z]{2}$/.test(difal?.state??'')
    ||!Array.isArray(difal.internalBps)||!difal.internalBps.length||!difal.internalBps.every(rate)||!rate(difal.importedRateBps)
    ||!rate(rule.interstateRateBps)||!validReduced(difal.reduced)||[difal.useOnly,difal.doubleBase,difal.assetExempt].some(v=>v!==undefined&&typeof v!=='boolean')||difal.internalBps.some(b=>b>=10000)||!difal.internalBps.includes(rule.internalRateBps??0))
    throw new Error('Informe a UF e as alíquotas do DIFAL de compras na regra '+rule.code+'. A alíquota geral precisa constar na lista.');
}

export const appliesTo=(rule:{sublimitStatus?:SublimitStatus},status?:SublimitStatus|'')=>
  rule.sublimitStatus===undefined||rule.sublimitStatus===(status||'WITHIN');

/** Taxes of this sale that somebody else already paid. LC 123/2006, art. 18, § 4º-A, I and II. */
export function settledTaxes(part:Bag,where:string):{excludedTaxes:string[];note:string}|undefined{
  const meta=(part.metadata??{}) as Bag;
  if(meta.operation==='SERVICO_PRESTADO'){
    const value=(field:string)=>part[field]==null||part[field]===''?undefined:toBigIntCents(part[field] as Cents,field);
    const kept=value('issWithheldCents'),total=value('issCents');
    if(!kept)return undefined;
    if(total!==undefined&&total!==kept)throw new Error('Confira o ISS '+where+'. O valor retido é diferente do ISS da nota, e o DAS só desconta a retenção total.');
    return {excludedTaxes:['ISS'],note:'ISS retido pelo cliente'};
  }
  return text(meta.csosn)==='500'?{excludedTaxes:['ICMS'],note:'ICMS já recolhido por substituição'}:undefined;
}

/** RICMS/SP, art. 115, XV-A, "a", and § 8º: rate difference times the value of the purchase, from any supplier. */
export function readPurchaseDifal(rule:OutsideRule,part:Bag,gross:bigint,where:string,advance=false):{base:bigint;difal:PurchaseDifal}{
  const meta=(part.metadata??{}) as Bag,config=rule.purchaseDifal!;
  const nothing=(note:string)=>({base:0n,difal:{note}});
  const origin=text(meta.origin).toUpperCase(),destination=text(meta.destination).toUpperCase()||config.state;
  if(!origin)throw new Error('Informe a UF de origem '+where+' para conferir o DIFAL.');
  if(destination!==config.state)throw new Error('Confira a UF da nota. O pacote só tem o DIFAL de '+config.state+'.');
  if(origin===config.state)return nothing('Compra dentro do estado');
  const use=config.useOnly?purchaseUse(meta):undefined;
  if(config.useOnly){
    if(use!=='USE'&&use!=='ASSET')return nothing('Compra para revenda ou insumo: sem DIFAL. Confira a antecipação do ICMS');
    if(use==='ASSET'&&config.assetExempt)return nothing('Ativo imobilizado de empresa do Simples: DIFAL dispensado');
  }
  const code=text(meta.csosn)||text(meta.cst).slice(-2);
  // With the anticipation in the pack, the reviewer says whether the goods are under substitution here.
  const answer=use?'NO':advance&&!(Number(part.icmsStCents??0)>0)?substitutionAnswer(part):undefined;
  if(answer==='ASK')throw askMargin(where,config.state);
  if(answer==='YES')return nothing('A antecipação do ICMS já inclui a diferença de alíquotas');
  if(answer!=='NO'&&substitution.has(code)||Number(part.icmsStCents??0)>0)return nothing('Mercadoria com substituição tributária: confira a antecipação do ICMS');
  if(untaxed[code])return nothing('Operação '+untaxed[code]+' na origem: confira se também é em '+config.state);
  const base=part.icmsBaseCents==null||part.icmsBaseCents===''?0n:toBigIntCents(part.icmsBaseCents as Cents,'icmsBaseCents');
  const interstate=interstateOf(part,origin,config,rule.interstateRateBps!);
  const informed=text(meta.internalRateBps),internal=informed?Number(informed):rule.internalRateBps!;
  if(!informed&&!config.internalBps.includes(internal)||informed&&config.state==='SP'&&!config.internalBps.includes(internal))
    throw new Error('Confira a alíquota interna do produto '+where+'. O pacote aceita '+config.internalBps.map(b=>b/100+'%').join(', ')+'.');
  // A reduced base in the invoice belongs to the other state.
  const value=code==='00'&&base?base:gross;
  // Lei 7.014/1996 da Bahia, art. 17, XI and § 6º: take out the tax of the origin and add the one of the destination.
  const inside=config.doubleBase?{destinationBaseCents:asCents(roundRatio(value*BigInt(10000-interstate),BigInt(10000-internal)))}:{};
  return {base:value,difal:{internalRateBps:internal,interstateRateBps:interstate,...inside,
    ...(informed?{}:{assumed:true})}};
}

export function purchaseDifal(base:bigint,difal:PurchaseDifal,components:Record<string,string|number>){
  if(difal.note)components.note=difal.note;
  if(!difal.internalRateBps||!difal.interstateRateBps){components.baseCents=asCents(base);return 0n;}
  const gap=Math.max(0,difal.internalRateBps-difal.interstateRateBps);
  Object.assign(components,{baseCents:asCents(base),internalRateBps:difal.internalRateBps,interstateRateBps:difal.interstateRateBps,differenceBps:gap});
  if(difal.assumed){components.generalRate=1;components.note='Alíquota geral do estado: confira se é a do produto';}
  if(difal.destinationBaseCents===undefined)return mulBps(base,gap);
  components.destinationBaseCents=difal.destinationBaseCents;
  return mulBps(toBigIntCents(difal.destinationBaseCents,'destinationBaseCents'),gap);
}
