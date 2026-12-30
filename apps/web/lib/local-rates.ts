export type Rate={bps:number;from?:string;to?:string};
/** Lower tax load of a product inside the state. `capped`: the credit of the purchase cannot pass the load. */
export type Benefit={bps:number;ncm?:string[];except?:string[];text:string;basis:string;capped?:boolean;condition?:string;to?:string};
export type StateRate={state:string;rates:Rate[];level:string;basis:string;url:string;fundBps?:number;note?:string;
  products?:{bps:number;fundBps?:number;text:string;basis:string}[];
  benefits?:{title:string;url:string;checkedAt:string;items:Benefit[]}};
export type CityRate={ibge:string;city:string;generalBps:number|null;items?:{bps:number;codes:string[];text?:string}[];gaps?:string[];
  level:string;checkedAt:string;law?:string;url?:string;note?:string};
export type LocalRates={checkedAt:string;icms:StateRate[];iss:CityRate[];issSource:{title:string;url:string;checkedAt:string};
  interstate:{generalBps:number;reducedBps:number;importedBps:number;reducedFrom:string[];reducedTo:string[];sources:{title:string;url:string}[]}};

export const levels:Record<string,string>={OFFICIAL:'Lei lida no site oficial',EXCERPT:'Site oficial, só o trecho',THIRD_PARTY:'Fonte de terceiros: confira',
  LAW:'Lei municipal lida',REGISTRY:'Cadastro da NFS-e nacional',MISSING:'Não localizada'};
export const percent=(bps:number)=>(bps/100).toLocaleString('pt-BR')+'%';
/** General rate on the day, and the next change that is already known. */
export function rateOn(state:StateRate,day:string){
  return {now:state.rates.find(r=>(!r.from||day>=r.from)&&(!r.to||day<=r.to)),next:state.rates.find(r=>r.from&&r.from>day)};
}
/** Loads whose NCM covers the product on the day. Those without an NCM are only for consultation. */
export function benefitsFor(state:StateRate|undefined,ncm:string,day:string){
  const code=ncm.replace(/\D/g,''),covers=(list?:string[])=>!!list?.some(p=>code.startsWith(p));
  return code?(state?.benefits?.items??[]).filter(b=>covers(b.ncm)&&!covers(b.except)&&(!b.to||day<=b.to)):[];
}
/** Rate between two states. Imported goods have their own. */
export function interstateRate(table:LocalRates,from:string,to:string,imported=false){
  const {generalBps,reducedBps,importedBps,reducedFrom,reducedTo}=table.interstate;
  return imported?importedBps:reducedFrom.includes(from)&&reducedTo.includes(to)?reducedBps:generalBps;
}
const plain=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const searchCities=(cities:CityRate[],query:string)=>{
  const words=plain(query).split(/\s+/).filter(Boolean);
  return cities.filter(c=>words.every(w=>plain(c.city).includes(w)||c.ibge.includes(w)));
};
let pending:Promise<LocalRates>|undefined;
export function loadLocalRates(){
  return pending??=fetch('/fiscal/local-rates.json').then(r=>{if(!r.ok)throw Error('Tabela indisponível.');return r.json() as Promise<LocalRates>;})
    .catch(error=>{pending=undefined;throw error;});
}
