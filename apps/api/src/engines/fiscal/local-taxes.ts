import { asCents,assertNonNegative,toBigIntCents,type Cents } from '../money.js';

type Bag=Record<string,unknown>;
/** A rate that starts or ends inside the period of the pack. The date of the invoice chooses it. */
export type DatedRate=number|{bps:number;from?:string;to?:string};
/** Rates of the state where the company is. The invoice must use one of them. */
export interface StateRates {
  state:string;
  internalBps:number[];
  interstateBps:number[];
  /** Destinations with a lower interstate rate, such as 7% from the Southeast to the Northeast. */
  reduced?:{states:string[];ratesBps:number[]};
  /** Companies of other states: the general internal rate of each one and the interstate rates set by the Senate. */
  others?:{internalBps:Record<string,DatedRate[]>;interstateBps:number;reducedBps:number;importedBps:number;
    /** 7% leaves only these states, and only towards the ones below. */
    reducedFrom:string[];reducedTo:string[]};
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
  /** Internal rate of the product, informed in the review by a company of another state. */
  productRateBps?:number;
  /** Date of the invoice and city where the ISS is due. */
  issuedOn?:string;cityCode?:string;
}
export interface LocalRule {
  code:string;method:string;taxCode?:string;taxSource?:'DOCUMENT';match?:{operation?:string};
  rateBps?:number;minimumRateBps?:number;stateRates?:StateRates;roundingScope?:string;balanceTreatment?:string;
  /** IPI only: an industrial sale without IPI in the invoice stops for review. */
  taxRequired?:boolean;
}

const states=new Set('AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '));
const noDebit:Record<string,string>={'30':'Isenta ou não tributada, com ICMS por substituição','40':'Isenta','41':'Não tributada','50':'Suspensão',
  '51':'Diferimento','60':'ICMS já recolhido por substituição','61':'ICMS monofásico já recolhido'};
// LC 116/2003, art. 8º-A, § 1º: construction, renovation and public transport may go below 2%.
const belowMinimum=/^(0?7\.?0[25]|16\.?01)/;
/** Sales without IPI: zero rate, exempt, not taxed, immune or suspended. */
const ipiFree=new Set(['51','52','53','54','55']);
/** Entry codes for goods used in the industrial process. */
const industrialInput=/^[12](101|111|116|120|122|401)$/;
const text=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():'';
const validRate=(r:unknown)=>Number.isSafeInteger(r)&&Number(r)>0&&Number(r)<=10000;
const listed=(rates:unknown):rates is number[]=>Array.isArray(rates)&&rates.length>0&&rates.every(validRate);
const isDay=(v:unknown)=>v===undefined||typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
const dated=(rates:unknown)=>Array.isArray(rates)&&rates.length>0&&rates.every(r=>typeof r==='number'?validRate(r):
  !!r&&typeof r==='object'&&validRate(r.bps)&&isDay(r.from)&&isDay(r.to)&&!(r.from&&r.to&&r.from>r.to));
/** Rates in force on the day. Without a date, every rate of the period is accepted. */
export const ratesOn=(rates:DatedRate[],day?:string)=>[...new Set(rates.flatMap(r=>typeof r==='number'?[r]:
  !day||(!r.from||day>=r.from)&&(!r.to||day<=r.to)?[r.bps]:[]))];

export type PurchaseUse='RESALE'|'INPUT'|'USE'|'ASSET';
/** What the company does with the goods: the answer of the reviewer or the entry CFOP. The CFOP of the supplier says nothing. */
export function purchaseUse(meta:Bag):PurchaseUse|undefined{
  const answer=text(meta.purchaseUse);
  if(['RESALE','INPUT','USE','ASSET'].includes(answer))return answer as PurchaseUse;
  if(text(meta.ipiCredit)==='YES')return 'INPUT';
  const cfop=text(meta.cfop).replace(/\D/g,'');
  if(industrialInput.test(cfop))return 'INPUT';
  if(/^[123](556|557|407)$/.test(cfop))return 'USE';
  if(/^[123](551|552|406)$/.test(cfop))return 'ASSET';
  return /^[123](102|403|113|117|118|121)$/.test(cfop)?'RESALE':undefined;
}

function money(part:Bag,field:string){
  const raw=part[field];
  if(raw===undefined||raw===null||raw==='')return undefined;
  const value=toBigIntCents(raw as Cents,field);
  assertNonNegative(value,field);
  return value;
}

export function validateLocalRule(rule:LocalRule){
  if(rule.taxSource===undefined){
    if(rule.stateRates!==undefined||rule.minimumRateBps!==undefined||rule.taxRequired!==undefined)throw new Error('Alíquotas do estado ou mínima na regra '+rule.code+' exigem taxSource DOCUMENT.');
    return;
  }
  if(rule.taxSource!=='DOCUMENT'||!['ICMS','ISS','IPI'].includes(rule.taxCode??'')||!rule.match?.operation||rule.roundingScope==='PERIOD'
    ||!['PERCENTAGE','CREDIT','WITHHOLDING'].includes(rule.method)||(rule.method==='WITHHOLDING'&&rule.balanceTreatment!=='LIABILITY'))
    throw new Error('Tributo pelo valor da nota na regra '+rule.code+' exige ICMS, ISS ou IPI, natureza da operação e arredondamento por documento.');
  if(rule.taxRequired!==undefined&&(rule.taxCode!=='IPI'||rule.method!=='PERCENTAGE'))throw new Error('taxRequired na regra '+rule.code+' só vale para o IPI das saídas.');
  if(rule.taxCode==='IPI'){
    if(rule.stateRates||rule.minimumRateBps!==undefined||rule.method==='WITHHOLDING')throw new Error('Revise a regra de IPI '+rule.code+'. Ela não usa UF, alíquota mínima nem retenção.');
    return;
  }
  if(rule.taxCode==='ISS'){
    if(rule.stateRates||rule.method==='CREDIT'||(rule.minimumRateBps!==undefined&&(!Number.isSafeInteger(rule.minimumRateBps)||rule.minimumRateBps<0||rule.minimumRateBps>(rule.rateBps??0))))
      throw new Error('Revise a alíquota mínima e a máxima do ISS na regra '+rule.code+'.');
    return;
  }
  const rates=rule.stateRates;
  if(rule.method==='WITHHOLDING'||rule.minimumRateBps!==undefined||!rates||!states.has(rates.state)||!listed(rates.internalBps)||!listed(rates.interstateBps)
    ||(rates.reduced&&(!listed(rates.reduced.ratesBps)||!Array.isArray(rates.reduced.states)||!rates.reduced.states.length||rates.reduced.states.some(s=>!states.has(s)||s===rates.state))))
    throw new Error('Informe a UF e as alíquotas de ICMS na regra '+rule.code+'.');
  const others=rates.others;
  if(others&&(!others.internalBps||typeof others.internalBps!=='object'||!Object.keys(others.internalBps).length
    ||Object.entries(others.internalBps).some(([state,list])=>!states.has(state)||state===rates.state||!dated(list))
    ||!listed([others.interstateBps,others.reducedBps,others.importedBps])
    ||[others.reducedFrom,others.reducedTo].some(list=>!Array.isArray(list)||!list.length||list.some(s=>!states.has(s)))))
    throw new Error('Revise as alíquotas de ICMS dos outros estados na regra '+rule.code+'.');
}

/** Base, tax owed and context of one item, from the values of the invoice. `where` names the item in the messages. */
export function readStatedTax(rule:LocalRule,part:Bag,gross:bigint,where:string):{base:bigint;due:bigint;stated:StatedTax}{
  const meta=(part.metadata??{}) as Bag,code=rule.taxCode!;
  const ask=(what:string)=>new Error('Informe '+what+' '+where+'.');
  const nothing=(note:string,extra:Partial<StatedTax>={})=>({base:0n,due:0n,stated:{totalCents:'0',note,...extra}});
  const place=text(meta.municipalityCode)?{cityCode:text(meta.municipalityCode)}:{};
  if(code==='ISS'){
    if(meta.issTreatment==='EXEMPT')return nothing('ISS não devido, conforme a nota');
    const tax=money(part,'issCents'),withheld=money(part,'issWithheldCents')??0n,base=money(part,'issBaseCents');
    if(rule.method==='WITHHOLDING'){
      if(!withheld)return nothing('A nota não informa retenção de ISS');
      return {base:base??gross,due:withheld,stated:{totalCents:asCents(tax??withheld),...place,note:'ISS retido do prestador'}};
    }
    if(base===undefined)throw ask('a base específica de ISS');
    if(tax===undefined)throw ask('o valor de ISS');
    if(withheld>tax)throw new Error('Confira o ISS '+where+'. O valor retido passa do imposto da nota.');
    return {base,due:tax-withheld,stated:{totalCents:asCents(tax),...place,...(withheld?{note:'ISS retido pelo cliente: não é pago pela empresa'}:{})}};
  }
  if(code==='IPI'){
    const tax=money(part,'ipiCents'),base=money(part,'ipiBaseCents');
    // IPI by unit of product has no base in the invoice.
    const owed=(note?:string)=>({base:base??0n,due:tax!,stated:{totalCents:asCents(tax!),...(note?{note}:{})}});
    if(rule.method==='CREDIT'){
      if(!tax)return nothing('Compra sem IPI na nota');
      if(text(meta.csosn))return nothing('Fornecedor do Simples não gera crédito de IPI');
      const cfop=text(meta.cfop).replace(/\D/g,''),use=text(meta.purchaseUse),answer=text(meta.ipiCredit)||(use?use==='INPUT'?'YES':'NO':'');
      if(answer==='NO'||(!answer&&/^[123]/.test(cfop)&&!industrialInput.test(cfop)))return nothing('Compra sem uso na industrialização: não gera crédito de IPI');
      if(answer!=='YES'&&!industrialInput.test(cfop))throw ask('se a compra é insumo da industrialização, para o crédito de IPI,');
      return owed('Insumo da industrialização');
    }
    if(tax)return owed();
    if(tax===undefined&&rule.taxRequired&&!ipiFree.has(text(meta.ipiCst)))throw ask('o valor de IPI');
    return nothing(tax===undefined&&!meta.ipiCst?'Saída sem IPI na nota':'Saída sem débito de IPI, conforme a nota');
  }
  const cst=text(meta.cst).slice(-2),csosn=text(meta.csosn),base=money(part,'icmsBaseCents'),tax=money(part,'icmsCents');
  if(rule.method==='CREDIT'){
    const use=purchaseUse(meta);
    if(use==='USE')return nothing('Uso e consumo não gera crédito de ICMS');
    if(use==='ASSET')return nothing('Ativo imobilizado: crédito em 48 parcelas, fora desta apuração');
    if(Number(text(meta.stMarginBps))>0)return nothing('Mercadoria com antecipação total: sem crédito de ICMS');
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
  const product=Number(text(meta.internalRateBps));
  return {base,due:tax,stated:{totalCents:asCents(tax),...extra,...(product&&rule.stateRates?.others?{productRateBps:product}:{}),...(cst==='51'?{note:'Diferimento parcial'}:{})}};
}

/** The invoice may be wrong. Its rate must be one that the law allows, within one cent of rounding. */
export function checkStatedRate(rule:LocalRule,base:bigint,stated:StatedTax,meta:Bag={}){
  const total=toBigIntCents(stated.totalCents,'totalCents'),origin=text(meta.origin).toUpperCase(),destination=text(meta.destination).toUpperCase();
  const cents=(bps:number)=>(base*BigInt(bps)+5000n)/10000n;
  const near=(bps:number)=>{const gap=total-cents(bps);return gap>=-1n&&gap<=1n;};
  const rate=()=>base?(Number(total*1000000n/base)/10000).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%':'sem base';
  if(!base&&!total)return;
  if(rule.taxCode==='IPI'&&!base)return;
  if(total>cents(rule.rateBps??0)+1n)throw new Error('Confira a alíquota de '+rule.taxCode+' na nota ('+rate()+'). Ela passa do máximo do pacote.');
  // The rate of the product is in the TIPI, which the pack does not have.
  if(rule.taxCode==='IPI')return;
  if(rule.taxCode==='ISS'){
    if(rule.minimumRateBps!==undefined&&total<cents(rule.minimumRateBps)-1n&&!belowMinimum.test(text(meta.serviceCode)))
      throw new Error('Confira a alíquota de ISS na nota ('+rate()+'). Ela fica abaixo do mínimo do pacote.');
    return;
  }
  const rates=rule.stateRates!,incoming=rule.method==='CREDIT';
  const own=incoming?destination||rates.state:origin,other=incoming?origin:destination||rates.state;
  if(!own||!other)throw new Error('Informe a UF de origem da nota para conferir o ICMS.');
  const outside=own===rates.state?undefined:rates.others;
  if(own!==rates.state&&!outside?.internalBps[own])throw new Error('Confira a UF da nota. O pacote não tem alíquotas de ICMS de '+own+'.');
  if(stated.simples||(total===0n&&!base))return;
  const [from,to]=incoming?[other,own]:[own,other];
  const allowed=outside?(own===other?[...ratesOn(outside.internalBps[own]!,stated.issuedOn),...(stated.productRateBps?[stated.productRateBps]:[])]:
      [outside.importedBps,outside.reducedFrom.includes(from)&&outside.reducedTo.includes(to)?outside.reducedBps:outside.interstateBps]):
    other===rates.state?rates.internalBps:rates.reduced?.states.includes(other)?rates.reduced.ratesBps:rates.interstateBps;
  // A partial deferral pays only a share of the tax.
  if(text(meta.cst).slice(-2)==='51')return;
  if(!allowed.some(near))
    throw new Error('Confira a alíquota de ICMS na nota ('+rate()+'). De '+(incoming?other+' para '+own:own+' para '+other)+', o pacote aceita '+allowed.map(b=>b/100+'%').join(', ')+'.'+
      (outside&&own===other?' Se o produto tem outra alíquota no estado, informe-a na revisão.':''));
}
