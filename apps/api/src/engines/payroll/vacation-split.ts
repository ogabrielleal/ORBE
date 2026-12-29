import { isRealIsoDate } from '../money.js';
import type { VacationPart } from './settlement.js';

/** Splits a vacation period into calendar days per competence. */
export function vacationParts(startsOn:string,endsOn:string):VacationPart[]{
  if(!isRealIsoDate(startsOn)||!isRealIsoDate(endsOn)||endsOn<startsOn)throw new Error('Período de férias inválido.');
  const parts:VacationPart[]=[];
  for(let year=Number(startsOn.slice(0,4)),month=Number(startsOn.slice(5,7));;){
    const competence=year+'-'+String(month).padStart(2,'0');
    const last=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
    const from=startsOn>competence+'-01'?startsOn:competence+'-01',to=endsOn<last?endsOn:last;
    parts.push({competence,days:(Date.parse(to)-Date.parse(from))/86400000+1});
    if(endsOn<=last)return parts;
    if(month===12){month=1;year++;}else month++;
  }
}
