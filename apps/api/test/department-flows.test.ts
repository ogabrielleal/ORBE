import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../src/engines/canonical.js';
import { randomUUID } from 'node:crypto';
import type { TenantDatabaseService } from '../src/database/tenant-database.service.js';
import type { PayrollPiiCryptoService } from '../src/engines/payroll/pii-crypto.service.js';
import { requiredRow } from '../src/database/required-row.js';

Object.assign(process.env, {
  NODE_ENV: 'test',
  ORBE_ENV_FILE: 'no-env-required-for-unit-tests',
  DATABASE_URL: 'postgresql://localhost/unused',
  ORBE_CONTEXT_HMAC_SECRET: '1'.repeat(64),
  OIDC_ISSUER_URL: 'https://example.invalid',
  OIDC_JWKS_URL: 'https://example.invalid/keys'
});
const { EnginesService } = await import('../src/engines/engines.service.js');

function serviceWithRows(...results: Array<Record<string, unknown>[]>) {
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  const db = {
    currentTenantId: () => 'tenant',
    async query(sql: string, args: unknown[]) {
      calls.push({ sql, args });
      const rows = results.shift();
      if (!rows) assert.fail('Unexpected database call: ' + sql);
      return { rows, rowCount: rows.length };
    }
  };
  const service = new EnginesService(db as unknown as TenantDatabaseService, {} as PayrollPiiCryptoService);
  return { service, calls };
}

test('requiredRow fails immediately if a scalar query or RETURNING did not return a row', () => {
  assert.throws(() => requiredRow({rows: []}), /Expected a database row/);
  assert.equal(requiredRow({rows: [{value: 0}]}).value, 0);
});

const fiscal = { documents: 0, assessments: 0, obligations: 0 };
const payroll = { runs: 0, time_entries: 0, leaves: 0, employmentEvents: 0, salaryAdjustments: 0, employeesWithoutClosedRun: 0 };
const accounting = { journals: 0, reconciliations: 0, pendingDepreciations: 0, unpostedDepreciations: 0, unpostedFiscalAssessments: 0, unpostedPayrollRuns: 0, unpostedAdvanceCredits: 0, pendingExecutions: 0, debits: '0', credits: '0' };
for (const [name, empty] of [['closeAccountingPeriod', accounting], ['closePayrollPeriod', payroll], ['closeFiscalPeriod', fiscal]] as const) {
  const params = { employerId: 'employer', establishmentId: randomUUID(), competence: '2026-12' };
  // All three paths lock the same establishment before checking their own pending items.
  const lockRows: Record<string,unknown>[][] = name==='closeAccountingPeriod'
    ? [[],[],[{payroll:false,fiscal:false}],[],[]]
    : name==='closePayrollPeriod'
      ? [[{establishment_id:params.establishmentId}],[],[],[],[]]
      // The last month of a quarter also looks for presumed-profit rules.
      : [[],[],[],[],[],[]];
  if(name==='closeFiscalPeriod')test('Cancelamento do SIEG após validação bloqueia o fechamento fiscal',async()=>{
    const {service,calls}=serviceWithRows([],[],[{cancelled:true}]);
    await assert.rejects(service.closeFiscalPeriod('user',params),/Cancelamento recebido pelo SIEG/);
    assert.match(calls[2]!.sql,/sieg_cancelled/);
  });
  const offset=lockRows.length;
  // The fiscal close also reads assessments, paid anticipations, closed months and settings to carry the credit balance.
  const balance:Record<string,unknown>[][]=name==='closeFiscalPeriod'?[[],[],[],[]]:[];
  test(name + ' checks every blocker separately and rejects incomplete query results', async () => {
    for (const field of Object.keys(empty)) {
      const {service, calls} = serviceWithRows(...lockRows,[{...empty, [field]: 1}]);
      await assert.rejects(service[name]('user', params), /close blocked/);
      assert.equal(calls.length, offset+1);
      const locks=calls.filter(c=>/pg_advisory_xact_lock/.test(c.sql)).map(c=>c.args[0]);
      const expected=['tenant:books:'+params.establishmentId];
      if(name==='closePayrollPeriod')expected.push('tenant:payroll:employer');
      if(name==='closeFiscalPeriod')expected.push('tenant:fiscal:'+params.establishmentId);
      assert.deepEqual(locks,expected);
    }
    const {service} = serviceWithRows(...lockRows,[{}]);
    await assert.rejects(service[name]('user', params), /close blocked/);
  });
  test(name + ' allows a clear period and records evidence', async () => {
    const {service, calls} = serviceWithRows(...lockRows,[empty],...balance,[{id: 'closure', status: 'closed'}], []);
    const result = await service[name]('user', params);
    assert.equal(result.status, 'closed');
    const at=offset+1+balance.length;
    assert.match(calls[at]!.sql, /INSERT INTO \S+period_closures/);
    assert.equal(calls[at]!.args[3], JSON.stringify(name==='closeFiscalPeriod'?{...empty,balances:[]}:empty));
    assert.match(calls[at+1]!.sql, /audit.events/);
  });
}

test('corporate attachments are recorded as received and stay pending until human review', async () => {
  const caseId = randomUUID(), documentId = randomUUID();
  const checklist = [{ requirementCode: 'ID', documentCount: 0, validated: false, required: true, missing: true }];
  const {service, calls} = serviceWithRows([{status: 'pending_documents', checklist}], [{id: documentId}], [{document_id: documentId}], [], [], []);
  const result = await service.attachCorporateDocument('user', caseId, {documentId, requirementCode:'ID'});
  assert.equal(result.status, 'pending_documents');
  assert.match(calls[2]!.sql, /'received'/);
  assert.deepEqual(JSON.parse(String(calls[3]!.args[2])), [{...checklist[0], documentCount: 1, validated: false}]);
  assert.match(calls[5]!.sql, /audit.events/);
});

test('corporate checklist rejects unknown requirements, late attachments and premature protocol', async () => {
  const caseId = randomUUID(), documentId = randomUUID();
  const input = {documentId, requirementCode: 'unknown'};
  await assert.rejects(serviceWithRows([{status: 'pending_documents',checklist:[]}]).service.attachCorporateDocument('user',caseId,input), /Unknown requirement/);
  await assert.rejects(serviceWithRows([{status: 'approved'}]).service.attachCorporateDocument('user',caseId,input), /after submission/);
  await assert.rejects(serviceWithRows([{status: 'ready_review'}], [], [{}]).service.transitionCorporateCase('user', caseId, {status:'protocolled',externalProtocol:'123',externalSystem:'TEST'}), /must be validated/);
});

test('review endpoints reject fabricated states before touching the database', async () => {
  const {service} = serviceWithRows();
  await assert.rejects(service.reviewFiscalDocument('user','id','posted' as never), /Invalid fiscal/);
  await assert.rejects(service.approveTimeEntry('user','id','processed' as never), /Invalid payroll/);
  await assert.rejects(service.reviewLeavePeriod('user','id','cancelled' as never), /Invalid payroll/);
  await assert.rejects(service.reviewCorporateDocument('user','case','doc','received' as never), /Invalid document/);
});

test('approved obligations accept receipt evidence after closure without changing the prepared document', async () => {
  const approved = [{status:'approved', approvedBy:'other'}];
  const input = {status:'transmitted' as const, receiptDocumentId: randomUUID(), externalProtocol:'external'};
  const {service} = serviceWithRows(approved, [{}], [{}], [{status:'transmitted'}], []);
  assert.equal((await service.transitionTaxObligation('user','id',input)).status, 'transmitted');
  await assert.rejects(serviceWithRows(approved,[{}]).service.transitionTaxObligation('user','id',{...input,preparedDocumentId:randomUUID()}), /only be linked/);
  await assert.rejects(serviceWithRows(approved,[{}]).service.transitionTaxObligation('other','id',input), /approver cannot transmit/);
});

test('independent review approves only completed reconciliations or statements', async () => {
  const scope = [[{establishmentId:randomUUID(),competence:'2026-09'}],[],[]];
  const pending = {status: 'requires_review', author:'user', statement:false, reconciled:false};
  await assert.rejects(serviceWithRows(...scope,[pending]).service.approveAccountingExecution('other','id'), /completed reconciliations/);
  await assert.rejects(serviceWithRows(...scope,[{...pending,statement:true}]).service.approveAccountingExecution('user','id'), /preparer/);
  for (const eligible of ['statement', 'reconciled']) {
    const mapping=[{lineCode:'CAIXA',label:'Caixa',lineType:'DETAIL',accountCodes:['1']}];
    const current=eligible==='statement'
      ? {id:'id',status:pending.status,input:{competence:'2026-09',mapping,statementType:'BALANCE_SHEET',periodStart:'INCEPTION'},
         result:{ledgerVersion:sha256({lines:[],mapping,start:null}),totalCents:'0'}}
      : {id:'id',status:pending.status,account:'1',version:sha256([])};
    const {service,calls} = serviceWithRows(...scope,[{...pending,[eligible]:true}],[current],[],[{status:'approved'}],[]);
    const approved = await service.approveAccountingExecution('other','id');
    assert.equal(approved.status,'approved');
    assert.match(calls.at(-1)!.sql,/audit.events/);
  }
});
