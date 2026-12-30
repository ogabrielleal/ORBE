import {readFile} from 'node:fs/promises';
import {toBigIntCents} from '../money.js';
import type {FiscalItemInput} from './fiscal.engine.js';

/** ISS of a city, from apps/web/public/fiscal/local-rates.json. Codes are items of LC 116, such as 7.02. */
export interface CityRates {ibge:string;generalBps:number|null;items?:{codes:string[];bps:number}[];
  /** Services that the source lists without a rate. */
  gaps?:string[]}
let cache:Promise<Map<string,CityRates>>|undefined;
export function cityRates(){
  return cache??=readFile(new URL('../../../../web/public/fiscal/local-rates.json',import.meta.url),'utf8')
    .then(text=>new Map((JSON.parse(text).iss as CityRates[]).map(c=>[c.ibge,c]))).catch(error=>{cache=undefined;throw error;});
}
/** LC 116 item of the invoice: 7.02, 07.02.01 or 070201. Codes made by the city itself are not comparable. */
export function serviceItem(raw=''){
  const parts=raw.split('.');
  if(parts.length>1&&parts[1])return Number(parts[0])+'.'+parts[1].padStart(2,'0');
  if(!/^(\d{3}|\d{4}|\d{6})$/.test(raw))return '';
  const code=raw.length===3?'0'+raw:raw;
  return Number(code.slice(0,2))+'.'+code.slice(2,4);
}
/**
 * Compares the ISS of the invoice with the table of the city. It only warns: the invoice decides the amount,
 * and a city can have a rate or a condition that the table lacks.
 */
export function checkCityRate(table:Map<string,CityRates>,item:Pick<FiscalItemInput,'amountCents'|'stated'|'metadata'>):'ok'|'different'|'unknown'{
  const base=toBigIntCents(item.amountCents),total=toBigIntCents(item.stated?.totalCents??'0');
  if(!base||!total)return 'ok';
  const city=table.get(item.stated?.cityCode??'');
  if(!city||city.generalBps===null)return 'unknown';
  const code=serviceItem(String(item.metadata?.serviceCode??'')),all=city.items??[],own=code?all.filter(i=>i.codes.includes(code)):[];
  const allowed=own.length?own.map(i=>i.bps):code?[city.generalBps]:[city.generalBps,...all.map(i=>i.bps)];
  if(allowed.some(bps=>{const gap=total-(base*BigInt(bps)+5000n)/10000n;return gap>=-1n&&gap<=1n;}))return 'ok';
  return !own.length&&city.gaps?.includes(code)?'unknown':'different';
}
