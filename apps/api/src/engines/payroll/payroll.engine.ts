import {salaryAfterVacation,type VacationPaid,type Proration} from './vacation-balance.js';
import { fgtsDeposit, employerBreakdown, type ChargeRates } from './charges.js';
import { admissionSalary, marginalContribution, reductionForIncome, settleAdvance, type IncomeReduction } from './payroll-bases.js';
import { asCents, assertValidCompetence, isRealIsoDate, divRound, mulBps, progressiveTax, roundRatio, sumCents, toBigIntCents, type Cents } from '../money.js';

export type RubricMethod='FIXED'|'PERCENTAGE_OF_SALARY'|'QUANTITY_X_RATE'|'HOURLY_MULTIPLIER'|'OVERTIME';
export interface PayrollRubric {
  /** Deductions only: subtract the amount from the bases flagged in `incidences` (e.g. unjustified absence). */
  reducesBases?:boolean;
  /** Deductions only: legal deduction from the income-tax base (e.g. court-ordered alimony). */
  incomeTaxDeduction?:boolean;
  /** Earnings only: integrates the hourly rate used by overtime and hourly rubrics (e.g. hazard pay). */
  overtimeBase?:boolean;
  /** Divisors that replace `hourlyDivisor` from a date on. Mid-month changes need the date of each event. */
  hourlyDivisors?:Array<{validFrom:string;divisor:number}>;
  minimumServiceMonths?:number;repeatEveryMonths?:number;maximumOccurrences?:number;code:string;description:string;nature:'EARNING'|'DEDUCTION'|'EMPLOYER_CHARGE';method:RubricMethod;fixedAmountCents?:Cents;rateBps?:number;hourlyDivisor?:number;multiplierBps?:number;incidences:{socialSecurity?:boolean;incomeTax?:boolean;fgts?:boolean}}
export interface PayrollRulePack {leaveTreatment?:Record<string,'PAID'|'UNPAID'>;unpaidProration?:Proration;vacationProration?:Proration;employerRates?:ChargeRates;schemaVersion:1;currency:'BRL';baseSalaryIncidences:{socialSecurity?:boolean;incomeTax?:boolean;fgts?:boolean};rubrics:PayrollRubric[];admissionProration?:'CALENDAR_DAYS'|'FIXED_30';socialSecurity:{method?:'TABLE'|'MARGINAL'|'MARGINAL_TRUNCATED';bands:Array<{upToCents:Cents|null;rateBps:number;deductionCents?:Cents}>;maxBaseCents?:Cents};incomeTax:{reduction?:IncomeReduction;bands:Array<{upToCents:Cents|null;rateBps:number;deductionCents?:Cents}>;dependentDeductionCents?:Cents;simplifiedDeductionCents?:Cents;useSimplifiedDeduction?:boolean};fgtsRateBps:number}
export interface PayrollEvent {workDate?:string;rubricCode:string;quantityMilli?:number;unitRateCents?:Cents;valueCents?:Cents}
export interface PayrollEmployeeInput {absencePeriods?:{id:string;kind:string;days:number;treatment:string}[];unpaid?:{id:string;days:number}[];vacation?:VacationPaid;employeeId:string;advancePaidCents?:Cents;monthlySalaryCents:Cents;dependentCount?:number;admissionDate?:string;events:PayrollEvent[]}
export function seniorityRate(rubric: PayrollRubric, admission: string | undefined, competence: string) {
  const first = rubric.minimumServiceMonths ?? 0;
  const interval = rubric.repeatEveryMonths ?? 0;
  const limit = rubric.maximumOccurrences ?? 0;
  if (![first,interval,limit].every(v=>Number.isSafeInteger(v)&&v>=0) || (interval && !first)) throw new Error('Invalid service thresholds.');
  if (!first) return rubric;
  if (!admission) throw new Error('Admission date required for service bonus.');
  // This clause measures completed months at the end of the competence.
  const months=(Number(competence.slice(0,4))-Number(admission.slice(0,4)))*12
    + Number(competence.slice(5))-Number(admission.slice(5,7));
  const cycles=months<first?0:1+(interval?Math.floor((months-first)/interval):0);
  const count=limit?Math.min(limit,cycles):cycles;
  const rateBps=rubric.rateBps! * count;
  if (!Number.isSafeInteger(rateBps) || rateBps<0 || rateBps>100000 || rubric.method!=='PERCENTAGE_OF_SALARY') throw new Error('Invalid accumulated seniority rate.');
  return {...rubric,rateBps};
}
const hourly=(rubric:PayrollRubric)=>rubric.method==='HOURLY_MULTIPLIER'||rubric.method==='OVERTIME';

export function hourlyDivisorFor(rubric:PayrollRubric,competence:string,workDate?:string):number|undefined{
  if(!rubric.hourlyDivisors?.length)return rubric.hourlyDivisor;
  if(workDate&&(!isRealIsoDate(workDate)||workDate.slice(0,7)!==competence))
    throw new Error('A data trabalhada da rubrica '+rubric.code+' deve pertencer à competência.');
  const at=(date:string)=>rubric.hourlyDivisors!.filter(r=>r.validFrom<=date)
    .sort((a,b)=>a.validFrom.localeCompare(b.validFrom)).at(-1)?.divisor??rubric.hourlyDivisor;
  if(workDate)return at(workDate);
  const last=new Date(Date.UTC(Number(competence.slice(0,4)),Number(competence.slice(5)),0)).toISOString().slice(0,10);
  const first=at(competence+'-01');
  if(first!==at(last))
    throw new Error('O divisor de horas muda nesta competência. Informe a data trabalhada da rubrica '+rubric.code+'.');
  return first;
}

function eventAmount(event:PayrollEvent,rubric:PayrollRubric,salary:bigint):bigint{
  switch(rubric.method){case'FIXED':return toBigIntCents(event.valueCents??rubric.fixedAmountCents??'0');case'PERCENTAGE_OF_SALARY':if(!Number.isSafeInteger(rubric.rateBps))throw new Error(`Rubric ${rubric.code} has no valid rateBps.`);return mulBps(salary,rubric.rateBps!);case'QUANTITY_X_RATE':if(!Number.isSafeInteger(event.quantityMilli)||event.quantityMilli!<0||event.unitRateCents===undefined)throw new Error(`Rubric ${rubric.code} requires non-negative integer quantityMilli and unitRateCents.`);return roundRatio(toBigIntCents(event.unitRateCents)*BigInt(event.quantityMilli!),1_000n);case'HOURLY_MULTIPLIER':case'OVERTIME':if(!Number.isSafeInteger(event.quantityMilli)||event.quantityMilli!<0||!Number.isSafeInteger(rubric.hourlyDivisor)||rubric.hourlyDivisor!<=0||!Number.isSafeInteger(rubric.multiplierBps)||rubric.multiplierBps!<0)throw new Error(`Rubric ${rubric.code} requires integer quantityMilli, hourlyDivisor and multiplierBps.`);return roundRatio(salary*BigInt(rubric.multiplierBps!)*BigInt(event.quantityMilli!),BigInt(rubric.hourlyDivisor!)*10_000n*1_000n);}
}
export function calculatePayroll(input:{competence:string;employees:PayrollEmployeeInput[]},pack:PayrollRulePack){
  assertValidCompetence(input.competence);
  if(pack.schemaVersion!==1||pack.currency!=='BRL')throw new Error('Unsupported payroll rule-pack schema or currency.');if(!input.employees.length)throw new Error('At least one employee is required.');
  const employeeIds=input.employees.map(x=>x.employeeId);if(employeeIds.some(x=>!x)||new Set(employeeIds).size!==employeeIds.length)throw new Error('Payroll employee IDs must be non-empty and unique.');
  const rubrics=new Map(pack.rubrics.map(x=>[x.code,x]));if(rubrics.size!==pack.rubrics.length)throw new Error('Duplicate payroll rubric codes.');
  const employees=input.employees.map(employee=>{const contract=toBigIntCents(employee.monthlySalaryCents);const beforeVacation=admissionSalary(contract,input.competence,employee.admissionDate,pack.admissionProration);
    const afterVacation=salaryAfterVacation(beforeVacation,contract,input.competence,employee.vacation,pack.vacationProration,employee.admissionDate);
    const unpaidDays=employee.unpaid?.reduce((n,row)=>n+row.days,0)??0;
    const monthDays=new Date(Date.UTC(Number(input.competence.slice(0,4)),Number(input.competence.slice(5)),0)).getUTCDate();
    const activeDays=monthDays-(employee.admissionDate?.slice(0,7)===input.competence?Number(employee.admissionDate.slice(-2))-1:0);
    const remainingDays=activeDays-(employee.vacation?.days??0)-unpaidDays;
    const method=pack.unpaidProration??'CALENDAR_DAYS';
    if(remainingDays<0||employee.unpaid?.some(l=>!Number.isSafeInteger(l.days)||l.days<=0)||!['FIXED_30','CALENDAR_DAYS'].includes(method))
      throw new Error('Dias de afastamento incompatíveis com a competência.');
    const unpaidReduction=roundRatio(contract*BigInt(unpaidDays),method==='FIXED_30'?30n:BigInt(monthDays));
    const salary=!unpaidDays?afterVacation:remainingDays===0||unpaidReduction>=afterVacation?0n:afterVacation-unpaidReduction;
    if(salary<0n)throw new Error('Monthly salary cannot be negative.');
    const resolved=employee.events.map(event=>{
      const rubric=rubrics.get(event.rubricCode);
      if(!rubric)throw new Error(`Unknown rubric ${event.rubricCode}.`);
      const effective=seniorityRate(rubric,employee.admissionDate,input.competence);
      return {event,rubric:hourly(rubric)?{...effective,hourlyDivisor:hourlyDivisorFor(rubric,input.competence,event.workDate)}:effective};
    });
    // The hourly rate uses the full contractual month, even when the salary itself is prorated.
    const hourlyAdditions=sumCents(resolved.filter(({rubric})=>rubric.overtimeBase)
      .map(({event,rubric})=>eventAmount(event,rubric,contract)));
    const hourlyBase=contract+hourlyAdditions;
    const lines=[{rubricCode:'BASE_SALARY',description:'Salário contratual base',nature:'EARNING' as const,amountCents:asCents(salary),incidences:pack.baseSalaryIncidences},...resolved.map(({event,rubric})=>{const amount=eventAmount(event,rubric,rubric.method==='PERCENTAGE_OF_SALARY'?salary:hourly(rubric)?hourlyBase:contract);if(amount<0n)throw new Error(`Rubric ${rubric.code} produced a negative amount.`);return {rubricCode:rubric.code,description:rubric.description,nature:rubric.nature,amountCents:asCents(amount),incidences:rubric.incidences};})];
    const earnings=sumCents(lines.filter(x=>x.nature==='EARNING').map(x=>BigInt(x.amountCents)));const manualDeductions=sumCents(lines.filter(x=>x.nature==='DEDUCTION').map(x=>BigInt(x.amountCents)));const employerCharges=sumCents(lines.filter(x=>x.nature==='EMPLOYER_CHARGE').map(x=>BigInt(x.amountCents)));
    const baseOf=(kind:'socialSecurity'|'incomeTax'|'fgts')=>{
      const base=sumCents(lines.filter(x=>x.incidences[kind]).map(x=>{
        if(x.nature==='EARNING')return BigInt(x.amountCents);
        return x.nature==='DEDUCTION'&&rubrics.get(x.rubricCode)?.reducesBases?-BigInt(x.amountCents):0n;
      }));
      if(base<0n)throw new Error('Os descontos superam a base de cálculo do colaborador. Revise faltas e atrasos.');
      return base;
    };
    const socialBase=baseOf('socialSecurity'),incomeBase=baseOf('incomeTax'),fgtsBase=baseOf('fgts');
    const alimony=sumCents(lines.filter(x=>x.nature==='DEDUCTION'&&rubrics.get(x.rubricCode)?.incomeTaxDeduction).map(x=>BigInt(x.amountCents)));
    const accumulated=socialBase+toBigIntCents(employee.vacation?.socialBaseCents??0);
    const cap=toBigIntCents(pack.socialSecurity.maxBaseCents??accumulated);
    const cappedSocial=accumulated<cap?accumulated:cap;
    if(pack.socialSecurity.method && !['TABLE','MARGINAL','MARGINAL_TRUNCATED'].includes(pack.socialSecurity.method))throw new Error('Unknown social security method.');
    const fullSocial=pack.socialSecurity.method==='MARGINAL_TRUNCATED'
      ? marginalContribution(cappedSocial,pack.socialSecurity.bands,true)
      : pack.socialSecurity.method==='MARGINAL'
      ? marginalContribution(cappedSocial,pack.socialSecurity.bands)
      : progressiveTax(cappedSocial,pack.socialSecurity.bands);
    const social={...fullSocial,amount:fullSocial.amount-toBigIntCents(employee.vacation?.withheldCents??0)};
    if(social.amount<0n)throw new Error('O INSS das férias excede o total da competência. Revise antes de continuar.');
    const dependents=employee.dependentCount??0;if(!Number.isSafeInteger(dependents)||dependents<0)throw new Error('dependentCount must be a non-negative integer.');
    const dependentDeduction=toBigIntCents(pack.incomeTax.dependentDeductionCents??'0')*BigInt(dependents);const simplified=pack.incomeTax.useSimplifiedDeduction?toBigIntCents(pack.incomeTax.simplifiedDeductionCents??'0'):0n;
    if (dependentDeduction<0n || simplified<0n) throw new Error('Income deductions must be nonnegative.');
    const legal=social.amount+dependentDeduction+alimony;
    const deduction=simplified>legal?simplified:legal;
    const incomeTaxBase=incomeBase>deduction?incomeBase-deduction:0n;
    const irrf=progressiveTax(incomeTaxBase,pack.incomeTax.bands);
    const reduction=reductionForIncome(incomeBase,irrf.amount,pack.incomeTax.reduction);
    const withheld=irrf.amount-reduction;
    const charges=employerBreakdown(socialBase,pack.employerRates);const fgts=fgtsDeposit(fgtsBase+toBigIntCents(employee.vacation?.fgtsBaseCents??0),pack.fgtsRateBps)-toBigIntCents(employee.vacation?.fgtsPaidCents??0);
    if(fgts<0n)throw new Error('FGTS de férias incompatível com a competência.');
    const advance=settleAdvance(earnings,employee.advancePaidCents??0);const totalDeductions=manualDeductions+social.amount+withheld+BigInt(advance.advancePaidCents);const net=earnings-totalDeductions;if(net<0n)throw new Error(`Employee ${employee.employeeId} has negative net pay; review inputs and rules.`);
    return {employeeId:employee.employeeId,lines,
      ...(hourlyAdditions?{hourlyBaseCents:asCents(hourlyBase)}:{}),...(alimony?{alimonyCents:asCents(alimony)}:{}),activeDays,remainingDays,unpaidDays,absencePeriods:employee.absencePeriods??[],
      ...(unpaidDays?{unpaid:employee.unpaid,unpaidProration:method,unpaidExcludedCents:asCents(afterVacation-salary)}:{}),...(employee.vacation?{vacation:employee.vacation,combinedSocialBaseCents:asCents(accumulated),
      salaryExcludedCents:asCents(beforeVacation-afterVacation)}:{}),salaryBaseCents:asCents(salary),grossEarningsCents:asCents(earnings),advancePaidCents:advance.advancePaidCents,manualDeductionsCents:asCents(manualDeductions),socialSecurityBaseCents:asCents(socialBase),socialSecurityCents:asCents(social.amount),incomeTaxBaseCents:asCents(incomeTaxBase),incomeDeductionMethod:simplified>legal?'SIMPLIFIED':'LEGAL',incomeDeductionCents:asCents(deduction),incomeTaxBeforeReductionCents:asCents(irrf.amount),incomeTaxReductionCents:asCents(reduction),incomeTaxCents:asCents(withheld),fgtsBaseCents:asCents(fgtsBase),fgtsEmployerChargeCents:asCents(fgts),employerBreakdown:charges,otherEmployerChargesCents:asCents(employerCharges+BigInt(charges?.totalCents??0)),totalDeductionsCents:asCents(totalDeductions),netPayCents:asCents(net),taxBandDetails:{socialSecurity:{bandIndex:social.bandIndex,rateBps:social.rateBps,deductionCents:asCents(social.deduction)},incomeTax:{bandIndex:irrf.bandIndex,rateBps:irrf.rateBps,deductionCents:asCents(irrf.deduction)}}};
  });
  const unclear=new Set(employees.flatMap(e=>e.lines).filter(l=>l.nature==='DEDUCTION'&&Object.values(l.incidences).some(Boolean)
    &&rubrics.get(l.rubricCode)?.reducesBases===undefined).map(l=>l.rubricCode));
  const warnings=[...unclear].map(code=>'O desconto '+code+' tem incidências marcadas, mas não reduz as bases. Defina reducesBases em uma nova versão do pacote.');
  return {engineCode:'ORBE-PAYROLL-1',...(warnings.length?{warnings}:{}),competence:input.competence,currency:'BRL',employees,totalGrossCents:asCents(sumCents(employees.map(x=>BigInt(x.grossEarningsCents)))),totalDeductionsCents:asCents(sumCents(employees.map(x=>BigInt(x.totalDeductionsCents)))),totalNetCents:asCents(sumCents(employees.map(x=>BigInt(x.netPayCents)))),totalEmployerChargesCents:asCents(sumCents(employees.map(x=>BigInt(x.fgtsEmployerChargeCents)+BigInt(x.otherEmployerChargesCents)))),status:'CALCULATED' as const,requiresTechnicalReview:true,requiresEmployerApproval:true};
}

export function calculateThirteenth(input:{remunerationCents:Cents;avos:number;annualDivisor:number;advancePaidCents?:Cents}){const remuneration=toBigIntCents(input.remunerationCents),divisor=input.annualDivisor;if(remuneration<0n||!Number.isSafeInteger(input.avos)||input.avos<0||input.avos>divisor||!Number.isSafeInteger(divisor)||divisor<1)throw new Error('Invalid thirteenth salary parameters.');const gross=divRound(remuneration*BigInt(input.avos),divisor);return {engineCode:'ORBE-PAYROLL-1',method:'THIRTEENTH_PRORATA',...settleAdvance(gross,input.advancePaidCents??0),grossCents:asCents(gross),avos:input.avos,divisor,status:'CALCULATED' as const,requiresRuleValidation:true};}
export function calculateVacation(input:{monthlyRemunerationCents:Cents;days:number;additionalRateBps?:number;additionalFractionDivisor?:number;divisor:number}){const remuneration=toBigIntCents(input.monthlyRemunerationCents),divisor=input.divisor;if(remuneration<0n||!Number.isSafeInteger(divisor)||divisor<1||!Number.isSafeInteger(input.days)||input.days<0||input.days>divisor)throw new Error('Invalid vacation days or remuneration.');const base=divRound(remuneration*BigInt(input.days),divisor),additional=input.additionalFractionDivisor===undefined
    ?mulBps(base,input.additionalRateBps!)
    :divRound(base,input.additionalFractionDivisor);
  if(input.additionalFractionDivisor!==undefined && input.additionalRateBps!==undefined)throw new Error('Choose either a fraction or a rate.');return {engineCode:'ORBE-PAYROLL-1',method:'VACATION_CONFIGURED',baseCents:asCents(base),additionalCents:asCents(additional),grossCents:asCents(base+additional),days:input.days,status:'CALCULATED' as const,requiresRuleValidation:true};}

export interface TerminationComponentRule {code:string;description:string;nature:'EARNING'|'DEDUCTION';method:'SALARY_BALANCE'|'THIRTEENTH_PRORATA'|'VACATION_PRORATA'|'NOTICE_DAYS'|'FIXED'|'PERCENTAGE_OF_SALARY'|'AVERAGE_MULTIPLIER';rateBps?:number;fixedAmountCents?:Cents;annualDivisor?:number;daysDivisor?:number}
// A monthly salary covers the whole month, whether it has 28 or 31 days.
export function salaryBalance(salary:bigint,workedDays:number,divisor:number,monthDays?:number){
  if(monthDays!==undefined&&workedDays>monthDays)throw new Error('Dias trabalhados acima dos dias do mês.');
  if(workedDays===monthDays||workedDays>=divisor)return salary;
  return divRound(salary*BigInt(workedDays),divisor);
}

export function calculateTermination(input:{monthDays?:number;employeeId:string;monthlyRemunerationCents:Cents;workedDays:number;thirteenthAvos:number;vacationDays:number;noticeDays:number;averageVariableCents?:Cents},rules:{components:TerminationComponentRule[]}){
  if(!input.employeeId?.trim()||!Array.isArray(rules.components)||rules.components.length===0)throw new Error('Termination requires an employee and at least one configured component.');
  const codes=rules.components.map(x=>x.code);if(codes.some(x=>!x)||new Set(codes).size!==codes.length)throw new Error('Termination component codes must be non-empty and unique.');
  const salary=toBigIntCents(input.monthlyRemunerationCents),average=toBigIntCents(input.averageVariableCents??'0');
  if(salary<0n||average<0n)throw new Error('Remuneration and average variable amounts cannot be negative.');
  const lines=rules.components.map(rule=>{let amount:bigint;switch(rule.method){case'SALARY_BALANCE':if(!Number.isSafeInteger(input.workedDays)||input.workedDays<0)throw new Error('workedDays is invalid.');if(!Number.isSafeInteger(rule.daysDivisor)||rule.daysDivisor!<=0)throw new Error(`Termination rule ${rule.code} requires daysDivisor.`);amount=salaryBalance(salary,input.workedDays,rule.daysDivisor!,input.monthDays);break;case'THIRTEENTH_PRORATA':if(!Number.isSafeInteger(input.thirteenthAvos)||input.thirteenthAvos<0||input.thirteenthAvos>(rule.annualDivisor??0))throw new Error('thirteenthAvos is invalid.');if(!Number.isSafeInteger(rule.annualDivisor)||rule.annualDivisor!<=0)throw new Error(`Termination rule ${rule.code} requires annualDivisor.`);amount=divRound(salary*BigInt(input.thirteenthAvos),rule.annualDivisor!);break;case'VACATION_PRORATA':if(!Number.isSafeInteger(input.vacationDays)||input.vacationDays<0)throw new Error('vacationDays is invalid.');if(!Number.isSafeInteger(rule.daysDivisor)||rule.daysDivisor!<=0)throw new Error(`Termination rule ${rule.code} requires daysDivisor.`);amount=divRound(salary*BigInt(input.vacationDays),rule.daysDivisor!);break;case'NOTICE_DAYS':if(!Number.isSafeInteger(input.noticeDays)||input.noticeDays<0)throw new Error('noticeDays is invalid.');if(!Number.isSafeInteger(rule.daysDivisor)||rule.daysDivisor!<=0)throw new Error(`Termination rule ${rule.code} requires daysDivisor.`);amount=divRound(salary*BigInt(input.noticeDays),rule.daysDivisor!);break;case'FIXED':if(rule.fixedAmountCents===undefined)throw new Error('Missing fixed termination amount.');amount=toBigIntCents(rule.fixedAmountCents);break;case'PERCENTAGE_OF_SALARY':if(!Number.isSafeInteger(rule.rateBps))throw new Error(`Termination rule ${rule.code} requires rateBps.`);amount=mulBps(salary,rule.rateBps!);break;case'AVERAGE_MULTIPLIER':if(!Number.isSafeInteger(rule.rateBps))throw new Error(`Termination rule ${rule.code} requires rateBps.`);amount=mulBps(average,rule.rateBps!);break;default:throw new Error('Unsupported termination method.');}if(amount<0n)throw new Error(`Termination component ${rule.code} cannot be negative.`);return {code:rule.code,description:rule.description,nature:rule.nature,amountCents:asCents(amount),method:rule.method};});
  const earnings=sumCents(lines.filter(x=>x.nature==='EARNING').map(x=>BigInt(x.amountCents))),deductions=sumCents(lines.filter(x=>x.nature==='DEDUCTION').map(x=>BigInt(x.amountCents)));if(deductions>earnings)throw new Error('Configured termination deductions exceed configured earnings.');
  return {engineCode:'ORBE-PAYROLL-1',method:'TERMINATION_RULESET',employeeId:input.employeeId,lines,totalEarningsCents:asCents(earnings),totalDeductionsCents:asCents(deductions),netCents:asCents(earnings-deductions),status:'CALCULATED' as const,requiresTechnicalReview:true,requiresEmployerApproval:true};
}
