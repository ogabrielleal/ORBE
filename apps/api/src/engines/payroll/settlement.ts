import { fgtsDeposit, employerBreakdown } from './charges.js';
import { asCents, mulBps, progressiveTax, roundRatio, toBigIntCents, type Cents } from '../money.js';
import { marginalContribution, reductionForIncome } from './payroll-bases.js';
import { calculateVacation, type PayrollRulePack } from './payroll.engine.js';

export type Incidences = {socialSecurity:boolean; incomeTax:boolean; fgts:boolean};
export type Group = 'MONTHLY'|'VACATION'|'THIRTEENTH'|'EXEMPT';
export type Line = {
  code:string; amountCents:Cents; group:Group; incidences:Incidences;
};
export interface SettlementInput {
  employeeId:string;
  dependentCount?:number;
  averageVariableCents?:Cents;
  advancePaidCents?:Cents;
  otherDeductionsCents?:Cents;
  priorSocialBaseCents?:Cents;
  priorSocialWithheldCents?:Cents;
}
function money(value:Cents, field:string) {
  const n=toBigIntCents(value,field);
  if (n<0n) throw new Error(field+' não pode ser negativo.');
  return n;
}
function contribution(pack:PayrollRulePack,base:bigint) {
  const rules=pack.socialSecurity;
  const max=money(rules.maxBaseCents??base,'Teto previdenciário');
  if(rules.method && !['TABLE','MARGINAL','MARGINAL_TRUNCATED'].includes(rules.method))throw new Error('Método de contribuição inválido.');
  if(rules.method==='MARGINAL_TRUNCATED')return marginalContribution(base>max?max:base,rules.bands,true).amount;
  return (rules.method==='MARGINAL'?marginalContribution:progressiveTax)(base>max?max:base,rules.bands).amount;
}
function incidence(value:Incidences) {
  if(!value || [value.socialSecurity,value.incomeTax,value.fgts].some(v=>typeof v!=='boolean'))
    throw new Error('Informe as incidências de INSS, IRRF e FGTS de cada verba no pacote aprovado.');
  return value;
}

export function settleLines(input:SettlementInput,pack:PayrollRulePack,lines:Line[],fgtsAdvance=0n) {
  const dependents=input.dependentCount??0;
  if (!Number.isSafeInteger(dependents)||dependents<0) throw new Error('Dependentes inválidos.');
  if ((input.priorSocialBaseCents===undefined)!==(input.priorSocialWithheldCents===undefined))
    throw new Error('Informe a base anterior e o INSS já retido juntos.');
  const buckets=new Map<Group,{social:bigint; taxable:bigint; fgts:bigint}>();
  let gross=0n;
  for(const line of lines) {
    const amount=money(line.amountCents,line.code);
    const flags=incidence(line.incidences);
    if (!['MONTHLY','VACATION','THIRTEENTH','EXEMPT'].includes(line.group)) throw new Error('Grupo de tributação inválido.');
    if (line.group==='EXEMPT' && Object.values(flags).some(Boolean)) throw new Error('Verba isenta com incidência.');
    gross+=amount;
    const bucket=buckets.get(line.group)??{social:0n,taxable:0n,fgts:0n};
    if(flags.socialSecurity) bucket.social+=amount;
    if(flags.incomeTax) bucket.taxable+=amount;
    if(flags.fgts) bucket.fgts+=amount;
    buckets.set(line.group,bucket);
  }
  if (buckets.has('VACATION')&&buckets.has('MONTHLY')) throw new Error('Separe férias gozadas da remuneração mensal.');
  let social=0n, withheld=0n, fgts=0n;
  const details=[];
  for (const [group,base] of buckets) {
    if(group==='EXEMPT') continue;
    const annual=group==='THIRTEENTH';
    const prior=annual?0n:money(input.priorSocialBaseCents??0,'Base anterior');
    const paid=annual?0n:money(input.priorSocialWithheldCents??0,'INSS já retido');
    if (paid>prior) throw new Error('INSS já retido superior à base anterior.');
    const inss=contribution(pack,base.social+prior)-paid;
    if (inss<0n) throw new Error('Revisar INSS anterior antes de processar.');
    const ir=pack.incomeTax;
    const legal=inss+BigInt(dependents)*money(ir.dependentDeductionCents??0,'Dedução por dependente');
    const simple=ir.useSimplifiedDeduction?money(ir.simplifiedDeductionCents??0,'Desconto simplificado'):0n;
    const deduction=legal>simple?legal:simple;
    const taxable=base.taxable>deduction?base.taxable-deduction:0n;
    const tax=progressiveTax(taxable,ir.bands).amount;
    const reduction=reductionForIncome(base.taxable,tax,ir.reduction);
    const depositBase=base.fgts-(annual?fgtsAdvance:0n);
    if(depositBase<0n) throw new Error('Base de FGTS antecipada excede o valor incidente.');
    const deposit=fgtsDeposit(depositBase,pack.fgtsRateBps);
    details.push({group,socialSecurityBaseCents:asCents(base.social),socialSecurityCents:asCents(inss),
      incomeTaxBaseCents:asCents(taxable),incomeTaxReductionCents:asCents(reduction),
      incomeTaxCents:asCents(tax-reduction),fgtsBaseCents:asCents(depositBase),fgtsCents:asCents(deposit)});
    social+=inss; withheld+=tax-reduction; fgts+=deposit;
  }
  const employerBase=Array.from(buckets.values()).reduce((sum,b)=>sum+b.social,0n);
  const charges=employerBreakdown(employerBase,pack.employerRates);
  const advance=money(input.advancePaidCents??0,'Adiantamento');
  const other=money(input.otherDeductionsCents??0,'Outros descontos');
  const deductions=advance+other+social+withheld;
  if (deductions>gross) throw new Error('Os descontos superam o bruto. Revise o adiantamento e as verbas.');
  return {employeeId:input.employeeId,lines,details,advancePaidCents:asCents(advance),otherDeductionsCents:asCents(other),
    totalEarningsCents:asCents(gross),totalDeductionsCents:asCents(deductions),netCents:asCents(gross-deductions),
    socialSecurityCents:asCents(social),incomeTaxCents:asCents(withheld),fgtsEmployerChargeCents:asCents(fgts),
    employerBreakdown:charges,totalEmployerChargesCents:asCents(fgts+BigInt(charges?.totalCents??0)),requiresTechnicalReview:true,taxCalculationPending:false};
}
export type VacationRules={divisor:number;additionalRateBps?:number;additionalFractionDivisor?:number;
  baseIncidences:Incidences;additionalIncidences:Incidences};
export function vacationNet(input:SettlementInput & {days:number},salary:Cents,pack:PayrollRulePack,config:VacationRules) {
  if(!config||!input.days) throw new Error('Informe os dias de férias e o pacote de férias.');
  const remuneration=money(salary,'Salário')+money(input.averageVariableCents??0,'Média');
  const result=calculateVacation({...config,days:input.days,monthlyRemunerationCents:remuneration});
  return {...result,...settleLines(input,pack,[
    {code:'VACATION',amountCents:result.baseCents,group:'VACATION',incidences:config.baseIncidences},
    {code:'VACATION_EXTRA',amountCents:result.additionalCents,group:'VACATION',incidences:config.additionalIncidences}
  ])};
}

export type ThirteenthRules={annualDivisor:number;incidences:Incidences;advanceRateBps?:number};
export function thirteenthNet(input:SettlementInput & {avos:number;installment?:'ADVANCE'|'FINAL'},salary:Cents,pack:PayrollRulePack,config:ThirteenthRules) {
  if(!config||config.annualDivisor!==12||!Number.isInteger(input.avos)||input.avos<1||input.avos>12)
    throw new Error('Informe de 1 a 12 avos válidos para o 13º.');
  if(input.installment!==undefined&&!['ADVANCE','FINAL'].includes(input.installment)) throw new Error('Parcela de 13º inválida.');
  const flags=incidence(config.incidences);
  const remuneration=money(salary,'Salário')+money(input.averageVariableCents??0,'Média');
  const due=roundRatio(remuneration*BigInt(input.avos),12n);
  const prior=money(input.advancePaidCents??0,'Adiantamento');
  const first=input.installment==='ADVANCE';
  if(first && (prior!==0n||!Number.isSafeInteger(config.advanceRateBps)||config.advanceRateBps!<=0||config.advanceRateBps!>10000))
    throw new Error('Defina a taxa de antecipação e não desconte outra parcela no adiantamento.');
  const amount=first?mulBps(due,config.advanceRateBps!):due;
  return {avos:input.avos,installment:input.installment??'FINAL',grossCents:asCents(amount),annualGrossCents:asCents(due),
    ...settleLines(input,pack,[{code:first?'THIRTEENTH_ADVANCE':'THIRTEENTH',group:'THIRTEENTH',amountCents:asCents(amount),
      incidences:first?{socialSecurity:false,incomeTax:false,fgts:flags.fgts}:flags}],flags.fgts?prior:0n)};
}

import { calculateTermination, type TerminationComponentRule } from './payroll.engine.js';
export type TerminationProfile={code:string;components:Array<TerminationComponentRule & {
  group?:Group;incidences?:Incidences;addThird?:boolean;includeAverage?:boolean;
}>;fineRateBps?:number};
export type TerminationInput=SettlementInput & {
  workedDays:number;thirteenthAvos:number;vacationDays:number;noticeDays:number;fgtsFineBaseCents?:Cents;
};
export function terminationNet(input:TerminationInput,salary:Cents,pack:PayrollRulePack,profile:TerminationProfile) {
  if (!profile?.code||!profile.components?.length) throw new Error('Selecione um perfil rescisório aprovado.');
  if (new Set(profile.components.map(c=>c.code)).size!==profile.components.length) throw new Error('Verba rescisória duplicada.');
  const lines:Line[]=[];
  const deductions=[];
  let other=money(input.otherDeductionsCents??0,'Descontos');
  for(const rule of profile.components) {
    if(!['EARNING','DEDUCTION'].includes(rule.nature)) throw new Error('Natureza rescisória inválida.');
    if(rule.method==='SALARY_BALANCE'&&input.workedDays>31) throw new Error('Saldo salarial excede o mês.');
    if(rule.method==='THIRTEENTH_PRORATA'&&rule.annualDivisor!==12) throw new Error('Divisor de 13º inválido.');
    if(rule.method==='AVERAGE_MULTIPLIER' && rule.includeAverage) throw new Error('Média em duplicidade.');
    const base=money(salary,'Salário')+(rule.includeAverage?money(input.averageVariableCents??0,'Média'):0n);
    const item=calculateTermination({...input,monthlyRemunerationCents:base},{components:[{...rule,nature:'EARNING'}]}).lines[0]!;
    if(rule.nature==='DEDUCTION'){
      other+=BigInt(item.amountCents);deductions.push({code:rule.code,amountCents:item.amountCents});continue;
    }
    if(!rule.group||!rule.incidences) throw new Error('Faltam incidências ou grupo da verba '+rule.code);
    const line={code:rule.code,group:rule.group,amountCents:item.amountCents,incidences:rule.incidences};
    lines.push(line);
    if(rule.addThird){
      if(rule.method!=='VACATION_PRORATA') throw new Error('Terço configurado fora das férias.');
      lines.push({...line,code:rule.code+'_THIRD',amountCents:asCents(roundRatio(BigInt(item.amountCents),3n))});
    }
  }
  if(profile.fineRateBps && input.fgtsFineBaseCents===undefined) throw new Error('Informe a base da multa do FGTS.');
  const fine=mulBps(money(input.fgtsFineBaseCents??0,'Base da multa'),profile.fineRateBps??0);
  const annualAdvance=money(input.advancePaidCents??0,'Adiantamento de 13º');
  const result=settleLines({...input,otherDeductionsCents:other},pack,lines,
    lines.some(l=>l.group==='THIRTEENTH'&&l.incidences.fgts)?annualAdvance:0n);
  return {...result,terminationCode:profile.code,deductions,fgtsFineCents:asCents(fine),
    totalEmployerChargesCents:asCents(BigInt(result.totalEmployerChargesCents)+fine)};
}
export type PartnerRules={contributionBps:number;maxBaseCents:Cents;cppBps:number};
export function partnerNet(input:SettlementInput & {grossCents:Cents;otherContributionBaseCents?:Cents},pack:PayrollRulePack,rules:PartnerRules){
  if(!rules||![rules.contributionBps,rules.cppBps].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000))
    throw new Error('Configure alíquotas específicas de pró-labore no pacote aprovado.');
  const gross=money(input.grossCents,'Pró-labore');
  const cap=money(rules.maxBaseCents,'Teto');
  const used=money(input.otherContributionBaseCents??0,'Outros vínculos');
  if(!gross||!cap) throw new Error('Informe o pró-labore bruto e o teto previdenciário.');
  if(money(input.priorSocialBaseCents??0,'Base')||money(input.priorSocialWithheldCents??0,'Retenção'))
    throw new Error('Para pró-labore, use a base já utilizada por outros vínculos.');
  return settleLines(input,{...pack,
    socialSecurity:{method:'MARGINAL_TRUNCATED',bands:[{upToCents:null,rateBps:rules.contributionBps}],maxBaseCents:used>=cap?0n:cap-used},
    employerRates:{cppBps:rules.cppBps,ratBps:0,thirdPartyBps:0,fapTenThousandths:10000}},
    [{code:'PRO_LABORE',amountCents:asCents(gross),group:'MONTHLY',incidences:{socialSecurity:true,incomeTax:true,fgts:false}}]);
}
