import {asCents,roundRatio,toBigIntCents,type Cents} from '../money.js';

export type VacationPaid={
  runId:string;
  days:number;
  socialBaseCents:string;
  withheldCents:string;
  fgtsBaseCents:string;
  fgtsPaidCents:string;
};
export type Proration='FIXED_30'|'CALENDAR_DAYS';

export function salaryAfterVacation(earned:bigint,contract:bigint,competence:string,leave?:VacationPaid,method?:Proration,admissionDate?:string){
  if(!leave)return earned;
  const monthDays=new Date(Date.UTC(Number(competence.slice(0,4)),Number(competence.slice(5)),0)).getUTCDate();
  const active=admissionDate?.slice(0,7)===competence?monthDays-Number(admissionDate.slice(-2))+1:monthDays;
  if(!Number.isSafeInteger(leave.days)||leave.days<1||leave.days>active)throw new Error('Dias de férias incompatíveis com o vínculo nesta competência.');
  if(method!=='FIXED_30'&&method!=='CALENDAR_DAYS')throw new Error('Defina vacationProration no pacote para apurar o saldo salarial.');
  if(active===leave.days)return 0n;
  const divisor=method==='FIXED_30'?30:monthDays;
  const reduction=roundRatio(contract*BigInt(leave.days),BigInt(divisor));
  return reduction<earned?earned-reduction:0n;
}

export function vacationPaid(runId:string,record:{
  days:number; taxCalculationPending?:boolean;
  details?:Array<{group:string;socialSecurityBaseCents:Cents;socialSecurityCents:Cents;fgtsBaseCents:Cents;fgtsCents:Cents}>;
}):VacationPaid{
  const part=record.details?.find(row=>row.group==='VACATION');
  if(!part||record.taxCalculationPending!==false)throw new Error('Férias sem a memória de incidências. Revise a origem.');
  return {runId,days:record.days,socialBaseCents:asCents(toBigIntCents(part.socialSecurityBaseCents)),
    withheldCents:asCents(toBigIntCents(part.socialSecurityCents)),fgtsBaseCents:asCents(toBigIntCents(part.fgtsBaseCents)),
    fgtsPaidCents:asCents(toBigIntCents(part.fgtsCents))};
}
