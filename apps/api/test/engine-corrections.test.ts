import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculatePayroll, hourlyDivisorFor, type PayrollEvent, type PayrollRubric, type PayrollRulePack } from '../src/engines/payroll/payroll.engine.js';
import { partnerNet, terminationNet, thirteenthNet, vacationNet, vacationShift, vacationTaxPlan } from '../src/engines/payroll/settlement.js';
import { vacationParts } from '../src/engines/payroll/vacation-split.js';
import { checkPayrollConfig } from '../src/engines/payroll/validate-config.js';
import { calculateFiscal, type FiscalRule } from '../src/engines/fiscal/fiscal.engine.js';
import { simplesWarnings, validateSimples } from '../src/engines/fiscal/validate-simples.js';
import { reconcileExact, statementCoverage } from '../src/engines/accounting/accounting.engine.js';
import { EnginesService } from '../src/engines/engines.service.js';
import { statementSnapshot, statementReviews, type StatementInput } from '../src/engines/accounting/period-review.js';

const example = JSON.parse(readFileSync(new URL('../../../docs/examples/department-engines/payroll-rule-pack.template.json', import.meta.url), 'utf8'));
const yes = {socialSecurity:true, incomeTax:true, fgts:true};
const none = {socialSecurity:false, incomeTax:false, fgts:false};
const rubric = (data:Partial<PayrollRubric> & {code:string}):PayrollRubric =>
  ({description:data.code, nature:'EARNING', method:'FIXED', incidences:yes, ...data});
const monthly = (salary:number, rubrics:PayrollRubric[], events:PayrollEvent[], competence = '2026-06') => {
  const pack:PayrollRulePack = {...example, rubrics};
  checkPayrollConfig(pack);
  return calculatePayroll({competence, employees:[{employeeId:'A', monthlySalaryCents:salary, events}]}, pack);
};

test('saldo de salário: mês inteiro paga o salário com 28, 30 ou 31 dias', () => {
  const profile = example.events.terminationProfiles[0];
  const balance = (workedDays:number, monthDays?:number) => terminationNet(
    {employeeId:'A', workedDays, monthDays, thirteenthAvos:0, vacationDays:0, noticeDays:0}, 300000, example, profile).lines[0]!.amountCents;
  assert.equal(balance(31, 31), '300000');
  assert.equal(balance(28, 28), '300000');
  assert.equal(balance(29, 29), '300000');
  assert.equal(balance(30, 30), '300000');
  assert.equal(balance(30, 31), '300000');
  assert.equal(balance(15, 31), '150000');
  assert.equal(balance(27, 28), '270000');
  assert.equal(balance(31), '300000');
  assert.throws(() => balance(29, 28), /dias do mês/);
});

test('falta reduz INSS, IRRF e FGTS somente quando o pacote declara reducesBases', () => {
  const absence = rubric({code:'FALTA', nature:'DEDUCTION', reducesBases:true});
  const result = monthly(400000, [absence], [{rubricCode:'FALTA', valueCents:40000}]);
  const employee = result.employees[0]!;
  assert.deepEqual([employee.socialSecurityBaseCents, employee.socialSecurityCents, employee.fgtsEmployerChargeCents], ['360000', '32058', '28800']);
  assert.equal(employee.netPayCents, '327942');
  assert.equal('warnings' in result, false);

  // Packages approved before this option keep their result and ask for a review.
  const old:PayrollRulePack = {...example, rubrics:[rubric({code:'FALTA', nature:'DEDUCTION'})]};
  const kept = calculatePayroll({competence:'2026-06', employees:[{employeeId:'A', monthlySalaryCents:400000,
    events:[{rubricCode:'FALTA', valueCents:40000}]}]}, old);
  assert.equal(kept.employees[0]!.socialSecurityCents, '36858');
  assert.match(kept.warnings![0]!, /reducesBases/);
  assert.throws(() => checkPayrollConfig(old), /rubrics/);
  assert.throws(() => monthly(100000, [absence], [{rubricCode:'FALTA', valueCents:100001}]), /superam a base/);
});

test('pensão alimentícia deduz a base do IRRF e não altera INSS nem FGTS', () => {
  const alimony = rubric({code:'PENSAO', nature:'DEDUCTION', incidences:none, incomeTaxDeduction:true});
  const employee = monthly(1000000, [alimony], [{rubricCode:'PENSAO', valueCents:200000}]).employees[0]!;
  assert.equal(employee.socialSecurityCents, '98807');
  assert.equal(employee.incomeTaxCents, '101955');
  assert.equal(employee.netPayCents, '599238');
  assert.equal(employee.alimonyCents, '200000');
});

test('pensão também vale para 13º, férias, rescisão e pró-labore', () => {
  const alimonyCents = 200000;
  const annual = thirteenthNet({employeeId:'A', avos:12, alimonyCents}, 1000000, example, example.events.thirteenth);
  assert.deepEqual([annual.incomeTaxCents, annual.netCents], ['101955', '599238']);
  assert.ok(Number(vacationNet({employeeId:'A', days:30, alimonyCents}, 900000, example, example.events.vacation).incomeTaxCents)
    < Number(vacationNet({employeeId:'A', days:30}, 900000, example, example.events.vacation).incomeTaxCents));
  assert.equal(partnerNet({employeeId:'A', grossCents:1000000, alimonyCents}, example, example.events.proLabore).alimonyCents, '200000');
  const leave = {employeeId:'A', workedDays:30, thirteenthAvos:12, vacationDays:0, noticeDays:0};
  const run = (extra:object) => terminationNet({...leave, ...extra}, 1000000, example, example.events.terminationProfiles[0]);
  const plain = run({}), both = run({alimonyCents, alimonyThirteenthCents:100000});
  // 27,5% of 2.000 on the balance and of 1.000 on the thirteenth salary.
  assert.equal(Number(plain.incomeTaxCents) - Number(both.incomeTaxCents), 55000 + 27500);
  assert.equal(Number(plain.netCents) - Number(both.netCents), 300000 - 82500);
  assert.throws(() => vacationNet({employeeId:'A', days:30, alimonyThirteenthCents:1}, 900000, example, example.events.vacation), /sem 13º/);
});

test('hora extra considera os adicionais que integram o valor-hora', () => {
  const hazard = rubric({code:'PERIC', method:'PERCENTAGE_OF_SALARY', rateBps:3000, overtimeBase:true});
  const overtime = rubric({code:'HE50', method:'OVERTIME', hourlyDivisor:220, multiplierBps:15000});
  const events = [{rubricCode:'HE50', quantityMilli:10000}, {rubricCode:'PERIC'}];
  const amount = (list:PayrollRubric[]) => monthly(300000, list, events).employees[0]!.lines.find(l => l.rubricCode === 'HE50')!.amountCents;
  assert.equal(amount([hazard, overtime]), '26591');
  assert.equal(amount([{...hazard, overtimeBase:false}, overtime]), '20455');
  assert.throws(() => checkPayrollConfig({...example, rubrics:[{...overtime, overtimeBase:true}]}), /rubrics/);
});

test('divisor de horas pode mudar no meio do mês e exige a data trabalhada', () => {
  const overtime = rubric({code:'HE50', method:'OVERTIME', hourlyDivisor:220, multiplierBps:15000,
    hourlyDivisors:[{validFrom:'2026-12-16', divisor:210}, {validFrom:'2027-12-16', divisor:200}]});
  const run = (competence:string, events:PayrollEvent[]) => monthly(300000, [overtime], events, competence).employees[0]!.lines.slice(1).map(l => l.amountCents);
  const event = (workDate?:string) => ({rubricCode:'HE50', quantityMilli:10000, workDate});
  assert.deepEqual(run('2026-12', [event('2026-12-15'), event('2026-12-16')]), ['20455', '21429']);
  assert.deepEqual(run('2026-11', [event()]), ['20455']);
  assert.deepEqual(run('2027-03', [event('')]), ['21429']);
  assert.equal(hourlyDivisorFor(overtime, '2028-01'), 200);
  const temporary={...overtime,hourlyDivisors:[{validFrom:'2026-12-10',divisor:210},{validFrom:'2026-12-20',divisor:220}]};
  assert.throws(()=>hourlyDivisorFor(temporary,'2026-12'),/data trabalhada/);
  assert.equal(hourlyDivisorFor(temporary,'2026-12','2026-12-15'),210);
  assert.equal(hourlyDivisorFor(temporary,'2026-12','2026-12-21'),220);
  assert.throws(() => run('2026-12', [event()]), /data trabalhada/);
  assert.throws(() => run('2026-12', [event('2026-11-30')]), /competência/);
  assert.throws(() => checkPayrollConfig({...example, rubrics:[{...overtime, hourlyDivisors:[...overtime.hourlyDivisors!].reverse()}]}), /rubrics/);
});

test('férias em mais de um mês retêm o IRRF do recibo inteiro', () => {
  assert.deepEqual(vacationParts('2026-11-26', '2026-12-15'), [{competence:'2026-11', days:5}, {competence:'2026-12', days:15}]);
  assert.deepEqual(vacationParts('2026-01-31', '2026-03-01').map(p => p.days), [1, 28, 1]);
  assert.deepEqual(vacationParts('2026-12-20', '2027-01-08').map(p => p.competence), ['2026-12', '2027-01']);
  assert.throws(() => vacationParts('2026-12-02', '2026-12-01'));

  const config = example.events.vacation;
  const parts = [{competence:'2026-06', days:10}, {competence:'2026-07', days:20}];
  const plan = vacationTaxPlan({employeeId:'A'}, 900000, example, config, parts);
  // INSS by month: 36.858 on 4.000 and 92.151 on 8.000 (cents). IRRF once: (12.000 - 1.290,09) x 27,5% - 908,73 = 2.036,50.
  assert.equal(plan.incomeTaxCents, '203650');
  const net = (index:number, salary = 900000) => vacationNet({employeeId:'A', days:parts[index]!.days, tax:{plan, index}}, salary, example, config);
  assert.equal(Number(net(0).incomeTaxCents) + Number(net(1).incomeTaxCents), 203650);
  assert.equal(vacationTaxPlan({employeeId:'A'}, 900000, example, config, [{competence:'2026-06', days:30}]).incomeTaxCents,
    vacationNet({employeeId:'A', days:30}, 900000, example, config).incomeTaxCents);

  // A raise in the second month taxes only the difference. A cut needs review.
  assert.ok(Number(net(1, 950000).incomeTaxCents) > Number(net(1).incomeTaxCents));
  const adjusted=net(1,1000000).details[0]!;
  assert.equal(adjusted.incomeTaxBaseCents,'796227');
  assert.equal(adjusted.adjustment?.additionalTaxCents,'22614');
  assert.equal(Number(adjusted.adjustment?.revisedBaseCents),
    Number(net(0).details[0]!.incomeTaxBaseCents)+Number(adjusted.incomeTaxBaseCents));
  assert.equal(net(1).details[0]!.adjustment,undefined);
  assert.throws(() => net(1, 800000), /diminuiu/);

  const shared = vacationTaxPlan({employeeId:'A', alimonyCents:100001}, 900000, example, config, parts);
  assert.equal(shared.parts.reduce((sum, p) => sum + Number(p.alimonyCents), 0), 100001);
});

test('reajuste no meio de férias em três meses soma o IRRF do recibo integral', () => {
  const config=example.events.vacation,parts=[1,28,1].map((days,i)=>({competence:'2026-0'+(i+1),days}));
  const plan=vacationTaxPlan({employeeId:'A'},350000,example,config,parts);
  const run=(index:number,months:number[],results:ReturnType<typeof vacationNet>[],salary=400000)=>vacationNet({employeeId:'A',days:parts[index]!.days,
    tax:{plan,index,before:vacationShift(plan,months.map((m,i)=>({index:m,result:results[i]!})))}},salary,example,config);
  const first=run(0,[],[],350000);
  // The whole receipt at the salaries actually paid: 1 day at 3.500 and 29 days at 4.000.
  const paid=(results:ReturnType<typeof vacationNet>[])=>results.reduce((n,r)=>n+Number(r.incomeTaxCents),0);
  const lines=(results:ReturnType<typeof vacationNet>[])=>results.flatMap(r=>r.lines).reduce((n,l)=>n+Number(l.amountCents),0);
  for(const [a,b] of [[1,2],[2,1]] as const){
    const second=run(a,[0],[first]),third=run(b,[0,a],[first,second]),all=[first,second,third];
    const details=all.map(r=>r.details[0]!),inss=details.reduce((n,d)=>n+Number(d.socialSecurityCents),0);
    const whole=vacationTaxPlan({employeeId:'A'},350000,example,config,parts);
    assert.ok(lines(all)>Number(whole.grossCents));
    assert.equal(paid(all),11337);
    assert.equal(details.reduce((n,d)=>n+Number(d.incomeTaxBaseCents),0),Number(third.details[0]!.adjustment!.revisedBaseCents));
    assert.ok(inss>0);
  }
});

test('a revisão aberta identifica contas novas mesmo sem alteração nas linhas mapeadas',async()=>{
  const input:StatementInput={statementType:'BALANCE_SHEET',competence:'2026-12',establishmentId:'X',
    mapping:['1','2'].map(code=>({lineCode:code,label:'Conta '+code,lineType:'DETAIL',accountCodes:[code]}))};
  const pair=(a:string,b:string)=>[a,b].map((code,i)=>({id:code,accountCode:code,normalSide:i?'CREDIT':'DEBIT',
    debitCents:i?'0':'10000',creditCents:i?'10000':'0',entry:a,date:'2026-12-02',reference:null}));
  const ledger=pair('1','2');
  let closed=false;
  const db={currentTenantId:()=> 'T',query:async(sql:string)=>({
    rows:sql.includes('FROM engine.executions')?[{id:'id',status:'requires_review',closed,input,result:prior}]:
      sql.includes('FROM accounting.journal_entries')?ledger:ledger.map(l=>({code:l.accountCode,type:l.normalSide==='DEBIT'?'ASSET':'LIABILITY'}))
  })} as never;
  const prior=await statementSnapshot(db,input);
  assert.equal((await statementReviews(db,input))[0]!.stale,false);
  ledger.push(...pair('3','4'));
  const current=(await statementReviews(db,input))[0]!;
  assert.equal(current.stale,true);
  assert.match(current.warnings.join(' '),/3, 4/);
  closed=true;
  assert.deepEqual((await statementReviews(db,input))[0]!.warnings,[]);
});

test('o mês seguinte das férias usa o cálculo gravado na competência de início', async () => {
  const periods = [{id:'L', startsOn:'2026-11-26', endsOn:'2026-12-15'}];
  const split = (rows:object[], competence:string, list = periods) => {
    const db = {currentTenantId:() => 'T', query:async () => ({rows, rowCount:rows.length})};
    const service = new EnginesService(db as never, {} as never) as unknown as
      {vacationSplits(coverage:Map<string, object>, competence:string):Promise<Map<string, {index:number; plan?:unknown}>>};
    return service.vacationSplits(new Map([['E', {periods:list}]]), competence);
  };
  assert.equal((await split([], '2026-11')).get('E')!.index, 0);
  await assert.rejects(split([], '2026-12'), /Calcule primeiro/);
  await assert.rejects(split([{competence:'2026-12', plan:null}], '2026-11'), /mês seguinte/);
  const config = example.events.vacation, parts = [{competence:'2026-11', days:5}, {competence:'2026-12', days:15}];
  const plan = vacationTaxPlan({employeeId:'E'}, 900000, example, config, parts);
  const result = vacationNet({employeeId:'E', days:5, tax:{plan, index:0}}, 900000, example, config);
  assert.deepEqual((await split([{competence:'2026-11', plan, result}], '2026-12')).get('E')!.plan, plan);
  assert.equal((await split([{competence:'2026-11', plan:null}], '2026-12')).get('E')!.plan, undefined);
  assert.equal((await split([], '2026-12', [{id:'L', startsOn:'2026-12-01', endsOn:'2026-12-20'}])).size, 0);
  await assert.rejects(split([], '2026-12', [...periods, {id:'M', startsOn:'2026-12-20', endsOn:'2026-12-24'}]), /separadamente/);
});

const shares = {IRPJ:550, CSLL:350, COFINS:1274, PIS:276, CPP:4150, ICMS:3400};
const simples = (rule:Partial<FiscalRule>, rbt12Cents = '12000000') => calculateFiscal(
  {competence:'2026-06', regimeCode:'SIMPLES', jurisdiction:{type:'FEDERAL', code:'BR'}, items:[{lineId:'1', ruleCode:'S', amountCents:'10000000', rbt12Cents}]},
  {schemaVersion:1, currency:'BRL', rules:[{code:'S', method:'SIMPLES_PROGRESSIVE',
    bands:[{upToCents:null, rateBps:400, deductionCents:'0', dasSharesBps:shares}], ...rule}]});

test('ICMS por substituição sai do DAS e da partilha', () => {
  const line = simples({excludedTaxes:['ICMS']}).lines[0]!;
  assert.equal(line.taxCents, '264000');
  assert.equal(line.components.dasCPPCents, '166000');
  assert.equal('dasICMSCents' in line.components, false);
  const total = Object.entries(line.components).filter(([k]) => /^das[A-Z]+Cents$/.test(k)).reduce((sum, [, v]) => sum + Number(v), 0);
  assert.equal(total, 264000);

  // The former percentage keeps the same tax, but no longer reports a split it cannot know.
  const former = simples({excludedShareBps:3400}).lines[0]!;
  assert.equal(former.taxCents, '264000');
  assert.equal('dasCPPCents' in former.components, false);
  assert.match(String(former.components.dasBreakdownNote), /excludedTaxes/);
  assert.throws(() => simples({excludedTaxes:['ISS']}), /partilha/);
  assert.throws(() => validateSimples({code:'S', method:'SIMPLES_PROGRESSIVE', excludedTaxes:['ICMS'], bands:[{upToCents:null, rateBps:400}]}), /todas as faixas/);
});

test('Simples para quando a receita acumulada passa do limite do pacote', () => {
  const revenueLimitCents = '480000000';
  assert.equal(simples({revenueLimitCents}, '480000000').totalTaxCents, '400000');
  assert.throws(() => simples({revenueLimitCents}, '480000001'), /acima do limite/);
  assert.match(simplesWarnings({rules:[{code:'S', method:'SIMPLES_PROGRESSIVE', bands:[]}]})[0]!, /revenueLimitCents/);
  assert.deepEqual(simplesWarnings({rules:[{code:'S', method:'SIMPLES_PROGRESSIVE', bands:[], revenueLimitCents}]}), []);
});

test('conciliação escolhe a data mais próxima em qualquer ordem do extrato', () => {
  const row = (id:string, day:string) => ({id, amountCents:'10000', date:'2026-06-' + day});
  const ledger = [row('L10', '10')];
  for (const bank of [[row('B08', '08'), row('B10', '10')], [row('B10', '10'), row('B08', '08')]]) {
    const result = reconcileExact({bank, ledger, dateToleranceDays:3});
    assert.deepEqual(result.matches.map(m => [m.bankId, m.ledgerId]), [['B10', 'L10']]);
    assert.deepEqual(result.unmatchedBank, ['B08']);
  }
  const tie = reconcileExact({bank:[row('X', '09'), row('Y', '11')], ledger, dateToleranceDays:3});
  assert.equal(tie.matches.length, 0);
  assert.deepEqual(tie.ambiguous.map(a => a.reason), ['MULTIPLE_BANK_MOVEMENTS', 'MULTIPLE_BANK_MOVEMENTS']);
});

test('balanço aponta conta fora do mapa e diferença entre os lados', () => {
  const account = (accountCode:string, accountType:string, normalSide:'DEBIT'|'CREDIT', balanceCents:string) => ({accountCode, accountType, normalSide, balanceCents});
  const accounts = [account('1', 'ASSET', 'DEBIT', '120000'), account('1.9', 'ASSET', 'CREDIT', '20000'),
    account('2', 'LIABILITY', 'CREDIT', '60000'), account('3', 'REVENUE', 'CREDIT', '40000'), account('4', 'EXPENSE', 'DEBIT', '0')];
  const partial = statementCoverage('BALANCE_SHEET', accounts, new Set(['1', '1.9', '2']));
  assert.deepEqual(partial.unmappedAccounts, [{accountCode:'3', balanceCents:'40000'}]);
  assert.equal(partial.balanceDifferenceCents, '40000');
  assert.equal(partial.warnings.length, 2);
  assert.deepEqual(statementCoverage('BALANCE_SHEET', accounts, new Set(['1', '1.9', '2', '3'])).warnings, []);
  assert.deepEqual(statementCoverage('INCOME_STATEMENT', accounts, new Set(['3'])).warnings, []);
  assert.equal(statementCoverage('INCOME_STATEMENT', accounts, new Set()).unmappedAccounts.length, 1);
  assert.deepEqual(statementCoverage('CASH_FLOW', accounts, new Set()).warnings, []);
});
