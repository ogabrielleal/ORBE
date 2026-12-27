import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFiscal } from '../src/engines/fiscal/fiscal.engine.js';
import { calculateTrialBalance, calculateStraightLineDepreciation, reconcileExact, validateJournalEntry, buildFinancialStatement } from '../src/engines/accounting/accounting.engine.js';
import { calculatePayroll, calculateThirteenth, calculateVacation, calculateTermination } from '../src/engines/payroll/payroll.engine.js';
import { validateCorporateCase } from '../src/engines/corporate/corporate.engine.js';
import { calculateCollectiveSalary, validateCollectiveAgreement } from '../src/engines/department-operations.js';

test('fiscal credits are reported separately and reduce net tax without creating negative gross liability',()=>{
  const result=calculateFiscal({competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'tax',ruleCode:'TAX',amountCents:'10000'},{lineId:'credit',ruleCode:'CREDIT',amountCents:'10000'}]}, {schemaVersion:1,currency:'BRL',rules:[{code:'TAX',method:'PERCENTAGE',rateBps:1000},{code:'CREDIT',method:'CREDIT',rateBps:500}]});
  assert.equal(result.totalTaxCents,'1000');assert.equal(result.totalCreditsCents,'500');assert.equal(result.netTaxCents,'500');
});

test('fiscal percentage calculation uses exact integer cents',()=>{
  const result=calculateFiscal({competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'1',ruleCode:'PIS-TEST',amountCents:'10000'}]}, {schemaVersion:1,currency:'BRL',rules:[{code:'PIS-TEST',method:'PERCENTAGE',rateBps:1000}]});
  assert.equal(result.totalTaxCents,'1000');
});

test('period rounding of percentage lines includes prior bases only once',()=>{
  const rule={code:'DEMO',method:'PERCENTAGE' as const,rateBps:400};
  const items=[{lineId:'a',ruleCode:rule.code,amountCents:'13'},{lineId:'b',ruleCode:rule.code,amountCents:'13'}];
  const input={competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL' as const,code:'BR'},items};
  const pack={schemaVersion:1 as const,currency:'BRL' as const,rules:[{...rule,roundingScope:'PERIOD' as const}]};
  assert.equal(calculateFiscal(input,{...pack,rules:[rule]}).totalTaxCents,'2');
  assert.equal(calculateFiscal(input,pack).totalTaxCents,'1');
  assert.equal(calculateFiscal({...input,items:items.slice(1)},pack,items.slice(0,1)).totalTaxCents,'0');
});

test('fiscal Simples-style progressive effective rate is deterministic',()=>{
  const result=calculateFiscal({competence:'2026-12',regimeCode:'SN',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'1',ruleCode:'SN-TEST',amountCents:'100000',rbt12Cents:'1000000'}]}, {schemaVersion:1,currency:'BRL',rules:[{code:'SN-TEST',method:'SIMPLES_PROGRESSIVE',bands:[{upToCents:'2000000',rateBps:600,deductionCents:'5000'},{upToCents:null,rateBps:800,deductionCents:'10000'}]}]});
  assert.equal(result.totalTaxCents,'5500');
});

test('MVA-ST and DIFAL formulas expose components',()=>{
  const result=calculateFiscal({competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'STATE',code:'BA'},items:[{lineId:'st',ruleCode:'ST',amountCents:'100000'},{lineId:'difal',ruleCode:'DIFAL',amountCents:'100000'}]}, {schemaVersion:1,currency:'BRL',rules:[{code:'ST',method:'MVA_ST',mvaBps:4000,internalRateBps:1800,ownOperationRateBps:1200},{code:'DIFAL',method:'DIFAL',baseMode:'GROSS',internalRateBps:1800,interstateRateBps:1200,fcpRateBps:200}]});
  assert.equal(result.lines[0]!.taxCents,'13200');assert.equal(result.lines[1]!.taxCents,'8000');
});

test('accounting journal rejects unbalanced entries',()=>{
  assert.throws(()=>validateJournalEntry({entryDate:'2026-12-01',description:'Teste',lines:[{accountCode:'1.1',debitCents:'100',creditCents:'0'},{accountCode:'2.1',debitCents:'0',creditCents:'99'}]}),/Unbalanced/);
  const valid=validateJournalEntry({entryDate:'2026-12-01',description:'Teste',lines:[{accountCode:'1.1',debitCents:'100',creditCents:'0'},{accountCode:'2.1',debitCents:'0',creditCents:'100'}]});assert.equal(valid.differenceCents,'0');assert.equal(valid.postingAllowed,false);
});

test('trial balance and straight-line depreciation are balanced and capped',()=>{
  const tb=calculateTrialBalance([{accountCode:'1',normalSide:'DEBIT',debitCents:'1000',creditCents:'0'},{accountCode:'2',normalSide:'CREDIT',debitCents:'0',creditCents:'1000'}]);assert.equal(tb.balanced,true);
  const dep=calculateStraightLineDepreciation({costCents:'1200000',residualCents:'0',usefulLifeMonths:60,monthsInService:12,priorAccumulatedCents:'0'});assert.equal(dep.currentDepreciationCents,'240000');
  const next=calculateStraightLineDepreciation({costCents:'1200000',residualCents:'0',usefulLifeMonths:60,monthsInService:24,priorAccumulatedCents:'240000'});assert.equal(next.currentDepreciationCents,'240000');assert.equal(next.accumulatedAfterCents,'480000');
});

test('financial statements use explicit account mappings and subtotal order',()=>{
  const result=buildFinancialStatement({statementType:'INCOME_STATEMENT',competence:'2026-12',balances:[{accountCode:'4.1',balanceCents:'50000'},{accountCode:'5.1',balanceCents:'20000'}],mapping:[{lineCode:'REV',label:'Receitas',lineType:'DETAIL',accountCodes:['4.1']},{lineCode:'EXP',label:'Despesas',lineType:'DETAIL',accountCodes:['5.1'],sign:-1},{lineCode:'NET',label:'Resultado',lineType:'SUBTOTAL',childLineCodes:['REV','EXP']}]});
  assert.equal(result.rows[2]!.amountCents,'30000');
});

test('reconciliation does not auto-match ambiguous records',()=>{
  const result=reconcileExact({bank:[{id:'b1',amountCents:'1000',date:'2026-12-01'}],ledger:[{id:'l1',amountCents:'1000',date:'2026-12-01'},{id:'l2',amountCents:'1000',date:'2026-12-01'}]});assert.equal(result.status,'REQUIRES_REVIEW');assert.equal(result.ambiguous.length,1);assert.equal(result.matches.length,0);
});

test('payroll calculates earnings, progressive deductions and employer charge',()=>{
  const pack={schemaVersion:1 as const,currency:'BRL' as const,baseSalaryIncidences:{socialSecurity:true,incomeTax:true,fgts:true},rubrics:[{code:'OT',description:'Hora extra parametrizada',nature:'EARNING' as const,method:'OVERTIME' as const,hourlyDivisor:220,multiplierBps:15000,incidences:{socialSecurity:true,incomeTax:true,fgts:true}},{code:'ADV',description:'Adiantamento',nature:'DEDUCTION' as const,method:'FIXED' as const,fixedAmountCents:'10000',incidences:{}}],socialSecurity:{bands:[{upToCents:null,rateBps:1000}]},incomeTax:{bands:[{upToCents:null,rateBps:1000}]},fgtsRateBps:800};
  const result=calculatePayroll({competence:'2026-12',employees:[{employeeId:'e1',monthlySalaryCents:'300000',events:[{rubricCode:'OT',quantityMilli:10000},{rubricCode:'ADV'}]}]},pack);
  assert.equal(result.employees[0]!.grossEarningsCents,'320455');assert.equal(result.employees[0]!.netPayCents,'249568');assert.equal(result.employees[0]!.fgtsEmployerChargeCents,'25636');
});

test('collective agreement rubrics flow through the deterministic monthly payroll engine',()=>{
  const pack={schemaVersion:1 as const,currency:'BRL' as const,baseSalaryIncidences:{socialSecurity:false,incomeTax:false,fgts:false},rubrics:[{code:'CCT_ADD',description:'Adicional coletivo',nature:'EARNING' as const,method:'PERCENTAGE_OF_SALARY' as const,rateBps:1000,incidences:{socialSecurity:true,incomeTax:true,fgts:true}}],socialSecurity:{bands:[{upToCents:null,rateBps:0}]},incomeTax:{bands:[{upToCents:null,rateBps:0}]},fgtsRateBps:800};
  const result=calculatePayroll({competence:'2026-12',employees:[{employeeId:'e-cct',monthlySalaryCents:'100000',events:[{rubricCode:'CCT_ADD'}]}]},pack);
  assert.equal(result.employees[0]!.grossEarningsCents,'110000');assert.equal(result.employees[0]!.fgtsEmployerChargeCents,'800');
});

test('thirteenth, vacation and termination components use configured divisors and rates',()=>{
  assert.equal(calculateThirteenth({remunerationCents:'300000',avos:12,annualDivisor:12}).grossCents,'300000');
  assert.equal(calculateVacation({monthlyRemunerationCents:'300000',days:30,additionalRateBps:3333,divisor:30}).grossCents,'399990');
  const term=calculateTermination({employeeId:'e1',monthlyRemunerationCents:'300000',workedDays:15,thirteenthAvos:6,vacationDays:10,noticeDays:0},{components:[{code:'SALDO',description:'Saldo configurado',nature:'EARNING',method:'SALARY_BALANCE',daysDivisor:30},{code:'DECIMO',description:'Décimo configurado',nature:'EARNING',method:'THIRTEENTH_PRORATA',annualDivisor:12}]});
  assert.equal(term.netCents,'300000');
});

test('corporate checklist blocks submission while required document is missing',()=>{
  const result=validateCorporateCase({caseType:'ALTERACAO',openedAt:'2026-12-01',requirements:[{code:'ATO',description:'Ato assinado',required:true},{code:'DBE',description:'Protocolo DBE',required:true}],documents:[{requirementCode:'ATO',documentId:'doc1',validated:true}]});assert.equal(result.readyForSubmission,false);assert.deepEqual(result.blockers,['DBE']);assert.equal(result.automaticSubmissionAllowed,false);
});


test('collective agreement validates validity, progression rules and calculates salary changes deterministically',()=>{
  const agreement=validateCollectiveAgreement({agreementCode:'CCT-2026-01',instrumentType:'CCT',unionName:'Sindicato Teste',categoryCode:'ADMIN',validFrom:'2026-01-01',validTo:'2026-12-31',baseDate:'2026-05-01',rules:{generalAdjustmentBps:500,minimumSalaryCents:'180000',progressions:[{code:'BIENIO',minimumServiceMonths:24,adjustmentBps:200},{code:'TRIENIO',minimumServiceMonths:36,adjustmentBps:300}],additionalRubrics:[{code:'ADICIONAL',description:'Adicional coletivo',rateBps:1000,nature:'EARNING',incidences:{socialSecurity:true,incomeTax:true,fgts:true}}]}});
  const result=calculateCollectiveSalary({currentSalaryCents:'200000',admissionDate:'2022-01-01',effectiveDate:'2026-05-01',rules:agreement.rules});
  assert.equal(result.serviceMonths,52);assert.equal(result.adjustmentBps,1000);assert.equal(result.newSalaryCents,'220000');assert.deepEqual(result.appliedProgressions,['BIENIO','TRIENIO']);assert.equal(agreement.rules.additionalRubrics?.[0]?.incidences.fgts,true);
  assert.throws(()=>validateCollectiveAgreement({agreementCode:'BAD',instrumentType:'CCT',unionName:'Sindicato',categoryCode:'CAT',validFrom:'2026-12-31',validTo:'2026-01-01',baseDate:'2026-02-01',rules:{}}),/validity and base date/);
});

test('withholding rules require explicit liability or credit treatment',()=>{
  assert.throws(()=>calculateFiscal({competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'w',ruleCode:'W',amountCents:'10000'}]}, {schemaVersion:1,currency:'BRL',rules:[{code:'W',method:'WITHHOLDING',rateBps:1000}]}),/balanceTreatment/);
  const result=calculateFiscal({competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'w',ruleCode:'W',amountCents:'10000'}]}, {schemaVersion:1,currency:'BRL',rules:[{code:'W',method:'WITHHOLDING',rateBps:1000,balanceTreatment:'CREDIT'}]});
  assert.equal(result.totalTaxCents,'0');assert.equal(result.totalCreditsCents,'1000');
});

test('DRE rejects duplicate accounts, overlapping subtotals and empty mappings',()=>{
  const detail={lineCode:'A',label:'Vendas',lineType:'DETAIL' as const,accountCodes:['4.1']};
  const subtotal={lineCode:'B',label:'Receitas',lineType:'SUBTOTAL' as const,childLineCodes:['A']};
  const basic={statementType:'INCOME_STATEMENT' as const,competence:'2026-02',balances:[{accountCode:'4.1',balanceCents:'3700'}]};
  assert.throws(()=>buildFinancialStatement({...basic,mapping:[]}),/linhas/);
  assert.throws(()=>buildFinancialStatement({...basic,mapping:[detail,{...detail,lineCode:'C'}]}),/repetida/);
  assert.throws(()=>buildFinancialStatement({...basic,mapping:[detail,subtotal,{...subtotal,lineCode:'C',childLineCodes:['A','B']}]}),/dupla/);
  assert.equal(buildFinancialStatement({...basic,mapping:[detail,{...subtotal,sign:-1}]}).rows[1]!.amountCents,'-3700');
});
