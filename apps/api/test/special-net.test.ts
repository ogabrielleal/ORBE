import test from 'node:test';
import assert from 'node:assert/strict';
import { vacationNet } from '../src/engines/payroll/settlement.js';
import type { PayrollRulePack } from '../src/engines/payroll/payroll.engine.js';
const yes={socialSecurity:true,incomeTax:true,fgts:true};
const no={socialSecurity:false,incomeTax:false,fgts:false};
const pack:PayrollRulePack={schemaVersion:1,currency:'BRL',rubrics:[],baseSalaryIncidences:yes,fgtsRateBps:800,
 socialSecurity:{bands:[{upToCents:null,rateBps:1000}]},incomeTax:{bands:[{upToCents:null,rateBps:1000}]}};
const vacation={divisor:30,additionalFractionDivisor:3,baseIncidences:yes,additionalIncidences:yes};
test('férias integrais com terço, INSS, IRRF e depósito patronal fora do líquido',()=>{
 const r=vacationNet({employeeId:'a',days:30},300000,pack,vacation);
 assert.deepEqual([r.grossCents,r.socialSecurityCents,r.incomeTaxCents,r.fgtsEmployerChargeCents,r.netCents],['400000','40000','36000','32000','324000']);
});
test('férias parciais com média, teto e remuneração anterior',()=>{
 const r=vacationNet({employeeId:'a',days:15,averageVariableCents:30000,priorSocialBaseCents:280000,priorSocialWithheldCents:28000},
   270000,{...pack,socialSecurity:{...pack.socialSecurity,maxBaseCents:300000}},vacation);
 assert.equal(r.socialSecurityCents,'2000');assert.equal(r.netCents,'178200');
 assert.throws(()=>vacationNet({employeeId:'a',days:0},300000,pack,vacation));
 assert.throws(()=>vacationNet({employeeId:'a',days:30},300000,pack,{...vacation,additionalIncidences:undefined as any}),/incidências/);
});
import { thirteenthNet } from '../src/engines/payroll/settlement.js';
const annual={annualDivisor:12,incidences:yes,advanceRateBps:5000};
test('13º proporcional, primeira parcela e quitação sem duplicar FGTS',()=>{
 const first=thirteenthNet({employeeId:'a',avos:10,installment:'ADVANCE'},300000,pack,annual);
 assert.deepEqual([first.netCents,first.socialSecurityCents,first.incomeTaxCents,first.fgtsEmployerChargeCents],['125000','0','0','10000']);
 const final=thirteenthNet({employeeId:'a',avos:10,advancePaidCents:first.netCents},300000,pack,annual);
 assert.deepEqual([final.totalEarningsCents,final.socialSecurityCents,final.incomeTaxCents,final.netCents,final.fgtsEmployerChargeCents],['250000','25000','22500','77500','10000']);
});
test('13º recusa excesso de avos, repetição de adiantamento e saldo negativo',()=>{
 for(const params of [{avos:13},{avos:12,advancePaidCents:300001},{avos:6,advancePaidCents:1,installment:'ADVANCE' as const}])
   assert.throws(()=>thirteenthNet({employeeId:'a',...params},300000,pack,annual));
});
import { terminationNet,type TerminationProfile } from '../src/engines/payroll/settlement.js';
const profile:TerminationProfile={code:'TEST',fineRateBps:4000,components:[
 {code:'SAL',description:'Saldo',nature:'EARNING',method:'SALARY_BALANCE',daysDivisor:30,group:'MONTHLY',incidences:yes},
 {code:'13',description:'13',nature:'EARNING',method:'THIRTEENTH_PRORATA',annualDivisor:12,group:'THIRTEENTH',incidences:yes},
 {code:'VAC',description:'Férias',nature:'EARNING',method:'VACATION_PRORATA',daysDivisor:30,group:'EXEMPT',incidences:no,addThird:true},
 {code:'DESC',description:'Desconto',nature:'DEDUCTION',method:'FIXED',fixedAmountCents:5000}]};
const leave={employeeId:'a',workedDays:15,thirteenthAvos:6,vacationDays:15,noticeDays:0,fgtsFineBaseCents:1000000};
test('rescisão separa grupos, terço, descontos e multa patronal fora do líquido',()=>{
 const r=terminationNet(leave,300000,pack,profile);
 assert.deepEqual([r.totalEarningsCents,r.socialSecurityCents,r.incomeTaxCents,r.netCents,r.fgtsFineCents,r.totalEmployerChargesCents],
 ['500000','30000','27000','438000','400000','424000']);
 assert.equal(r.details.length,2);
});
test('rescisão recusa falta de incidência, dias em excesso ou base da multa ausente',()=>{
 assert.throws(()=>terminationNet(leave,300000,pack,{...profile,components:[{...profile.components[0]!,incidences:undefined}]}));
 assert.throws(()=>terminationNet({...leave,workedDays:32},300000,pack,profile));
 assert.throws(()=>terminationNet({...leave,fgtsFineBaseCents:undefined},300000,pack,profile));
});
import { calculatePayroll } from '../src/engines/payroll/payroll.engine.js';
test('CPP, RAT ajustado pelo FAP e terceiros não reduzem o salário líquido',()=>{
 const p={...pack,employerRates:{cppBps:2000,ratBps:200,fapTenThousandths:15000,thirdPartyBps:580}};
 const result=calculatePayroll({competence:'2026-12',employees:[{employeeId:'a',monthlySalaryCents:'100000',events:[]}]},p);
 assert.equal(result.totalEmployerChargesCents,'36800');assert.equal(result.totalNetCents,'81000');
 assert.equal(result.employees[0]?.employerBreakdown?.ratAdjustedCents,'3000');
 assert.equal(vacationNet({employeeId:'a',days:30},300000,p,vacation).totalEmployerChargesCents,'147200');
});
import { partnerNet } from '../src/engines/payroll/settlement.js';
test('pró-labore separa CPP, teto utilizado em outro vínculo e IRRF sem FGTS',()=>{
 const cfg={contributionBps:1100,maxBaseCents:500000,cppBps:2000};
 const r=partnerNet({employeeId:'a',grossCents:400000,otherContributionBaseCents:300000},pack,cfg);
 assert.deepEqual([r.socialSecurityCents,r.incomeTaxCents,r.fgtsEmployerChargeCents,r.totalEmployerChargesCents,r.netCents],
 ['22000','37800','0','80000','340200']);
 assert.throws(()=>partnerNet({employeeId:'a',grossCents:0},pack,cfg));
});

import {collectiveBase, type Agreement} from '../src/engines/payroll/collective-base.js';

test('CCT restringe por categoria, limita triênios e integra quinquênio só após 60 meses',()=>{
 const staff={monthlySalaryCents:'200000',admissionDate:'2021-12-01',categoryCode:'TEST'};
 const tri={code:'TRI',description:'Triênio',nature:'EARNING' as const,rateBps:300,minimumServiceMonths:36,repeatEveryMonths:36,maximumOccurrences:2,
   incidences:{incomeTax:true,socialSecurity:true,fgts:true},reflections:{VACATION:true,THIRTEENTH:false,TERMINATION:true}};
 const instrument:Agreement={id:'1',agreementCode:'TESTE',categoryCode:'TEST',validFrom:'2026-01-01',validTo:'2026-12-31',
   rules:{additionalRubrics:[tri,{...tri,code:'QUIN',rateBps:500,minimumServiceMonths:60,repeatEveryMonths:60}]}};
 const calc=(e=staff,agreements=[instrument],period='2026-12')=>collectiveBase(e,agreements,period,'VACATION');
 assert.equal(calc().remunerationCents,'216000');
 assert.equal(calc(staff,[instrument],'2026-11').remunerationCents,'206000');
 assert.equal(calc({...staff,admissionDate:'2000-01-01'}).remunerationCents,'232000');
 assert.equal(collectiveBase(staff,[instrument],'2026-12','THIRTEENTH').remunerationCents,'200000');
 assert.equal(calc({...staff,categoryCode:'OUTRA'}).remunerationCents,'200000');
 assert.throws(()=>calc(staff,[instrument,instrument]),/mais de um/);
 assert.throws(()=>calc(staff,[{...instrument,validTo:'2026-12-30'}]),/parcial/);
 assert.throws(()=>calc(staff,[{...instrument,rules:{additionalRubrics:[{...tri,reflections:undefined}]}}]),/reflexos/);
});

import { calculatePayroll } from '../src/engines/payroll/payroll.engine.js';
test('FGTS trunca por trabalhador e grupo, sem arredondar a soma da empresa',()=>{
 const payroll=calculatePayroll({competence:'2026-12',employees:['A','B'].map(employeeId=>({employeeId,monthlySalaryCents:'100009',events:[]}))},pack);
 assert.equal(payroll.totalEmployerChargesCents,'16000');
 assert.equal(thirteenthNet({employeeId:'X',avos:12},'100009',pack,{annualDivisor:12,incidences:yes}).fgtsEmployerChargeCents,'8000');
});

test('adiantamento salarial abate só o líquido e não reduz as bases da folha',()=>{
 const run=(paid:string)=>calculatePayroll({competence:'2026-12',employees:[{employeeId:'A',monthlySalaryCents:'100000',advancePaidCents:paid,events:[]}]},pack);
 assert.equal(run('30000').totalNetCents,'51000');
 assert.equal(run('30000').employees[0]!.incomeTaxCents,'9000');
 assert.equal(run('30000').totalEmployerChargesCents,run('0').totalEmployerChargesCents);
 assert.throws(()=>run('82000'),/negative/);
});
import { buildPayrollJournalLines } from '../src/engines/department-operations.js';
test('contabilidade baixa o adiantamento sem duplicar despesa nem retenção',()=>{
 const config={advanceAccount:'ADV',salaryExpenseAccount:'EXP',netPayableAccount:'PAY',deductionsPayableAccount:'RET',employerChargesPayableAccount:'A',employerChargeExpenseAccount:'B',employerChargesCents:'0'};
 const first=buildPayrollJournalLines({...config,advanceGrantedCents:'50000',grossCents:'50000',netCents:'50000',deductionsCents:'0'});
 assert.equal(first.find(x=>x.accountCode==='ADV')?.debitCents,'50000');
 assert.equal(first.some(x=>x.accountCode==='EXP'),false);
 const final=buildPayrollJournalLines({...config,advanceSettledCents:'50000',grossCents:'100000',deductionsCents:'69000',netCents:'31000'});
 assert.equal(final.find(x=>x.accountCode==='ADV')?.creditCents,'50000');
 assert.equal(final.find(x=>x.accountCode==='RET')?.creditCents,'19000');
 assert.equal(final.find(x=>x.accountCode==='EXP')?.debitCents,'100000');
});

import { readFileSync } from 'node:fs';
const example2026=JSON.parse(readFileSync(new URL('../../../docs/examples/department-engines/payroll-rule-pack.template.json',import.meta.url),'utf8'));
test('exemplo 2 da Receita de IRRF de 2026 e INSS truncado em cada faixa',()=>{
 const pay=(value:string)=>calculatePayroll({competence:'2026-12',employees:[{employeeId:'A',monthlySalaryCents:value,events:[]}]},example2026).employees[0]!;
 const person=pay('400000');
 assert.equal(person.incomeTaxBaseCents,'339280');
 assert.equal(person.incomeTaxBeforeReductionCents,'11476');
 assert.equal(person.incomeTaxReductionCents,'11476');
 assert.equal(person.incomeTaxCents,'0');
 // 121,57 + 115,36 + 131,65
 assert.equal(person.socialSecurityCents,'36858');
 assert.equal(pay('1000000').socialSecurityCents,'98807');
 assert.equal(pay('1000000').socialSecurityCents,pay('847555').socialSecurityCents);
 assert.equal(thirteenthNet({employeeId:'A',avos:12},'400000',example2026,example2026.events.thirteenth).netCents,person.netPayCents);
});

import {checkPayrollConfig} from '../src/engines/payroll/validate-config.js';
test('pacote incompleto ou com incidências contraditórias é recusado antes da ativação',()=>{
 assert.doesNotThrow(()=>checkPayrollConfig(example2026));
 const invalid=(events:unknown)=>assert.throws(()=>checkPayrollConfig({...example2026,events}),/Parâmetro/);
 invalid({thirteenth:{annualDivisor:12}});
 invalid({vacation:{...example2026.events.vacation,additionalRateBps:2000}});
 invalid({proLabore:{contributionBps:1100,cppBps:2000,maxBaseCents:'0'}});
 invalid({terminationProfiles:[...example2026.events.terminationProfiles,...example2026.events.terminationProfiles]});
});
