import { readFileSync } from 'node:fs';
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
const { DepartmentDashboardController } = await import('../apps/api/dist/engines/department-dashboard.controller.js');
const dashboard=new DepartmentDashboardController(db,engine);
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
  // Both roles belong to this transaction. Preserve the original request timestamp.
  const issuedAt=(await one("SELECT current_setting('app.context_issued_at') AS issued")).issued;
  const ctx=signRequestContext(actor,tenant,issuedAt,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
  assert.equal((await one('SELECT core.current_user_id() AS id')).id,actor);
}
async function exercise() {
  const {id:reviewer} = await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(user,reviewer);
  const example=file=>JSON.parse(readFileSync(resolve(root,'docs/examples/department-engines',file),'utf8'));
  await db.query('SAVEPOINT parameters');
  const {verify2026}=await import('./verify-2026.mjs');
  await verify2026({db,one,engine,tenant,user,as,reviewer,dashboard,example,rules,root,key});
  await db.query('ROLLBACK TO SAVEPOINT parameters');
  const account = await one("INSERT INTO crm.client_accounts(tenant_id,legal_name) VALUES($1,'Teste temporário') RETURNING id",[tenant]);
  const {id:establishmentId} = await one("INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name) VALUES($1,$2,'11222333000181','Teste temporário') RETURNING id",[tenant,account.id]);
  {
    const {ProductionService}=await import('../apps/api/dist/production/production.service.js');
    const portal=new ProductionService(db);
    await db.query('SAVEPOINT lifecycle');
    const {ClientAccountsService}=await import('../apps/api/dist/portfolio/client-accounts.service.js');
    const {EstablishmentsService}=await import('../apps/api/dist/portfolio/establishments.service.js');
    const clients=new ClientAccountsService(db),companies=new EstablishmentsService(db);
    const client=await clients.create({legalName:'Cliente provisório'});
    const company=await companies.create({legalName:'Empresa provisória',cnpj:'12345678000195',clientAccountId:client.id});
    await assert.rejects(companies.remove(company.id),{status:409});
    assert.equal((await companies.update(company.id,{legalName:'Atualizada',status:'inactive'})).legalName,'Atualizada');
    await clients.update(client.id,{status:'inactive'});
    await db.query('SAVEPOINT linked');
    await assert.rejects(clients.remove(client.id),{status:409});
    await db.query('ROLLBACK TO SAVEPOINT linked');
    await companies.update(company.id,{status:'active'});
    await companies.update(company.id,{status:'inactive'});
    await companies.remove(company.id);
    await clients.remove(client.id);
    const draft=await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,uploaded_by,department_code,scan_status)
      VALUES ($1,$2,'origem.xml','application/xml',1,repeat('e',64),$3,'GENERAL','clean') RETURNING id`,[tenant,'DRAFT-'+key,user]);
    await assert.rejects(portal.changeDocument(draft.id,{fileName:'troca.exe'}),{status:400});
    assert.equal((await portal.changeDocument(draft.id,{fileName:'revisado.xml'})).fileName,'revisado.xml');
    assert.equal((await portal.changeDocument(draft.id,{status:'archived'})).status,'archived');
    await assert.rejects(portal.downloadDocument(draft.id),{status:404});
    assert.equal((await portal.changeDocument(draft.id,{status:'active'})).status,'active');
    await db.query('ROLLBACK TO SAVEPOINT lifecycle');
    console.log('Gestão de contas, empresas e documentos OK');
    await db.query('SAVEPOINT portal');
    const options=async()=> (await portal.intakeOptions()).find(e=>e.id===establishmentId).services;
    assert.deepEqual(await options(),[]);
    const contract=await one("INSERT INTO core.contracts(tenant_id,contract_number,status,signed_at) VALUES($1,$2,'active',now()) RETURNING id",[tenant,'TEST-'+key]);
    await db.query('INSERT INTO core.contract_establishments(tenant_id,contract_id,establishment_id) VALUES($1,$2,$3)',[tenant,contract.id,establishmentId]);
    await db.query("INSERT INTO core.contract_services(tenant_id,contract_id,service_code,unit_code) VALUES($1,$2,'DP-FOLHA','MONTH')",[tenant,contract.id]);
    assert.deepEqual((await options()).map(s=>[s.department,s.code]),[['PAYROLL','DP-FOLHA']]);
    const request={establishmentId,departmentCode:'PAYROLL',serviceCode:'DP-FOLHA',competence,subject:'Teste de atendimento',idempotencyKey:randomUUID()};
    const receipt=await portal.createIntake(user,request);
    assert.ok(receipt.requestCode);
    assert.equal((await portal.createIntake(user,request)).requestCode,receipt.requestCode);
    const notification=(await portal.listNotifications()).find(n=>n.body.includes(receipt.requestCode));
    assert.ok((await portal.markNotificationRead(notification.id)).readAt);
    await db.query("UPDATE core.contracts SET status='suspended' WHERE tenant_id=$1 AND id=$2",[tenant,contract.id]);
    assert.deepEqual(await options(),[]);
    await assert.rejects(portal.createIntake(user,{...request,idempotencyKey:randomUUID()}),e=>e.status===403);
    await db.query('ROLLBACK TO SAVEPOINT portal');
    console.log('Portal OK: cobertura por contrato, protocolo, repetição, leitura e suspensão');
  }
  const period = {establishmentId,competence};
  const inputs={competence,first:'100000',second:'2000'};
  assert.equal(dashboard.simulateFiscal({...inputs,rate:1000}).amounts['Saldo líquido'],'8000');
  assert.equal(dashboard.simulateAccounting({...inputs,kind:'INCOME_STATEMENT'}).amounts.Resultado,'98000');
  assert.throws(()=>dashboard.simulateAccounting({...inputs,kind:'accountingJournal'}),{status:400});
  assert.equal(dashboard.simulateAccounting({...inputs,second:inputs.first,kind:'accountingJournal'}).amounts['Diferença'],'0');
  for(const kind of ['MONTHLY','VACATION','THIRTEENTH','ADVANCE','PRO_LABORE','TERMINATION']){
    const demo=dashboard.simulate({kind,competence,days:15,avos:12,paid:'0',amount:'300000'});
    assert.equal(BigInt(demo.totalEarningsCents)-BigInt(demo.totalDeductionsCents),BigInt(demo.netCents));
    if(kind==='ADVANCE')assert.equal(demo.netCents,'150000');
  }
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
  await db.query('SAVEPOINT examples');
  const simulatedPack=example('fiscal-simulation.json');
  simulatedPack.rules[0].classifications=[{description:'Produto sintético',match:{ncm:'00000001'},
    sourceUrl:'https://example.invalid/fixture',legalBasis:'Referência sintética'}];
  const simulation=await rules('FISCAL',simulatedPack);
  const exampleItem={lineId:'L1',metadata:{taxClass:'000001',operation:'VENDA_TESTE'},amountCents:'100000'};
  await db.query('SAVEPOINT manual');
  const runExample=items=>engine.calculateFiscal(user,{...period,rulePackCode:simulation,regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items});
  assert.equal((await runExample([exampleItem])).result.netTaxCents,'4500');
  await assert.rejects(runExample([{...exampleItem,ruleCode:'TESTE_CBS'}]),{status:400});
  await db.query('ROLLBACK TO SAVEPOINT manual');
  assert.equal((await dashboard.fiscal(period)).fiscal.taxes.length,0);
  await assert.rejects(dashboard.fiscal({...period,competence:'2026-13'}),{status:400});
  await db.query('INSERT INTO engine.calculation_defaults(tenant_id,establishment_id,preferences,updated_by) VALUES($1,$2,$3::jsonb,$4)',
    [tenant,establishmentId,JSON.stringify({fiscalPack:simulation,regimeCode:'GENERAL',jurisdictionType:'FEDERAL',jurisdictionCode:'BR'}),user]);
  const fiscalDoc=await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
    VALUES($1,$2,'fiscal.xml','application/xml',1,repeat('c',64),'FISCAL','clean') RETURNING id`,[tenant,'FISCAL-'+key]);
  const linked=await engine.createFiscalDocumentBatch(user,{...period,documents:[{sourceDocumentId:fiscalDoc.id,documentType:'OTHER',documentKey:'TESTE-'+key,
    issuedAt:competence+'-01',competence,grossAmountCents:'100000',contentHash:'c'.repeat(64),normalizedPayload:{xmlOrigin:true,items:[
      {grossCents:'100000',icmsBaseCents:'92000',metadata:{operation:'VENDA_TESTE',taxClass:'000002',reformCst:'000'}}]}}]});
  const linkedCalc=()=>engine.calculateFiscal(user,{...period,useBatchItems:true,documentBatchId:linked.id,rulePackCode:simulation,taxCode:'IBS',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'}});
  await assert.rejects(linkedCalc(),{status:409});
  assert.equal((await dashboard.fiscal(period)).fiscal.taxes.length,0);
  const docId=(await engine.listFiscalDocuments({batchId:linked.id}))[0].id;
  await as(reviewer);
  const patch=[{index:1,field:'taxClass',before:'000002',after:'000001'},
    {index:1,field:'reformBaseCents',before:'',after:'100000'}];
  await assert.rejects(engine.reviewFiscalDocument(reviewer,docId,'validated','',patch),{status:400});
  await engine.reviewFiscalDocument(reviewer,docId,'validated','Fonte do pacote sintético de teste',patch);
  await assert.rejects(engine.reviewFiscalDocument(reviewer,docId,'validated','Nova revisão',patch),{status:409});
  const revised=await dashboard.fiscal(period);
  assert.equal(revised.documents.find(d=>d.id===docId).items[0].taxClass,'000001');
  assert.equal(revised.guidance.version,1);
  assert.equal(revised.guidance.rules[0].legalBasis,'Referência sintética');
  assert.equal(revised.guidance.rules[0].match.ncm,'00000001');
  await as(user);
  const before=async()=>one('SELECT count(*) AS count FROM engine.executions WHERE tenant_id=$1',[tenant]);
  const count=await before();
  const preview=(await dashboard.fiscal(period)).fiscal;
  assert.equal(preview.taxes.length,1);
  const {lines:previewLines,sources:previewSources,...summary}=preview.taxes[0];
  assert.deepEqual(summary,{code:'IBS',batch:linked.id,tax:'4500',base:'100000',credits:'0',status:'preview',regime:'GENERAL',version:1});
  assert.deepEqual(previewSources,[{title:'Synthetic fixture',url:'https://example.invalid/fixture',checkedAt:'2026-01-01'}]);
  assert.equal(previewLines.length,1);
  assert.equal(previewLines[0].lineId,docId+'-1');
  assert.equal(previewLines[0].taxCents,'4500');
  assert.equal(previewLines[0].baseCents,'100000');
  assert.deepEqual((await dashboard.fiscal(period)).fiscal,preview);
  assert.equal((await dashboard.fiscal({...period,competence:'2026-11'})).fiscal.taxes.length,0);
  assert.equal((await dashboard.fiscal({...period,establishmentId:randomUUID()})).company,null);
  assert.deepEqual(await before(),count);
  await db.query('SAVEPOINT archived');
  await db.query("UPDATE docs.documents SET status='archived' WHERE tenant_id=$1 AND id=$2",[tenant,fiscalDoc.id]);
  const withoutDoc=await dashboard.fiscal(period);
  assert.equal(withoutDoc.fiscal.documents,0);
  assert.equal(withoutDoc.documents[0].eligible,false);
  assert.equal(withoutDoc.portfolio.find(row=>row.id===establishmentId)?.documents??0,0);
  await db.query('ROLLBACK TO SAVEPOINT archived');
  const auto=await linkedCalc();
  const persisted=(await dashboard.fiscal(period)).fiscal.taxes;
  assert.equal(persisted.length,1);
  assert.equal((await dashboard.fiscal(period)).portfolio.find(r=>r.id===establishmentId).payable,'4500');
  assert.equal(persisted[0].status,'requires_review');
  assert.equal(persisted[0].tax,preview.taxes[0].tax);
  assert.deepEqual(persisted[0].sources,previewSources);
  assert.deepEqual(persisted[0].lines,previewLines);
  assert.equal(auto.result.netTaxCents,'4500');
  assert.equal(auto.result.lines[0].lineId,docId+'-1');
  await assert.rejects(linkedCalc(),{status:409});
  console.log('Lote OK com revisão, origem do GED, enquadramento e bloqueio de reapuração do mesmo tributo');
  const proposal={...period,competence:'2026-11',pack:simulation,baseVersion:1,
    products:[{rule:'TESTE_VENDA',description:'Produto novo de teste',match:{ncm:'09012100'},
      legalBasis:'Res Gecex 272/2021',sourceUrl:'https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico'}]};
  const invalidDraft=structuredClone(proposal);
  invalidDraft.products[0].match.ncm='00000000';
  await assert.rejects(engine.draftCatalog(user,invalidDraft),{status:400});
  const proposed=await engine.draftCatalog(user,proposal);
  assert.equal((await engine.ruleReview(proposed.id)).rules.rules[0].classifications.at(-1).establishmentId,establishmentId);
  assert.equal(proposed.versionNumber,2);
  assert.equal((await dashboard.fiscal(period)).guidance.version,1);
  await assert.rejects(engine.draftCatalog(user,proposal),{status:409});
  await assert.rejects(engine.approveRuleVersion(user,proposed.id),{status:403});
  await as(reviewer);
  await engine.approveRuleVersion(reviewer,proposed.id);
  await as(user);
  await engine.activateRuleVersion(user,proposed.id);
  const next=(await dashboard.fiscal(period)).guidance;
  assert.equal(next.version,2);
  assert.ok(next.rules.some(r=>r.match.ncm==='09012100'));
  assert.equal((await dashboard.fiscal({...period,competence:'2026-10'})).guidance.version,1);
  console.log('Catálogo fiscal com revisão independente e preservação da versão anterior OK');
  await rules('PAYROLL',example('payroll-rule-pack.template.json'));
  await db.query('ROLLBACK TO SAVEPOINT examples');
  console.log('Pacotes de exemplo OK com aprovação independente e cálculo automático do IBS');
  const fiscalPack = await rules('FISCAL',{currency:'BRL',rules:[{code:'TEST',method:'PERCENTAGE',rateBps:1000}]});
  const fiscalInput = {...period,rulePackCode:fiscalPack,regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},
    items:[{lineId:'1',ruleCode:'TEST',amountCents:'10000'}]};
  const draftTax=await engine.calculateFiscal(user,{...fiscalInput,items:[{lineId:'1',ruleCode:'TEST',amountCents:'100'}]});
  const draftId=(await one('SELECT id FROM tax.assessments WHERE execution_id=$1',[draftTax.executionId])).id;
  await assert.rejects(engine.rejectPendingCalculation(user,draftId,'FISCAL','Rever nota'),{status:403});
  await as(reviewer);
  await assert.rejects(engine.rejectPendingCalculation(reviewer,draftId,'FISCAL',''),{status:400});
  assert.equal((await engine.rejectPendingCalculation(reviewer,draftId,'FISCAL','Rever nota')).status,'cancelled');
  await assert.rejects(engine.approveTaxAssessment(reviewer,draftId),{status:409});
  await as(user);
  const tax = await engine.calculateFiscal(user,fiscalInput);
  assert.equal(tax.result.totalTaxCents,'1000');
  const assessment = await one('SELECT id FROM tax.assessments WHERE execution_id=$1',[tax.executionId]);
  await assert.rejects(engine.closeFiscalPeriod(user,period),{status:409});
  await as(reviewer);
  await engine.approveTaxAssessment(reviewer,assessment.id);
  await as(user);
  await engine.closeFiscalPeriod(user,period);
  assert.equal((await dashboard.fiscal(period)).fiscal.closed,true);
  await assert.rejects(engine.calculateFiscal(user,fiscalInput),{status:409});
  console.log('Fiscal OK: cálculo, bloqueio, revisão, fechamento e recusa após fechamento');

  const debit = '1.'+key, credit='4.'+key;
  await engine.createChartAccount({accountCode:debit,accountName:'Caixa',accountType:'ASSET',normalSide:'DEBIT'});
  await engine.createChartAccount({accountCode:credit,accountName:'Receita',accountType:'REVENUE',normalSide:'CREDIT'});
  const journal = await engine.validateJournal(user,{...period,entryDate:'2026-12-01',description:'Teste',
    lines:[{accountCode:debit,debitCents:'500',creditCents:'0'},{accountCode:credit,debitCents:'0',creditCents:'500'}]});
  assert.equal(journal.result.differenceCents,'0');
  const pendingEntry=await dashboard.accounting(period);
  assert.equal(pendingEntry.accounting.pending,1);
  assert.equal(pendingEntry.accounting.posted,0);
  assert.equal(pendingEntry.portfolio.find(row=>row.id===establishmentId).pending,1);
  await assert.rejects(engine.closeAccountingPeriod(user,period),{status:409});
  await as(reviewer);
  await engine.approveJournal(reviewer,journal.journalEntry.id);
  await as(user);
  await engine.postJournal(user,journal.journalEntry.id);
  assert.equal((await dashboard.accounting(period)).accounting.posted,1);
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
  const taxable={socialSecurity:true,incomeTax:true,fgts:true};
  const payrollPack=await rules('PAYROLL',{currency:'BRL',baseSalaryIncidences:{socialSecurity:true,incomeTax:true,fgts:true},
    vacationProration:'FIXED_30',rubrics:[],employerRates:{cppBps:2000,ratBps:100,fapTenThousandths:10000,thirdPartyBps:500},socialSecurity:{bands},incomeTax:{bands},fgtsRateBps:800,
    events:{proLabore:{contributionBps:1100,maxBaseCents:500000,cppBps:2000},thirteenth:{annualDivisor:12,incidences:taxable,advanceRateBps:5000},vacation:{divisor:30,additionalFractionDivisor:3,baseIncidences:taxable,additionalIncidences:taxable},
      terminationProfiles:[{code:'TEST',components:[
        {code:'SALDO',description:'Saldo',method:'SALARY_BALANCE',group:'MONTHLY',incidences:taxable,nature:'EARNING',daysDivisor:30},
        {code:'DECIMO',description:'Proporcional',method:'THIRTEENTH_PRORATA',group:'THIRTEENTH',incidences:taxable,nature:'EARNING',annualDivisor:12}
      ]}]}});
  const {id:employerId}=await engine.createPayrollEmployer({establishmentId,payrollCode:key});
  for(const method of ['assets','agreements','leaves','time'])assert.deepEqual(await dashboard[method](period),[]);
  const {id:employeeId}=await engine.createPayrollEmployee(employerId,{fullName:'Pessoa de teste',employeeCode:key,
    cpf:'52998224725',admissionDate:'2024-12-01',monthlySalaryCents:'100000',categoryCode:'TEST'});
  const cctDoc = await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
    VALUES ($1,$2,'teste-cct.pdf','application/pdf',1,repeat('b',64),'PAYROLL','clean') RETURNING id`,[tenant,'CCT-'+key]);
  const agreement = await engine.createCollectiveAgreement(user,{
    employerId,agreementCode:'CCT-'+key,instrumentType:'CCT',unionName:'Simulação',categoryCode:'TEST',
    sourceDocumentId:cctDoc.id,validFrom:'2026-01-01',validTo:'2026-12-31',baseDate:'2026-01-01',
    rules:{generalAdjustmentBps:500,additionalRubrics:[{
      code:'BIENIO',description:'Teste de dois anos',nature:'EARNING',rateBps:200,
      minimumServiceMonths:24,repeatEveryMonths:24,maximumOccurrences:3,reflections:{VACATION:true,THIRTEENTH:true,TERMINATION:true},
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
  const owner=await engine.createPayrollEmployee(employerId,{employeeCode:'SOC-'+key,fullName:'Sócio fictício',cpf:'11144477735',
    admissionDate:'2026-01-01',monthlySalaryCents:'0',categoryCode:'PRO_LABORE'});
  const {CalculationDefaultsController}=await import('../apps/api/dist/engines/calculation-defaults.controller.js');
  const defaults=new CalculationDefaultsController(db);
  const preferences={employerId,partnerId:owner.id,proLaboreCents:'100000',payrollPack,
    debitAccountCode:debit,creditAccountCode:credit,salaryExpenseAccount:debit,advanceAccount:debit,netPayableAccount:credit};
  const update={establishmentId,revision:0,preferences};
  const request={user:{id:user}};
  await defaults.save(update,request);
  await assert.rejects(defaults.save(update,request),{status:409});
  await defaults.save({...update,revision:1,preferences:{...preferences,proLaboreCents:'200000'}},request);
  const stored=(await defaults.list()).offices.find(e=>e.id===establishmentId).preferences;
  assert.equal(stored.proLaboreCents,'200000');
  assert.equal(stored.salaryExpenseAccount,debit);assert.equal(stored.creditAccountCode,credit);
  const partner={employerId,competence,runType:'PRO_LABORE',rulePackCode:payrollPack,employees:[{employeeId:owner.id,grossCents:stored.proLaboreCents}]};
  const ownerPay=await engine.calculateSpecialPayroll(user,partner);
  assert.equal(ownerPay.result.totalNetCents,'160200');
  const payrollPanel=await dashboard.payroll(period);
  assert.ok(payrollPanel.runs.some(r=>r.net==='160200' && r.type==='PRO_LABORE' && r.items[0].inss==='22000' && r.items[0].irrf==='17800'));
  assert.equal(payrollPanel.staff.find(e=>e.id===employeeId).code,key);
  assert.ok(payrollPanel.portfolio.some(r=>r.id===establishmentId && r.runs>0));
  await assert.rejects(engine.calculateSpecialPayroll(user,partner),{status:409});
  console.log('Pró-labore OK: padrões por empresa, atualização, conflito e duplicação');
  for(const [runType,params,expected] of [
    ['VACATION',{days:30},'115668'],
    ['THIRTEENTH',{avos:12,advancePaidCents:'52500'},'34251'],
    ['TERMINATION',{terminationCode:'TEST',terminationDate:'2026-12-15',workedDays:15,thirteenthAvos:6},'86750']
  ]){
    await db.query('SAVEPOINT individual_special');
    const preview=await engine.calculateSpecialPayroll(user,{employerId,competence,rulePackCode:payrollPack,
      runType,employees:[{employeeId,...params}]});
    assert.equal(preview.result.employees[0].collective.additions[0].amountCents,'2100');
    assert.equal(preview.result.employees[0].netCents,expected);
    assert.equal(preview.result.employees[0].taxCalculationPending,false);
    await db.query('ROLLBACK TO SAVEPOINT individual_special');
  }
  await db.query('ROLLBACK TO SAVEPOINT special_previews');
  const annual=employee=>engine.calculateSpecialPayroll(user,{employerId,competence,rulePackCode:payrollPack,runType:'THIRTEENTH',employees:[{employeeId,avos:12,...employee}]});
  const firstInstallment=await annual({installment:'ADVANCE',automaticDates:true});
  assert.equal(firstInstallment.result.employees[0].calendar.avos,12);
  await assert.rejects(annual({installment:'ADVANCE'}),{status:409});
  await assert.rejects(annual({installment:'FINAL'}),{status:409});
  await as(reviewer);
  await engine.approvePayrollRun(reviewer,firstInstallment.payrollRun.id);
  await as(user);
  await engine.closePayrollRun(user,firstInstallment.payrollRun.id);
  await assert.rejects(annual({installment:'FINAL',advancePaidCents:'1'}),{status:409});
  const lastInstallment=await annual({installment:'FINAL'});
  assert.equal(lastInstallment.result.employees[0].advanceRunId,firstInstallment.payrollRun.id);
  assert.equal(lastInstallment.result.totalNetCents,'33201');
  await assert.rejects(annual({installment:'FINAL'}),{status:409});
  await db.query('ROLLBACK TO SAVEPOINT special_previews');
  console.log('13º OK: vínculo com adiantamento fechado, bloqueios de duplicação e conflito');
  console.log('DP OK: CCT, reajuste, férias, 13º com adiantamento e rescisão com INSS e IRRF simulados');
  const terminal=await engine.calculateSpecialPayroll(user,{employerId,competence,rulePackCode:payrollPack,runType:'TERMINATION',
    employees:[{employeeId,automaticDates:true,terminationDate:'2026-12-15',terminationCode:'TEST',noticeDays:0,vacationDays:0}]});
  assert.equal(terminal.result.employees[0].thirteenthAvos,12);
  assert.equal(terminal.result.employees[0].workedDays,15);
  const employeeStatus=()=>one('SELECT status,termination_date::text AS ending FROM payroll.employees WHERE tenant_id=$1 AND id=$2',[tenant,employeeId]);
  assert.equal((await employeeStatus()).status,'active');
  const runId=terminal.payrollRun.id;
  await as(reviewer);
  await engine.approvePayrollRun(reviewer,runId);
  await assert.rejects(engine.closePayrollRun(reviewer,runId,true),{status:403});
  await as(user);
  await assert.rejects(engine.closePayrollRun(user,runId),{status:409});
  assert.equal((await employeeStatus()).status,'active');
  await assert.rejects(annual({installment:'FINAL'}),{status:409});
  assert.equal((await engine.closePayrollRun(user,runId,true)).terminated,1);
  assert.deepEqual(await employeeStatus(),{status:'terminated',ending:'2026-12-15'});
  await engine.closePayrollPeriod(user,{employerId,competence});
  await db.query('ROLLBACK TO SAVEPOINT special_previews');
  console.log('Desligamento OK com data, segregação de aprovação, alteração da matrícula e fechamento da competência');
  const vacationStart={leaveType:'VACATION',startsOn:'2026-11-26',endsOn:'2026-12-15',requestedDays:20};
  await assert.rejects(engine.createLeavePeriod(user,employeeId,{...vacationStart,requestedDays:19}),{status:400});
  const requestId=await engine.createLeavePeriod(user,employeeId,vacationStart);
  const calcLeave=(period,days=0)=>engine.calculateSpecialPayroll(user,{employerId,competence:period,rulePackCode:payrollPack,
    runType:'VACATION',employees:[{employeeId,days}]});
  const payMonth=()=>engine.calculatePayroll(user,{employerId,competence,rulePackCode:payrollPack,runType:'MONTHLY',employees:[{employeeId,events:[]}]});
  await assert.rejects(payMonth(),{status:409});
  await as(reviewer);
  await engine.reviewLeavePeriod(reviewer,requestId.id,'approved');
  await as(user);
  await assert.rejects(calcLeave(competence,20),{status:409});
  assert.equal((await calcLeave('2026-11')).result.employees[0].days,5);
  const december=await calcLeave(competence);
  assert.equal(december.result.employees[0].days,15);
  assert.equal(december.result.employees[0].leavePeriodIds[0],requestId.id);
  assert.equal(december.result.totalGrossCents,'71400');
  await assert.rejects(calcLeave(competence),{status:409});
  await assert.rejects(payMonth(),{status:409});
  await as(reviewer);
  await engine.approvePayrollRun(reviewer,december.payrollRun.id);
  await as(user);
  await engine.closePayrollRun(user,december.payrollRun.id);
  const balance=await payMonth();
  assert.equal(balance.result.employees[0].vacation.days,15);
  assert.equal(balance.result.employees[0].combinedSocialBaseCents,'124950');
  assert.equal(balance.result.totalGrossCents,'53550');
  assert.equal(balance.result.totalNetCents,'43375');
  await db.query('ROLLBACK TO SAVEPOINT special_previews');
  console.log('Férias OK: rateio em duas competências, aprovação, saldo mensal e INSS conjunto');
  const incorrect=await payMonth();
  await as(reviewer);
  assert.equal((await engine.rejectPendingCalculation(reviewer,incorrect.payrollRun.id,'PAYROLL','Rever adicionais')).status,'cancelled');
  await assert.rejects(engine.rejectPendingCalculation(reviewer,incorrect.payrollRun.id,'PAYROLL','Duplicado'),{status:409});
  await as(user);
  const payroll=await engine.calculatePayroll(user,{employerId,competence,rulePackCode:payrollPack,runType:'MONTHLY',employees:[{employeeId,events:[]}]});
  assert.equal(payroll.result.employees[0].grossEarningsCents,'107100');
  assert.equal(payroll.result.employees[0].netPayCents,'86751');
  await assert.rejects(engine.closePayrollPeriod(user,{employerId,competence}),{status:409});
  await as(reviewer);
  await engine.approvePayrollRun(reviewer,payroll.payrollRun.id);
  await as(user);
  await engine.closePayrollRun(user,payroll.payrollRun.id);
  await as(reviewer);
  await assert.rejects(engine.rejectPendingCalculation(reviewer,payroll.payrollRun.id,'PAYROLL','Fechada'),{status:409});
  await as(user);
  console.log('Devoluções OK no fiscal e na folha com recálculo, revisão independente e preservação dos fechamentos');
  const reference={competence,esocialInssCents:'10710',esocialIrrfCents:'9639',fgtsDigitalCents:'8568',dctfPayrollCents:'38556'};
  const compareRun=params=>engine.reconcilePayrollRun(payroll.payrollRun.id,{...reference,...params});
  assert.equal((await compareRun({})).matched,true);
  assert.equal((await compareRun({fgtsDigitalCents:'8567'})).matched,false);
  assert.equal((await compareRun({esocialIrrfCents:'9638'})).lines[1].differenceCents,'1');
  await assert.rejects(compareRun({competence:'2025-10'}),{status:409});
  console.log('Conferência local da folha OK com referências sintéticas, divergência de centavo e competência divergente');
  await db.query('SAVEPOINT payroll_difference');
  const change={employerId,competence,runType:'COMPLEMENTARY',rulePackCode:payrollPack,originalRunId:payroll.payrollRun.id,
    employees:[{employeeId,correctedSalaryCents:'115000',events:[]}]};
  const difference=await engine.calculatePayroll(user,change);
  assert.equal(difference.result.totalGrossCents,'10200');
  assert.equal(difference.result.totalNetCents,'8262');
  await assert.rejects(engine.calculatePayroll(user,change),{status:409});
  await db.query('ROLLBACK TO SAVEPOINT payroll_difference');
  console.log('Complementar OK: diferença com biênio, tributos recalculados e duplicação bloqueada');
  await engine.closePayrollPeriod(user,{employerId,competence});
  console.log('DP OK: cadastro, folha, bloqueio, aprovação e fechamento');
  await assert.rejects(engine.closeAccountingPeriod(user,period),/closed payroll runs/);
  await post(await engine.createPayrollJournalDraft(user,payroll.payrollRun.id,{
    entryDate,salaryExpenseAccount:debit,employerChargeExpenseAccount:debit,netPayableAccount:credit,
    deductionsPayableAccount:credit,employerChargesPayableAccount:credit
  }));
  const bank=(await dashboard.accounting(period)).ledger.filter(row=>row.code===debit)
    .map((row,index)=>({date:row.date,amountCents:String(BigInt(row.debit)-BigInt(row.credit)),id:'bank-'+index}));
  assert.equal(bank.reduce((n,row)=>n+BigInt(row.amountCents),0n),145014n);
  const reconciliation = await engine.reconcile(user,{...period,accountCode:debit,bank});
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
  const external={schemaVersion:1,...period,accounts:[{accountCode:debit,debitCents:'145014',creditCents:'0'},{accountCode:credit,debitCents:'0',creditCents:'145014'}],
    payroll:[{employerCode:key,runType:'MONTHLY',grossCents:'107100',deductionsCents:'20349',netCents:'86751',chargesCents:'36414'}],
    taxes:[{taxCode:'SEM_CODIGO',taxCents:'1000',creditsCents:'0'}]};
  const compare=ref=>engine.compareClosedPeriod({...period,reference:ref});
  await assert.rejects(compare(external),{status:409});
  await engine.closeAccountingPeriod(user,period);
  const match=await compare(external);
  assert.deepEqual(match.differences,[]);
  assert.equal(match.checked,10);
  assert.equal(match.payrollDetail,'totals_only_or_partial');
  const detailed={...external.payroll[0],inssCents:'10710',irrfCents:'9639',fgtsCents:'8568'};
  const detailedResult=await compare({...external,payroll:[detailed]});
  assert.equal(detailedResult.checked,13);
  assert.equal(detailedResult.payrollDetail,'complete');
  assert.ok(detailedResult.matched);
  const offset=await compare({...external,payroll:[{...detailed,inssCents:'10711',irrfCents:'9638'}]});
  assert.equal(offset.matched,false);
  assert.deepEqual(offset.differences.map(d=>d.differenceCents),['-1','1']);
  await assert.rejects(compare({...external,payroll:[{...detailed,fgtsCents:undefined}]}),{status:400});
  assert.equal((await compare({...external,payroll:[]})).matched,false);
  assert.equal((await compare({...external,taxes:[{...external.taxes[0],taxCents:'999'}]})).differences[0].differenceCents,'1');
  await assert.rejects(compare({...external,accounts:[...external.accounts,external.accounts[0]]}),{status:400});
  await assert.rejects(compare({...external,competence:'2025-01'}),{status:400});
  console.log('Referências simuladas dos três módulos conferidas com 10 campos básicos e 13 detalhados. Testadas ausência, duplicidade e diferença de 1 centavo.');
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
  const attached=async()=>(await engine.listCorporateDocuments(caseId)).map(d=>[d.documentId,d.fileName,d.requirementCode,d.status]);
  assert.deepEqual(await attached(),[[doc.id,'teste.pdf','ATO','received']]);
  await as(user);
  await db.query('SAVEPOINT restricted');
  await db.query("UPDATE docs.documents SET classification='sensitive' WHERE id=$1",[doc.id]);
  const allowed=(await db.query(`SELECT 1 FROM core.membership_roles m JOIN core.roles r ON r.id=m.role_id WHERE m.tenant_id=$1 AND m.user_id=$2
    AND r.code IN ('partner-admin','orbe-manager','orbe-coordinator')`,[tenant,reviewer])).rowCount>0;
  await as(reviewer);
  assert.equal((await attached())[0][1],allowed?'teste.pdf':null);
  await as(user);
  await db.query('ROLLBACK TO SAVEPOINT restricted');
  await assert.rejects(engine.listCorporateDocuments(randomUUID()),{status:404});
  await as(reviewer);
  await engine.reviewCorporateDocument(reviewer,caseId,doc.id,'validated');
  assert.equal((await attached())[0][3],'validated');
  await as(user);
  await engine.transitionCorporateCase(user,caseId,{status:'protocolled',externalSystem:'SIMULACAO',externalProtocol:key});
  for (const status of ['under_analysis','approved','closed']) await engine.transitionCorporateCase(user,caseId,{status});
  assert.equal((await one('SELECT status FROM corporate.cases WHERE id=$1',[caseId])).status,'closed');
  console.log('Societário OK: exigência, vínculo, revisão, protocolo fictício e encerramento');
  throw rollback;
}
const {ServiceInquiriesController}=await import('../apps/api/dist/admin/service-inquiries.controller.js');
const {PlatformAdminService}=await import('../apps/api/dist/admin/platform-admin.service.js');

async function checkInquiry(){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const inbox=new ServiceInquiriesController(client);
    const query=client.query.bind(client);
    const asUser=async(userId,fn)=>{
      const ctx=signRequestContext(userId,undefined,String(Math.floor(Date.now()/1000)),process.env.ORBE_CONTEXT_HMAC_SECRET);
      await query("SELECT set_config('app.user_id',$1,true),set_config('app.tenant_id','',true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",[ctx.userId,ctx.issuedAt,ctx.signature]);
      return fn();
    };
    const service=new PlatformAdminService({query,withUserContext:asUser});
    const body={officeName:'Teste temporário',email:'teste@example.org',companyCount:5,departments:['payroll','payroll','accounting'],contactRequested:true};
    for(const invalid of [{contactRequested:false},{companyCount:0},{email:'a'},{departments:['illegal']},{status:'closed'}]){
      await assert.rejects(inbox.submit({...body,...invalid},'test'),e=>e.status===400);
    }
    const {protocol}=await inbox.submit(body,'test');
    await assert.rejects(inbox.submit(body,'test'),e=>e.status===429);
    assert.equal((await query('SELECT id FROM core.service_inquiries WHERE id=$1',[protocol])).rowCount,0);
    const row=(await service.listInquiries(user)).find(x=>x.id===protocol);
    assert.deepEqual(row.departments,['payroll','accounting']);
    assert.equal(row.status,'new');
    assert.throws(()=>service.updateInquiry(user,protocol,{status:'paid'}),e=>e.status===400);
    for(const status of ['contacted','closed','new']){
      assert.equal((await service.updateInquiry(user,protocol,{status})).status,status);
    }
    const other=randomUUID();
    await assert.rejects(service.listInquiries(other),e=>e.status===403);
    await assert.rejects(service.updateInquiry(other,protocol,{status:'closed'}),e=>e.status===403);
    assert.equal((await query('SELECT id FROM core.service_inquiries WHERE id=$1',[protocol])).rowCount,0);
    assert.equal((await query("UPDATE core.service_inquiries SET status='closed' WHERE id=$1",[protocol])).rowCount,0);
    console.log('Comercial OK: formulário, limite, acesso por perfil e alterações do pedido');
  }finally{await client.query('ROLLBACK');client.release();}
}

try {
  await checkInquiry();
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
