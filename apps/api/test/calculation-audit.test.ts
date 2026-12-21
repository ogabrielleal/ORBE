import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateFiscal, type FiscalRule } from '../src/engines/fiscal/fiscal.engine.js';
import { calculatePayroll, calculateVacation, calculateTermination, calculateThirteenth, type PayrollRulePack } from '../src/engines/payroll/payroll.engine.js';
import { calculateCollectiveSalary } from '../src/engines/department-operations.js';

const competence='2026-12';
function fiscal(rules:FiscalRule[], amounts:string[]){
  return calculateFiscal({competence,regimeCode:'TEST',jurisdiction:{type:'FEDERAL',code:'BR'},
    items:amounts.map((amountCents,i)=>({lineId:String(i),ruleCode:(rules[i]??rules[0]!).code,amountCents,rbt12Cents:'20000000'}))},
    {schemaVersion:1,currency:'BRL',rules});
}

test('IRPJ: one threshold for the assessment, including multiple activities and split invoices',()=>{
  const rule:FiscalRule={taxCode:'IRPJ',code:'A',method:'PRESUMPTIVE',presumptionRateBps:3200,
    rateBps:1500,additionalThresholdCents:'6000000',additionalRateBps:1000};
  assert.equal(fiscal([rule],['25000000']).totalTaxCents,'1400000');
  assert.equal(fiscal([rule],['12500000','12500000']).totalTaxCents,'1400000');
  assert.equal(fiscal([rule,{...rule,code:'B',presumptionRateBps:800}],['12500000','50000000']).totalTaxCents,'1400000');
  assert.throws(()=>fiscal([{...rule,additionalRateBps:undefined}],['1']),/threshold/);
});
test('credits and withholding may not mix different declared taxes',()=>{
  const credit:FiscalRule={taxCode:'ISS',method:'WITHHOLDING',code:'RET',rateBps:500,balanceTreatment:'CREDIT'};
  const due:FiscalRule={taxCode:'ISS',method:'PERCENTAGE',code:'DEB',rateBps:500};
  assert.equal(fiscal([due,credit],['10000','16000']).netTaxCents,'-300');
  assert.throws(()=>fiscal([due,{...credit,taxCode:'IRRF'}],['10000','10000']),/different taxes/);
});
test('Simples effective rate uses RBT12 and the band deduction',()=>{
  assert.equal(fiscal([{method:'SIMPLES_PROGRESSIVE',code:'S',bands:[{upToCents:null,rateBps:730,deductionCents:'594000'}]}],['1000000']).totalTaxCents,'43300');
});
test('anticipation base selection and DIFAL share limits',()=>{
  const rule:FiscalRule={method:'ANTICIPATION_PARTIAL',code:'A',internalRateBps:1800,interstateRateBps:1200,baseMode:'MVA_ADJUSTED',mvaBps:4000};
  assert.equal(fiscal([rule],['100000']).totalTaxCents,'8400');
  assert.equal(fiscal([{...rule,method:'ANTICIPATION_TOTAL'}],['100000']).totalTaxCents,'13200');
  assert.throws(()=>fiscal([{...rule,method:'DIFAL',destinationShareBps:10001}],['10000']),/share/);
});
const pack:PayrollRulePack={
  schemaVersion:1,currency:'BRL',baseSalaryIncidences:{socialSecurity:true,incomeTax:true,fgts:true},
  rubrics:[],fgtsRateBps:800,socialSecurity:{bands:[{upToCents:null,rateBps:0}]},
  incomeTax:{bands:[{upToCents:null,rateBps:0}]}
};
function pay(rules:PayrollRulePack, monthlySalaryCents:string, admissionDate='2020-12-01',dependentCount=0) {
  return calculatePayroll({competence,employees:[{employeeId:'E',monthlySalaryCents,admissionDate,dependentCount,
    events:rules.rubrics.map(r=>({rubricCode:r.code}))}]},rules).employees[0]!;
}
test('IRRF 2026, Receita examples 3 and 4 use the stated contribution as fixture, not a current INSS calculation',()=>{
  const example:PayrollRulePack={...pack,
    socialSecurity:{bands:[{upToCents:null,rateBps:1400,deductionCents:'19040'}]},
    incomeTax:{bands:[{upToCents:'466468',rateBps:2250,deductionCents:'67549'},{upToCents:null,rateBps:2750,deductionCents:'90873'}],
      dependentDeductionCents:'18959',useSimplifiedDeduction:true,simplifiedDeductionCents:'60720',
      reduction:{fullUntilCents:'500000',endCents:'735000',maximumCents:'31289',interceptCents:'97862',slopeMillionths:133145}}};
  const low=pay(example,'500000');
  assert.equal(low.incomeTaxBaseCents,'439280');
  assert.equal(low.incomeTaxCents,'0');
  const middle=pay(example,'600000');
  assert.equal(middle.incomeTaxBaseCents,'535040');
  assert.equal(middle.incomeTaxReductionCents,'17975');
  assert.equal(middle.incomeTaxCents,'38288');
  assert.equal(pay(example,'600000',undefined,1).incomeTaxBaseCents,'516081');
  assert.equal(pay(example,'735001').incomeTaxReductionCents,'0');
});
test('INSS marginal mode sums brackets then rounds, with the configured cap',()=>{
  const mock:PayrollRulePack={...pack,socialSecurity:{method:'MARGINAL',maxBaseCents:'300000',
    bands:[{upToCents:'100000',rateBps:750},{upToCents:null,rateBps:900}]}};
  assert.equal(pay(mock,'200000').socialSecurityCents,'16500');
  assert.equal(pay(mock,'500000').socialSecurityCents,'25500');
});
test('admission mid-month requires a specified rule and never pays a later hire',()=>{
  assert.throws(()=>pay(pack,'310000','2027-01-01'),/Admissão/);
  assert.throws(()=>pay(pack,'310000','2026-12-17'),/admissionProration/);
  assert.equal(pay({...pack,admissionProration:'CALENDAR_DAYS'},'310000','2026-12-17').grossEarningsCents,'150000');
  assert.equal(pay({...pack,admissionProration:'FIXED_30'},'300000','2026-12-17').grossEarningsCents,'150000');
});
test('salary advance is a deduction, not a second reduction of contribution bases',()=>{
  const result=pay({...pack,rubrics:[{code:'ADV',description:'Adiantamento',method:'FIXED',fixedAmountCents:'90000',nature:'DEDUCTION',incidences:{}}]},'300000');
  assert.equal(result.netPayCents,'210000');
  assert.equal(result.fgtsBaseCents,'300000');
});
test('exact vacation third and thirteenth advance before taxes',()=>{
  assert.equal(calculateVacation({monthlyRemunerationCents:'300000',days:30,additionalFractionDivisor:3,divisor:30}).grossCents,'400000');
  const thirteenth=calculateThirteenth({remunerationCents:'300000',avos:10,annualDivisor:12,advancePaidCents:'125000'});
  assert.equal(thirteenth.balanceBeforeTaxesCents,'125000');
  assert.throws(()=>calculateThirteenth({remunerationCents:'300000',avos:10,annualDivisor:12,advancePaidCents:'250001'}));
});
test('termination blocks excess thirteenth months',()=>{
  assert.throws(()=>calculateTermination({employeeId:'E',monthlyRemunerationCents:'100000',workedDays:0,thirteenthAvos:13,vacationDays:0,noticeDays:0,averageVariableCents:0},
    {components:[{code:'13',nature:'EARNING',method:'THIRTEENTH_PRORATA',description:'Proporcional',annualDivisor:12}]}),/thirteenthAvos/);
});
test('seniority bonuses respect thresholds, intervals and caps at competence end',()=>{
  for(const interval of [24,36,60]){
    const rule:PayrollRulePack={...pack,rubrics:[{code:'ATS',description:'Adicional',method:'PERCENTAGE_OF_SALARY',nature:'EARNING',
      minimumServiceMonths:interval,repeatEveryMonths:interval,maximumOccurrences:2,rateBps:200,incidences:{fgts:true}}]};
    const hireYear=2026-interval/12;
    assert.equal(pay(rule,'300000',(hireYear+1)+'-01-01').grossEarningsCents,'300000');
    assert.equal(pay(rule,'300000',hireYear+'-12-01').grossEarningsCents,'306000');
    assert.equal(pay(rule,'300000','2001-01-01').grossEarningsCents,'312000');
  }
});
test('collective progression can select only the highest service threshold',()=>{
  const salary=calculateCollectiveSalary({currentSalaryCents:'300000',admissionDate:'2020-12-01',effectiveDate:'2026-12-01',
    rules:{progressionMode:'HIGHEST_THRESHOLD',progressions:[{code:'B',minimumServiceMonths:24,adjustmentBps:200},{code:'Q',minimumServiceMonths:60,adjustmentBps:500}]}});
  assert.equal(salary.newSalaryCents,'315000');
  assert.deepEqual(salary.appliedProgressions,['Q']);
});

test('Simples / Anexo I: base consolidada e alíquota de 5,32% do exemplo do PGDAS-D',()=>{
  const rules: FiscalRule[]=[{method:'SIMPLES_PROGRESSIVE',code:'COMERCIO',taxCode:'DAS',bands:[
    {upToCents:'18000000',rateBps:400},{upToCents:'36000000',rateBps:730,deductionCents:'594000'}
  ]}];
  function calculate(amounts:string[],share=0){
    return calculateFiscal({competence:'2026-01',regimeCode:'SIMPLES',jurisdiction:{type:'FEDERAL',code:'BR'},
      items:amounts.map((amountCents,i)=>({lineId:String(i),ruleCode:'COMERCIO',amountCents,rbt12Cents:'30000000'}))},
      {schemaVersion:1,currency:'BRL',rules:rules.map(r=>({...r,excludedShareBps:share}))});
  }
  assert.equal(calculate(['10000000']).netTaxCents,'532000');
  assert.equal(calculate(['10','10']).netTaxCents,'1');
  for(const share of [0,1000,3500]){
    const single=calculate(['10000000'],share);
    const split=calculate(['10','10','9999980'],share);
    assert.equal(split.netTaxCents,single.netTaxCents);
    assert.ok(split.lines.every(l=>BigInt(l.taxCents)>=0n));
  }
});
test('Lucro presumido: base e IRPJ não variam com o fracionamento da receita na mesma regra',()=>{
  const rule:FiscalRule={method:'PRESUMPTIVE',code:'COMERCIO',taxCode:'IRPJ',presumptionRateBps:800,rateBps:1500,
    additionalThresholdCents:'6000000',additionalRateBps:1000};
  assert.equal(fiscal([rule],['100000000']).netTaxCents,'1400000');
  assert.equal(fiscal([rule],['50','50']).netTaxCents,'1');
  assert.equal(fiscal([rule],['50','50','99999900']).netTaxCents,'1400000');
});
