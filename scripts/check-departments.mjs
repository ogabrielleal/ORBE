import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const local = new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(local.hostname) && local.pathname === '/orbe' && process.env.NODE_ENV !== 'production',
  'Only the local orbe development database is supported.');
const require = createRequire(new URL('../apps/api/package.json',import.meta.url));
const pg = require('pg');
const { TenantDatabaseService } = await import('../apps/api/dist/database/tenant-database.service.js');
const { signRequestContext } = await import('../apps/api/dist/database/request-context-signature.js');
const { EnginesService } = await import('../apps/api/dist/engines/engines.service.js');
const { PayrollPiiCryptoService } = await import('../apps/api/dist/engines/payroll/pii-crypto.service.js');

const types = new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const pool = new pg.Pool({connectionString:local.href,types});
const db = new TenantDatabaseService(pool);
const engine = new EnginesService(db,new PayrollPiiCryptoService());
const user = process.env.ORBE_AUTOMATION_USER_ID;
const tenant = '00000000-0000-4000-8000-000000000001';
const competence = '2026-12';
const key = randomUUID().slice(0,8).toUpperCase();
const rollback = new Error('Test completed, roll back all fixtures.');
const one = async (sql, args=[]) => {
  const { rows } = await db.query(sql,args);
  assert.equal(rows.length,1,sql);
  return rows[0];
};

// Change the signed identity within this one transaction for independent review.
async function as(actor) {
  const ctx = signRequestContext(actor,tenant,String(Math.floor(Date.now()/1000)),process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
  assert.equal((await one('SELECT core.current_user_id() AS id')).id,actor);
}
async function exercise() {
  const {id:reviewer} = await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(user,reviewer);
  const account = await one("INSERT INTO crm.client_accounts(tenant_id,legal_name) VALUES($1,'Teste temporário') RETURNING id",[tenant]);
  const {id:establishmentId} = await one("INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name) VALUES($1,$2,'11222333000181','Teste temporário') RETURNING id",[tenant,account.id]);
  const period = {establishmentId,competence};
  async function rules(departmentCode,config) {
    const code = departmentCode + '-TEST-' + key;
    const pack = await engine.createRulePack(user,{code,name:'Simulação sem validade legal',departmentCode});
    const version = await engine.createRuleVersion(user,pack.id,{versionNumber:1,validFrom:'2026-01-01',
      rules:{schemaVersion:1,...config},sourceReferences:[{title:'Synthetic fixture',url:'https://example.invalid/fixture',checkedAt:'2026-01-01'}]});
    await assert.rejects(engine.approveRuleVersion(user,version.id),{status:403});
    await as(reviewer);
    await engine.approveRuleVersion(reviewer,version.id);
    await as(user);
    await engine.activateRuleVersion(user,version.id);
    return code;
  }
  const fiscalPack = await rules('FISCAL',{currency:'BRL',rules:[{code:'TEST',method:'PERCENTAGE',rateBps:1000}]});
  const fiscalInput = {...period,rulePackCode:fiscalPack,regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},
    items:[{lineId:'1',ruleCode:'TEST',amountCents:'10000'}]};
  const tax = await engine.calculateFiscal(user,fiscalInput);
  assert.equal(tax.result.totalTaxCents,'1000');
  const assessment = await one('SELECT id FROM tax.assessments WHERE execution_id=$1',[tax.executionId]);
  await assert.rejects(engine.closeFiscalPeriod(user,period),{status:409});
  await as(reviewer);
  await engine.approveTaxAssessment(reviewer,assessment.id);
  await as(user);
  await engine.closeFiscalPeriod(user,period);
  await assert.rejects(engine.calculateFiscal(user,fiscalInput),{status:409});
  console.log('Fiscal OK: cálculo, bloqueio, revisão, fechamento e recusa após fechamento');

  const debit = '1.'+key, credit='4.'+key;
  await engine.createChartAccount({accountCode:debit,accountName:'Caixa',accountType:'ASSET',normalSide:'DEBIT'});
  await engine.createChartAccount({accountCode:credit,accountName:'Receita',accountType:'REVENUE',normalSide:'CREDIT'});
  const journal = await engine.validateJournal(user,{...period,entryDate:'2026-12-01',description:'Teste',
    lines:[{accountCode:debit,debitCents:'500',creditCents:'0'},{accountCode:credit,debitCents:'0',creditCents:'500'}]});
  assert.equal(journal.result.differenceCents,'0');
  await assert.rejects(engine.closeAccountingPeriod(user,period),{status:409});
  await as(reviewer);
  await engine.approveJournal(reviewer,journal.journalEntry.id);
  await as(user);
  await engine.postJournal(user,journal.journalEntry.id);
  await assert.rejects(engine.closeAccountingPeriod(user,period),/approved fiscal assessments/);
  const entryDate = '2026-12-31';
  async function post(draft) {
    await as(reviewer);
    await engine.approveJournal(reviewer,draft.journalEntry.id);
    await as(user);
    await engine.postJournal(user,draft.journalEntry.id);
  }
  await post(await engine.createFiscalJournalDraft(user,assessment.id,{
    entryDate,debitAccountCode:debit,creditAccountCode:credit
  }));

  const bands = [{upToCents:null,rateBps:1000}];
  const payrollPack=await rules('PAYROLL',{currency:'BRL',baseSalaryIncidences:{socialSecurity:true,incomeTax:true,fgts:true},
    rubrics:[],socialSecurity:{bands},incomeTax:{bands},fgtsRateBps:800,
    events:{thirteenth:{annualDivisor:12},vacation:{divisor:30,additionalFractionDivisor:3},
      terminationProfiles:[{code:'TEST',components:[
        {code:'SALDO',description:'Saldo',method:'SALARY_BALANCE',nature:'EARNING',daysDivisor:30},
        {code:'DECIMO',description:'Proporcional',method:'THIRTEENTH_PRORATA',nature:'EARNING',annualDivisor:12}
      ]}]}});
  const {id:employerId}=await engine.createPayrollEmployer({establishmentId,payrollCode:key});
  const {id:employeeId}=await engine.createPayrollEmployee(employerId,{fullName:'Pessoa de teste',employeeCode:key,
    cpf:'52998224725',admissionDate:'2024-12-01',monthlySalaryCents:'100000',categoryCode:'TEST'});
  const cctDoc = await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
    VALUES ($1,$2,'teste-cct.pdf','application/pdf',1,repeat('b',64),'PAYROLL','clean') RETURNING id`,[tenant,'CCT-'+key]);
  const agreement = await engine.createCollectiveAgreement(user,{
    employerId,agreementCode:'CCT-'+key,instrumentType:'CCT',unionName:'Simulação',categoryCode:'TEST',
    sourceDocumentId:cctDoc.id,validFrom:'2026-01-01',validTo:'2026-12-31',baseDate:'2026-01-01',
    rules:{generalAdjustmentBps:500,additionalRubrics:[{
      code:'BIENIO',description:'Teste de dois anos',nature:'EARNING',rateBps:200,
      minimumServiceMonths:24,repeatEveryMonths:24,maximumOccurrences:3,
      incidences:{incomeTax:true,socialSecurity:true,fgts:true}
    }]}
  });
  await as(reviewer);
  await engine.approveCollectiveAgreement(reviewer,agreement.id);
  await as(user);
  await engine.activateCollectiveAgreement(user,agreement.id);
  const adjustment = await engine.createSalaryAdjustment(user,{employeeId,agreementId:agreement.id,effectiveDate:'2026-01-01'});
  assert.equal(String(adjustment.newSalaryCents),'105000');
  await as(reviewer);
  await engine.approveSalaryAdjustment(reviewer,adjustment.id);
  await as(user);
  await engine.applySalaryAdjustment(user,adjustment.id);
  await db.query('SAVEPOINT special_previews');
  for(const [runType,params,expected] of [
    ['VACATION',{days:30},'140000'],
    ['THIRTEENTH',{avos:12,advancePaidCents:'52500'},'52500'],
    ['TERMINATION',{terminationCode:'TEST',workedDays:15,thirteenthAvos:6},'105000']
  ]){
    const preview=await engine.calculateSpecialPayroll(user,{employerId,competence,rulePackCode:payrollPack,
      runType,employees:[{employeeId,...params}]});
    assert.equal(preview.result.employees[0].netCents,expected);
    assert.equal(preview.result.employees[0].taxCalculationPending,true);
  }
  await db.query('ROLLBACK TO SAVEPOINT special_previews');
  console.log('DP OK: CCT, reajuste, férias, 13º com adiantamento e rescisão simulada antes de tributos');
  const payroll=await engine.calculatePayroll(user,{employerId,competence,rulePackCode:payrollPack,runType:'MONTHLY',employees:[{employeeId,events:[]}]});
  assert.equal(payroll.result.employees[0].grossEarningsCents,'107100');
  assert.equal(payroll.result.employees[0].netPayCents,'86751');
  await assert.rejects(engine.closePayrollPeriod(user,{employerId,competence}),{status:409});
  await as(reviewer);
  await engine.approvePayrollRun(reviewer,payroll.payrollRun.id);
  await as(user);
  await engine.closePayrollRun(user,payroll.payrollRun.id);
  await engine.closePayrollPeriod(user,{employerId,competence});
  console.log('DP OK: cadastro, folha, bloqueio, aprovação e fechamento');
  await assert.rejects(engine.closeAccountingPeriod(user,period),/closed payroll runs/);
  await post(await engine.createPayrollJournalDraft(user,payroll.payrollRun.id,{
    entryDate,salaryExpenseAccount:debit,employerChargeExpenseAccount:debit,netPayableAccount:credit,
    deductionsPayableAccount:credit,employerChargesPayableAccount:credit
  }));
  const movement = {date:entryDate,amountCents:'500'};
  const reconciliation = await engine.reconcile(user,{...period,
    bank:[{...movement,id:'bank'}],ledger:[{...movement,id:'ledger'}]});
  assert.equal(reconciliation.result.status,'RECONCILED');
  const statement = await engine.calculateStatement(user,{...period,statementType:'BALANCE_SHEET',
    mapping:[{lineCode:'CASH',label:'Caixa',lineType:'DETAIL',accountCodes:[debit]}]});
  assert.equal(statement.result.status,'CALCULATED');
  await assert.rejects(engine.closeAccountingPeriod(user,period),{status:409});
  await assert.rejects(engine.approveAccountingExecution(user,statement.executionId),{status:403});
  await as(reviewer);
  for(const {executionId} of [statement,reconciliation]) {
    const accepted=await engine.approveAccountingExecution(reviewer,executionId);
    assert.equal(accepted.status,'approved');
  }
  await as(user);
  await engine.closeAccountingPeriod(user,period);
  console.log('Contábil OK: partidas dobradas, aprovação, postagem, integração fiscal e folha, conciliação, balanço e fechamento');

  const corporatePack=await rules('CORPORATE',{requirements:[{code:'ATO',description:'Ato assinado',required:true}]});
  const corporate=await engine.validateCorporateCase(user,{establishmentId,rulePackCode:corporatePack,caseType:'ALTERACAO',openedAt:'2026-12-01',documents:[]});
  assert.deepEqual(corporate.result.blockers,['ATO']);
  assert.equal(corporate.corporateCase.status,'pending_documents');
  assert.equal(corporate.result.automaticSubmissionAllowed,false);
  const caseId=corporate.corporateCase.id;
  await assert.rejects(engine.transitionCorporateCase(user,caseId,{status:'ready_review'}),{status:409});
  const doc=await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
    VALUES ($1,$2,'teste.pdf','application/pdf',1,repeat('a',64),'CORPORATE','clean') RETURNING id`,[tenant,key]);
  await engine.attachCorporateDocument(user,caseId,{documentId:doc.id,requirementCode:'ATO'});
  await as(reviewer);
  await engine.reviewCorporateDocument(reviewer,caseId,doc.id,'validated');
  await as(user);
  await engine.transitionCorporateCase(user,caseId,{status:'protocolled',externalSystem:'SIMULACAO',externalProtocol:key});
  for (const status of ['under_analysis','approved','closed']) await engine.transitionCorporateCase(user,caseId,{status});
  assert.equal((await one('SELECT status FROM corporate.cases WHERE id=$1',[caseId])).status,'closed');
  console.log('Societário OK: exigência, vínculo, revisão, protocolo fictício e encerramento');
  throw rollback;
}
try {
  await db.withTenantContext(user,tenant,exercise);
} catch (error) {
  if(error!==rollback) throw error;
  await db.withTenantContext(user,tenant,async()=>{
    assert.equal((await one('SELECT count(*)::int AS n FROM engine.rule_packs WHERE code=$1',['FISCAL-TEST-'+key])).n,0);
  });
  console.log('Rollback confirmado');
} finally {
  await pool.end();
}
