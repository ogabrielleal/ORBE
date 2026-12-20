import { assertValidCompetence,isRealIsoDate } from '../money.js';

export function eligibleMonths(admission:string,competence:string,until?:string,excludedMonths=''){
  assertValidCompetence(competence);
  const year=Number(competence.slice(0,4));
  const last=new Date(Date.UTC(year,Number(competence.slice(5)),0)).toISOString().slice(0,10);
  const end=until||last;
  if(!isRealIsoDate(admission)||!isRealIsoDate(end)||admission>end||end.slice(0,4)!==competence.slice(0,4))
    throw new Error('Datas incompatíveis com o ano da folha.');
  const exclusions=excludedMonths.trim()?excludedMonths.split(',').map(m=>m.trim()):[];
  if(new Set(exclusions).size!==exclusions.length)throw new Error('Competência excluída em duplicidade.');
  const months:Array<{month:string;days:number;eligible:boolean}>=[];
  for(let n=1;n<=12;n++){
    const month=year+'-'+String(n).padStart(2,'0');
    const start=month+'-01',finish=new Date(Date.UTC(year,n,0)).toISOString().slice(0,10);
    const from=start>admission?start:admission,to=finish<end?finish:end;
    if(to<from)continue;
    const days=(Date.parse(to)-Date.parse(from))/86400000+1;
    months.push({month,days,eligible:days>=15&&!exclusions.includes(month)});
  }
  if(exclusions.some(m=>!months.some(row=>row.month===m)))throw new Error('Mês excluído fora do vínculo. Indique AAAA-MM.');
  return {through:end,months,avos:months.filter(m=>m.eligible).length};
}

export function terminationDates(admission:string,competence:string,date:string,excluded?:string){
  if(!isRealIsoDate(date)||date.slice(0,7)!==competence) throw new Error('A data de desligamento deve pertencer à competência.');
  const annual=eligibleMonths(admission,competence,date,excluded);
  const years=Number(date.slice(0,4))-Number(admission.slice(0,4))-(date.slice(5)<admission.slice(5)?1:0);
  return {workedDays:annual.months.at(-1)!.days,years,annual};
}

export interface NoticeScale {initialDays:number;daysPerCompletedYear:number;maximumDays:number}
export function noticePeriod(scale:NoticeScale,years:number){
  if(![scale.initialDays,scale.daysPerCompletedYear,scale.maximumDays,years].every(v=>Number.isSafeInteger(v)&&v>=0)||scale.maximumDays<scale.initialDays)
    throw new Error('Regra de aviso prévio inválida.');
  return Math.min(scale.maximumDays,scale.initialDays+years*scale.daysPerCompletedYear);
}
