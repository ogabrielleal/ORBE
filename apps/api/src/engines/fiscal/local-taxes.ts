import { asCents,assertNonNegative,toBigIntCents,type Cents } from '../money.js';

type Bag=Record<string,unknown>;
/** Rates of the state where the company is. The invoice must use one of them. */
export interface StateRates {
  state:string;
  internalBps:number[];
  interstateBps:number[];
  /** Destinations with a lower interstate rate, such as 7% from the Southeast to the Northeast. */
  reduced?:{states:string[];ratesBps:number[]};
}
/** What the invoice says about ICMS or ISS, kept with the assessment so the reviewer can follow it. */
export interface StatedTax {
  /** The whole tax in the invoice. The part owed here can be smaller, as when the customer withholds ISS. */
  totalCents:Cents;
  note?:string;
  /** Tax substitution, DIFAL and FCP in the invoice. They have their own payment and stay out of the total. */
  separateCents?:Cents;
  /** Credit passed on by a supplier in the Simples follows the rate of its revenue band. */
  simples?:boolean;
}
export interface LocalRule {
  code:string;method:string;taxCode?:string;taxSource?:'DOCUMENT';match?:{operation?:string};
  rateBps?:number;minimumRateBps?:number;stateRates?:StateRates;roundingScope?:string;balanceTreatment?:string;
}

const states=new Set('AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '));
const noDebit:Record<string,string>={'30':'Isenta ou não tributada, com ICMS por substituição','40':'Isenta','41':'Não tributada','50':'Suspensão',
  '51':'Diferimento','60':'ICMS já recolhido por substituição','61':'ICMS monofásico já recolhido'};
// LC 116/2003, art. 8º-A, § 1º: construction, renovation and public transport may go below 2%.
const belowMinimum=/^(0?7\.?0[25]|16\.?01)/;
const text=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():'';
const listed=(rates:unknown):rates is number[]=>Array.isArray(rates)&&rates.length>0&&rates.every(r=>Number.isSafeInteger(r)&&r>0&&r<=10000);
function money(part:Bag,field:string){
  const raw=part[field];
  if(raw===undefined||raw===null||raw==='')return undefined;
  const value=toBigIntCents(raw as Cents,field);
  assertNonNegative(value,field);
  return value;
}

export function validateLocalRule(rule:LocalRule){
  if(rule.taxSource===undefined){
    if(rule.stateRates!==undefined||rule.minimumRateBps!==undefined)throw new Error('Alíquotas do estado ou mínima na regra '+rule.code+' exigem taxSource DOCUMENT.');
    return;
  }
  if(rule.taxSource!=='DOCUMENT'||!['ICMS','ISS'].includes(rule.taxCode??'')||!rule.match?.operation||rule.roundingScope==='PERIOD'
    ||!['PERCENTAGE','CREDIT','WITHHOLDING'].includes(rule.method)||(rule.method==='WITHHOLDING'&&rule.balanceTreatment!=='LIABILITY'))
    throw new Error('Tributo pelo valor da nota na regra '+rule.code+' exige ICMS ou ISS, natureza da operação e arredondamento por documento.');
  if(rule.taxCode==='ISS'){
    if(rule.stateRates||rule.method==='CREDIT'||(rule.minimumRateBps!==undefined&&(!Number.isSafeInteger(rule.minimumRateBps)||rule.minimumRateBps<0||rule.minimumRateBps>(rule.rateBps??0))))
      throw new Error('Revise a alíquota mínima e a máxima do ISS na regra '+rule.code+'.');
    return;
  }
  const rates=rule.stateRates;
  if(rule.method==='WITHHOLDING'||rule.minimumRateBps!==undefined||!rates||!states.has(rates.state)||!listed(rates.internalBps)||!listed(rates.interstateBps)
    ||(rates.reduced&&(!listed(rates.reduced.ratesBps)||!Array.isArray(rates.reduced.states)||!rates.reduced.states.length||rates.reduced.states.some(s=>!states.has(s)||s===rates.state))))
    throw new Error('Informe a UF e as alíquotas de ICMS na regra '+rule.code+'.');
}

/** Base, tax owed and context of one item, from the values of the invoice. `where` names the item in the messages. */
export function readStatedTax(rule:LocalRule,part:Bag,gross:bigint,where:string):{base:bigint;due:bigint;stated:StatedTax}{
  const meta=(part.metadata??{}) as Bag,code=rule.taxCode!;
  const ask=(what:string)=>new Error('Informe '+what+' '+where+'.');
  const nothing=(note:string,extra:Partial<StatedTax>={})=>({base:0n,due:0n,stated:{totalCents:'0',note,...extra}});
  if(code==='ISS'){
    if(meta.issTreatment==='EXEMPT')return nothing('ISS não devido, conforme a nota');
    const tax=money(part,'issCents'),withheld=money(part,'issWithheldCents')??0n,base=money(part,'issBaseCents');
    if(rule.method==='WITHHOLDING'){
      if(!withheld)return nothing('A nota não informa retenção de ISS');
      return {base:base??gross,due:withheld,stated:{totalCents:asCents(tax??withheld),note:'ISS retido do prestador'}};
    }
    if(base===undefined)throw ask('a base específica de ISS');
    if(tax===undefined)throw ask('o valor de ISS');
    if(withheld>tax)throw new Error('Confira o ISS '+where+'. O valor retido passa do imposto da nota.');
    return {base,due:tax-withheld,stated:{totalCents:asCents(tax),...(withheld?{note:'ISS retido pelo cliente: não é pago pela empresa'}:{})}};
  }
  const cst=text(meta.cst).slice(-2),csosn=text(meta.csosn),base=money(part,'icmsBaseCents'),tax=money(part,'icmsCents');
  if(rule.method==='CREDIT'){
    if(csosn){
      const credit=money(part,'icmsSimplesCents');
      if(credit===undefined&&['101','201','900'].includes(csosn))throw ask('o valor de ICMS que o fornecedor do Simples permite aproveitar');
      if(!credit)return nothing('Fornecedor do Simples sem crédito de ICMS na nota');
      return {base:base||gross,due:credit,stated:{totalCents:asCents(credit),simples:true,note:'Crédito informado pelo fornecedor do Simples'}};
    }
    if(['60','61'].includes(cst))return nothing(noDebit[cst]!);
  }else if(csosn)throw new Error('Confira o código de ICMS '+where+'. CSOSN é só para empresa do Simples.');
  const separate=rule.method==='CREDIT'?0n:['icmsStCents','icmsDifalCents','icmsFcpCents'].reduce((sum,key)=>sum+(money(part,key)??0n),0n);
  const extra=separate?{separateCents:asCents(separate)}:{};
  if(!base&&!tax&&noDebit[cst])return nothing(noDebit[cst]!,extra);
  if(base===undefined)throw ask('a base específica de ICMS');
  if(tax===undefined)throw ask('o valor de ICMS');
  return {base,due:tax,stated:{totalCents:asCents(tax),...extra,...(cst==='51'?{note:'Diferimento parcial'}:{})}};
}

/** The invoice may be wrong. Its rate must be one that the law allows, within one cent of rounding. */
export function checkStatedRate(rule:LocalRule,base:bigint,stated:StatedTax,meta:Bag={}){
  const total=toBigIntCents(stated.totalCents,'totalCents'),origin=text(meta.origin).toUpperCase(),destination=text(meta.destination).toUpperCase();
  const cents=(bps:number)=>(base*BigInt(bps)+5000n)/10000n;
  const near=(bps:number)=>{const gap=total-cents(bps);return gap>=-1n&&gap<=1n;};
  const rate=()=>base?(Number(total*1000000n/base)/10000).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%':'sem base';
  if(!base&&!total)return;
  if(total>cents(rule.rateBps??0)+1n)throw new Error('Confira a alíquota de '+rule.taxCode+' na nota ('+rate()+'). Ela passa do máximo do pacote.');
  if(rule.taxCode==='ISS'){
    if(rule.minimumRateBps!==undefined&&total<cents(rule.minimumRateBps)-1n&&!belowMinimum.test(text(meta.serviceCode)))
      throw new Error('Confira a alíquota de ISS na nota ('+rate()+'). Ela fica abaixo do mínimo do pacote.');
    return;
  }
  const rates=rule.stateRates!,incoming=rule.method==='CREDIT';
  const own=incoming?destination||rates.state:origin,other=incoming?origin:destination||rates.state;
  if(!own||!other)throw new Error('Informe a UF de origem da nota para conferir o ICMS.');
  if(own!==rates.state)throw new Error('Confira a UF da nota. O pacote só tem alíquotas de ICMS de '+rates.state+'.');
  if(stated.simples||(total===0n&&!base))return;
  const allowed=other===rates.state?rates.internalBps:rates.reduced?.states.includes(other)?rates.reduced.ratesBps:rates.interstateBps;
  // A partial deferral pays only a share of the tax.
  if(text(meta.cst).slice(-2)==='51')return;
  if(!allowed.some(near))
    throw new Error('Confira a alíquota de ICMS na nota ('+rate()+'). De '+(incoming?other+' para '+own:own+' para '+other)+', o pacote aceita '+allowed.map(b=>b/100+'%').join(', ')+'.');
}
