import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// Independent expectations, in cents. No production names, payroll data or identities.
export const cases=[
  // Sales, prior 12 months, DAS, gross, advance paid, INSS, IRRF, FGTS, net.
  ['A','2026-01',10000000,30000000,532000,400000,0,36858,0,32000,363142],
  ['B','2026-01',1000000,12000000,40000,600000,0,64150,38511,48000,497339],
  ['A','2026-02',7000000,35000000,392200,400000,100000,36858,0,32000,263142],
  ['B','2026-02',1200000,12000000,48000,600000,120000,64150,38511,48000,377339]
].map(([company,competence,sales,rbt,das,gross,advance,inss,irrf,fgts,net])=>({
  company,competence,sales,rbt,das,gross,advance,inss,irrf,fgts,net,
  deductions:inss+irrf+advance,posted:sales+das+gross+fgts+advance,
  income:sales-das-gross-fgts
}));

export async function verify2026({db,one,engine,tenant,user,as,reviewer,dashboard,example,rules,root,key,seed}){
  const payConfig=example('payroll-rule-pack.template.json');
  payConfig.employerRates={cppBps:0,thirdPartyBps:0,ratBps:0,fapTenThousandths:10000};
  payConfig.events.proLabore.cppBps=0;
  const payrollPack=await rules('PAYROLL',payConfig);
  const fiscalPack=await rules('FISCAL',{currency:'BRL',rules:[{
    code:'COMERCIO',method:'SIMPLES_PROGRESSIVE',match:{operation:'REVENDA'},taxCode:'DAS',revenueLimitCents:'480000000',
    bands:[{upToCents:'18000000',rateBps:400,deductionCents:'0'},
      {upToCents:'36000000',rateBps:730,deductionCents:'594000'},
      {upToCents:'72000000',rateBps:950,deductionCents:'1386000'},
      {upToCents:'180000000',rateBps:1070,deductionCents:'2250000'},
      {upToCents:'360000000',rateBps:1430,deductionCents:'8730000'},
      {upToCents:null,rateBps:1900,deductionCents:'37800000'}]
  }]});
  const chart={};
  for(const [name,accountType] of Object.entries({cash:'ASSET',advance:'ASSET',sales:'REVENUE',das:'EXPENSE',tax:'LIABILITY',
    salary:'EXPENSE',fund:'EXPENSE',payable:'LIABILITY',retained:'LIABILITY',fgts:'LIABILITY'})){
    chart[name]=seed?.accounts[name][0]??key+'.'+name;
    await engine.createChartAccount({accountCode:chart[name],accountName:seed?.accounts[name][1]??name,accountType,
      normalSide:['ASSET','EXPENSE'].includes(accountType)?'DEBIT':'CREDIT'});
  }
  const directory={};
  const references=[];
  for(const c of periods){
    const {company,competence,sales,rbt,das,advance,inss,irrf,fgts,net,posted}=c;
    if(!directory[company]){
      const name=seed?.companies[company].name??'Controle '+company;
      const account=await one("INSERT INTO crm.client_accounts(tenant_id,legal_name) VALUES($1,$2) RETURNING id",[tenant,name]);
      const {id}=await one("INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name) VALUES($1,$2,$3,$4) RETURNING id",
        [tenant,account.id,seed?.companies[company].cnpj??(company==='A'?'11222333000181':'11444777000161'),name]);
      const payrollCode=key+company;
      const employer=await engine.createPayrollEmployer({establishmentId:id,payrollCode});
      const employee=await engine.createPayrollEmployee(employer.id,{fullName:'Teste '+company,employeeCode:payrollCode,
        cpf:company==='A'?'52998224725':'11144477735',admissionDate:'2025-01-01',monthlySalaryCents:String(c.gross),categoryCode:'CLT'});
      directory[company]={id,payrollCode,employerId:employer.id,employeeId:employee.id};
      await db.query('INSERT INTO engine.calculation_defaults(tenant_id,establishment_id,preferences,updated_by) VALUES($1,$2,$3::jsonb,$4)',
        [tenant,id,JSON.stringify({fiscalPack,regimeCode:'SIMPLES',jurisdictionType:'FEDERAL',jurisdictionCode:'BR'}),user]);
    }
    const {id:establishmentId,payrollCode}=directory[company];
    const period={establishmentId,competence};
    const entryDate=new Date(Date.UTC(2026,Number(competence.slice(-2)),0)).toISOString().slice(0,10);
    async function review(fn){
      await as(reviewer);
      try{await fn();}finally{await as(user);}
    }
    async function post(draft){
      await review(()=>engine.approveJournal(reviewer,draft.journalEntry.id));
      await engine.postJournal(user,draft.journalEntry.id);
    }
    async function book(name,amount,debit,credit){
      await post(await engine.validateJournal(user,{...period,entryDate,description:name,lines:[
        {accountCode:chart[debit],debitCents:String(amount),creditCents:'0'},
        {accountCode:chart[credit],debitCents:'0',creditCents:String(amount)}
      ]}));
    }
    const panel=await closePayroll({engine,directory,payrollPack,dashboard,as,user,reviewer,key},c);
    const tag=key+company+competence;
    const source=seed?await seed.upload(c,tag):await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
      VALUES($1,$2,'movimento.xml','application/xml',1,$3,'FISCAL','clean') RETURNING id,sha256`,[tenant,tag,String(periods.indexOf(c)+1).repeat(64)]);
    const batch=await engine.createFiscalDocumentBatch(user,{...period,documents:[{sourceDocumentId:source.id,documentType:'OTHER',
      documentKey:tag,issuedAt:entryDate,competence,grossAmountCents:String(sales),contentHash:source.sha256,normalizedPayload:{metadata:{operation:'REVENDA'}}}]});
    const doc=(await engine.listFiscalDocuments({batchId:batch.id}))[0];
    await review(()=>engine.reviewFiscalDocument(reviewer,doc.id,'validated'));
    const withHistory={...period,rbt12Cents:String(rbt)};
    const preview=await dashboard.fiscal(withHistory);
    assert.equal(preview.fiscal.taxes[0]?.tax,String(das),JSON.stringify(preview.fiscal.notices));
    assert.equal(preview.fiscal.taxes[0].status,'preview');
    assert.equal(preview.portfolio.find(r=>r.id===establishmentId)?.payable,null);
    const tax=await engine.calculateFiscal(user,{...withHistory,rulePackCode:fiscalPack,taxCode:'DAS',regimeCode:'SIMPLES',
      jurisdiction:{type:'FEDERAL',code:'BR'},useBatchItems:true,documentBatchId:batch.id});
    assert.equal(tax.result.netTaxCents,String(das));
    const assessment=await one('SELECT id FROM tax.assessments WHERE tenant_id=$1 AND execution_id=$2',[tenant,tax.executionId]);
    await review(()=>engine.approveTaxAssessment(reviewer,assessment.id));
    await engine.closeFiscalPeriod(user,period);
    await book('Vendas à vista',sales,'cash','sales');
    if(advance)await book('Adiantamento pago',advance,'advance','cash');
    await post(await engine.createFiscalJournalDraft(user,assessment.id,{entryDate,debitAccountCode:chart.das,creditAccountCode:chart.tax}));
    for(const run of panel.runs){
      if(BigInt(run.gross)+BigInt(run.charges)===0n)continue;
      await post(await engine.createPayrollJournalDraft(user,run.id,{entryDate,salaryExpenseAccount:chart.salary,
      employerChargeExpenseAccount:chart.fund,netPayableAccount:chart.payable,deductionsPayableAccount:chart.retained,
      employerChargesPayableAccount:chart.fgts,advanceAccount:chart.advance}));
    }
    const balance=await engine.buildTrialBalance(period);
    assert.equal(balance.totalDebitsCents,String(posted));
    assert.equal(balance.totalCreditsCents,String(posted));
    assert.equal(balance.balanced,true);
    const through=periods.filter(x=>x.company===company&&x.competence<=competence);
    const accumulate=field=>through.reduce((s,r)=>s+r[field],0);
    const cash=balance.accounts.find(r=>r.accountCode===chart.cash);
    assert.equal(balance.cumulativeDebitsCents,String(accumulate('posted')));
    assert.equal(cash.balanceCents,String(accumulate('sales')-accumulate('advance')));
    assert.equal(cash.openingBalanceCents,String(BigInt(cash.balanceCents)-BigInt(sales-advance)));
    const line=(name,sign=1)=>({lineCode:name,label:seed?.accounts[name][1]??name,lineType:'DETAIL',accountCodes:[chart[name]],sign});
    await assert.rejects(engine.calculateStatement(user,{...period,statementType:'INCOME_STATEMENT',
      mapping:[{...line('sales'),accountCodes:['INEXISTENTE-'+key]}]}),{status:400});
    for(const [statementType,mapping,expected] of [
      ['INCOME_STATEMENT',[line('sales'),line('das',-1),line('salary',-1),line('fund',-1)],c.income],
      ['CASH_FLOW',[line('cash')],sales-advance],
      ['BALANCE_SHEET',[line('cash'),line('advance'),line('payable',-1),line('retained',-1),line('fgts',-1),line('tax',-1),
        line('sales',-1),line('das'),line('salary'),line('fund')],0]
    ]){
      const statement=await engine.calculateStatement(user,{...period,statementType,mapping,
        ...(statementType==='BALANCE_SHEET'?{}:{periodStart:competence})});
      assert.equal(statement.result.totalCents,String(expected),statementType);
      await review(()=>engine.approveAccountingExecution(reviewer,statement.executionId));
    }
    await engine.closeAccountingPeriod(user,period);
    const reference=periodReference(c,directory[company],chart);
    if(company==='A'&&competence==='2026-01'){
      const sample=example('period-reference-2026.json');
      sample.establishmentId=establishmentId;
      sample.payroll[0].employerCode=payrollCode;
      for(const account of sample.accounts)account.accountCode=chart[account.accountCode];
      assert.deepEqual(sample,reference);
    }
    const checked=await engine.compareClosedPeriod({...period,reference});
    assert.deepEqual(checked.differences,[]);
    assert.equal(checked.checked,reference.accounts.length*2+2+7*reference.payroll.length);
    references.push({company,reference});
    console.log(company,competence,'INSS',inss,'IRRF',irrf,'FGTS',fgts,'líquido',net,'DAS',das,'D=C',posted,'campos',checked.checked);
  }
  const output=[];
  for(const c of periods){
    const {id}=directory[c.company];
    const q={establishmentId:id,competence:c.competence};
    const pay=await dashboard.payroll(q),tax=await dashboard.fiscal(q),books=await dashboard.accounting(q);
    assert.equal(pay.runs.length,Object.keys(c.runs).length);
    const run=pay.runs.find(r=>r.type==='MONTHLY');
    assert.equal(run.net,String(c.runs.MONTHLY[0]));
    assert.equal(run.items[0].advance,String(c.advance));
    assert.equal(tax.fiscal.taxes.length,1);
    assert.deepEqual([tax.fiscal.gross,tax.fiscal.taxes[0].tax],[c.sales,c.das].map(String));
    for(const k of ['debit','credit']){
      for(const list of [books.accounting.accounts,books.accounting.entries,books.ledger]){
        assert.equal(list.reduce((total,row)=>total+BigInt(row[k]),0n),BigInt(c.posted));
      }
    }
    const isolatedIds=Object.values(directory).map(o=>o.id);
    for(const data of [pay,tax,books]){
      data.companies=data.companies.filter(o=>isolatedIds.includes(o.id));
      data.portfolio=data.portfolio.filter(o=>isolatedIds.includes(o.id));
      assert.equal(data.company.id,id);
      assert.equal(data.competence,c.competence);
      assert.equal(data.companies.length,2);
      const included=data===pay?isolatedIds:periods.filter(p=>p.competence===c.competence).map(p=>directory[p.company].id);
      assert.deepEqual(data.portfolio.map(r=>r.id).sort(),[...included].sort());
    }
    const row=d=>d.portfolio.find(r=>r.id===id);
    assert.equal(row(pay).net,run.net);
    assert.deepEqual([row(pay).inss,row(pay).irrf,row(pay).fgts],[c.inss,c.irrf,c.fgts].map(String));
    assert.equal(row(tax).gross,tax.fiscal.gross);
    assert.equal(row(tax).payable,tax.fiscal.taxes[0].tax);
    assert.deepEqual([row(books).debit,row(books).credit],[c.posted,c.posted].map(String));
    output.push({company:c.company,competence:c.competence,payroll:pay,fiscal:tax,accounting:books});
  }
  if(seed)return {directory,chart,fiscalPack,payrollPack,references};
  if(process.env.ORBE_TEST_DASHBOARDS==='1'){
    await mkdir(resolve(root,'.tmp'),{recursive:true});
    await writeFile(resolve(root,'.tmp/controls-2026.json'),JSON.stringify(output));
  }
}

// Closed payroll periods exercise mixed run types and distinct employees.
// Each tuple is net pay, INSS, IRRF and FGTS in cents.
export const extraPayroll=[
 {company:'A',competence:'2026-04',runs:{VACATION:[466272,54816,12245,42666],MONTHLY:[0,0,0,0]}},
 {company:'A',competence:'2026-06',runs:{TERMINATION:[635531,31136,0,32000],MONTHLY:[263142,36858,0,32000]}},
 {company:'B',competence:'2026-11',runs:{THIRTEENTH:[300000,0,0,24000],MONTHLY:[497339,64150,38511,48000]}},
 {company:'B',competence:'2026-12',runs:{THIRTEENTH:[197339,64150,38511,24000],MONTHLY:[497339,64150,38511,48000],
   PRO_LABORE:[495998,66000,38002,0]}}
];

async function closePayroll({engine,directory,payrollPack,dashboard,as,user,reviewer,key},c){
  const inspect=async fn=>{
    await as(reviewer);
    try{return await fn();}finally{await as(user);}
  };
  const {employerId,employeeId,id}=directory[c.company];
  const {competence}=c;
  const base={employerId,competence,rulePackCode:payrollPack};
  const close=async (runType,input)=>{
    const data={...base,runType,employees:[{employeeId,...input}]};
    const r=runType==='MONTHLY'?await engine.calculatePayroll(user,data):await engine.calculateSpecialPayroll(user,data);
    assert.equal(r.result.totalNetCents,String(c.runs[runType][0]),competence+' '+runType);
    await inspect(()=>engine.approvePayrollRun(reviewer,r.payrollRun.id));
    await engine.closePayrollRun(user,r.payrollRun.id,runType==='TERMINATION');
  };
  if(c.runs.VACATION){
    const leave=await engine.createLeavePeriod(user,employeeId,{leaveType:'VACATION',startsOn:'2026-04-01',endsOn:'2026-04-30',requestedDays:30});
    await inspect(()=>engine.reviewLeavePeriod(reviewer,leave.id,'approved'));
    await close('VACATION',{days:30});
  }
  if(c.runs.TERMINATION){
    await close('TERMINATION',{terminationCode:'EXEMPLO_REVISAO',terminationDate:'2026-06-15',automaticDates:true,noticeDays:0,vacationDays:15});
    const hired=await engine.createPayrollEmployee(employerId,{employeeCode:'ADM-'+key,fullName:'Admissão de controle',cpf:'12345678909',
      admissionDate:'2026-06-16',monthlySalaryCents:'800000',categoryCode:'CLT'});
    await close('MONTHLY',{employeeId:hired.id,events:[],advancePaidCents:'100000'});
  }else await close('MONTHLY',{events:[],advancePaidCents:String(c.advance)});
  if(c.runs.THIRTEENTH)await close('THIRTEENTH',{installment:competence==='2026-11'?'ADVANCE':'FINAL',avos:12});
  if(c.runs.PRO_LABORE){
    const partner=await engine.createPayrollEmployee(employerId,{employeeCode:'SOC-'+key,fullName:'Sócio de controle',cpf:'98765432100',
      admissionDate:'2026-12-01',monthlySalaryCents:'0',categoryCode:'PRO_LABORE'});
    await close('PRO_LABORE',{employeeId:partner.id,grossCents:'600000'});
  }
  await engine.closePayrollPeriod(user,{employerId,competence});
  const pay=await dashboard.payroll({establishmentId:id,competence});
  const ids=Object.values(directory).map(v=>v.id);
  pay.companies=pay.companies.filter(v=>ids.includes(v.id));
  pay.portfolio=pay.portfolio.filter(v=>ids.includes(v.id));
  assert.equal(pay.runs.length,Object.keys(c.runs).length);
  for(const [type,expected] of Object.entries(c.runs)){
    const r=pay.runs.find(v=>v.type===type);
    assert.equal(r.status,'closed');
    assert.equal(r.items.length,1);
    const [item]=r.items;
    assert.equal(r.net,item.net);
    assert.deepEqual([item.net,item.inss,item.irrf,item.fgts],expected.map(String),competence+' '+type);
  }
  const row=pay.portfolio.find(v=>v.id===id);
  const expectedTotal=index=>String(Object.values(c.runs).reduce((v,arr)=>v+arr[index],0));
  assert.equal(row.net,String(c.runs.MONTHLY[0]));
  assert.deepEqual([row.inss,row.irrf,row.fgts],[1,2,3].map(expectedTotal));
  return pay;
}

// Additional sales are independent examples for each of the four special payroll periods.
// The first 13th salary installment is posted as an advance and cleared at settlement.
const specialFinance={
  '2026-04':{sales:6000000,rbt:42000000,das:372000},
  '2026-06':{sales:5000000,rbt:45000000,das:321000,advance:100000},
  '2026-11':{sales:1200000,rbt:4200000,das:48000,granted:300000},
  '2026-12':{sales:2400000,rbt:3400000,das:96000,settled:300000}
};
export const periods=[
  ...cases.map(c=>({...c,granted:0,settled:0,runs:{MONTHLY:[c.net,c.inss,c.irrf,c.fgts]}})),
  ...extraPayroll.map(c=>{
    const {sales,rbt,das,advance=0,granted=0,settled=0}=specialFinance[c.competence];
    const total=i=>Object.values(c.runs).reduce((sum,arr)=>sum+arr[i],0);
    const [net,inss,irrf,fgts]=[0,1,2,3].map(total);
    const gross=net+inss+irrf+advance+settled;
    return {...c,sales,rbt,das,advance,granted,settled,net,inss,irrf,fgts,gross,
      posted:sales+das+gross+fgts+advance,income:sales-das-gross+granted-fgts};
  })
];

export function periodReference(c,{id:establishmentId,payrollCode},chart){
  const {competence,sales,das,gross,advance,inss,irrf,fgts,net,granted,settled}=c;
  const period={establishmentId,competence};
  const account=(name,d=0,cr=0)=>({accountCode:chart[name],debitCents:String(d),creditCents:String(cr)});
  return {schemaVersion:1,...period,accounts:[account('cash',sales,advance),account('sales',0,sales),
    account('das',das),account('tax',0,das),account('salary',gross-granted),account('fund',fgts),account('payable',0,net),
    account('retained',0,inss+irrf),account('fgts',0,fgts),...(advance||granted||settled?[account('advance',advance+granted,advance+settled)]:[])],
    taxes:[{taxCode:'DAS',taxCents:String(das),creditsCents:'0'}],
    payroll:Object.entries(c.runs).map(([runType,[liquid,social,tax,fund]])=>{
      const deductions=social+tax+(runType==='MONTHLY'?advance:runType==='THIRTEENTH'?settled:0);
      return {employerCode:payrollCode,runType,grossCents:String(liquid+deductions),deductionsCents:String(deductions),
        netCents:String(liquid),chargesCents:String(fund),inssCents:String(social),irrfCents:String(tax),fgtsCents:String(fund)};
    })};
}
