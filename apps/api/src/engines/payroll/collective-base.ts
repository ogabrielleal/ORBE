import type { CollectiveAgreementInput } from '../department-operations.js';
import { asCents, mulBps, toBigIntCents } from '../money.js';
import { seniorityRate } from './payroll.engine.js';

export type Agreement = Pick<CollectiveAgreementInput,'agreementCode'|'categoryCode'|'validFrom'|'validTo'|'rules'> & {id:string};

export function collectiveBase(
  employee:{monthlySalaryCents:string;admissionDate:string;categoryCode:string|null},
  agreements:Agreement[], competence:string, kind:'VACATION'|'THIRTEENTH'|'TERMINATION'
) {
  const applicable=agreements.filter(a=>a.categoryCode.toUpperCase()===employee.categoryCode?.toUpperCase());
  if(applicable.length>1)throw new Error('Há mais de um instrumento coletivo vigente para a categoria.');
  const agreement=applicable[0];
  const end=new Date(Date.UTC(Number(competence.slice(0,4)),Number(competence.slice(5)),0)).toISOString().slice(0,10);
  if(agreement && (agreement.validFrom>competence+'-01'||agreement.validTo<end))throw new Error('Vigência coletiva parcial. Verifique a competência.');
  const salary=toBigIntCents(employee.monthlySalaryCents);
  let total=salary;
  const additions=[];
  for(const rubric of agreement?.rules.additionalRubrics??[]){
    if(rubric.nature!=='EARNING')continue;
    const apply=rubric.reflections?.[kind];
    if(typeof apply!=='boolean')throw new Error('Defina os reflexos da rubrica '+rubric.code+' em instrumento aprovado.');
    if(!apply)continue;
    const rate=seniorityRate({...rubric,method:'PERCENTAGE_OF_SALARY'},employee.admissionDate,competence).rateBps!;
    const value=mulBps(salary,rate);
    total+=value;
    additions.push({code:rubric.code,rateBps:rate,amountCents:asCents(value)});
  }
  return {agreementId:agreement?.id??null,agreementCode:agreement?.agreementCode??null,additions,
    contractualSalaryCents:asCents(salary),remunerationCents:asCents(total)};
}
