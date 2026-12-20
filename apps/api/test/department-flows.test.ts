import test from 'node:test';
import assert from 'node:assert/strict';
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
const accounting = { journals: 0, reconciliations: 0, pendingDepreciations: 0, unpostedDepreciations: 0, unpostedFiscalAssessments: 0, unpostedPayrollRuns: 0, pendingExecutions: 0, debits: '0', credits: '0' };
for (const [name, empty] of [['closeAccountingPeriod', accounting], ['closePayrollPeriod', payroll], ['closeFiscalPeriod', fiscal]] as const) {
  const params = { employerId: 'employer', establishmentId: 'establishment', competence: '2026-12' };
  const lockRows:Record<string,unknown>[][]=name==='closeAccountingPeriod'?[]:[[]];
  const offset=lockRows.length;
  test(name + ' checks every blocker separately and rejects incomplete query results', async () => {
    for (const field of Object.keys(empty)) {
      const {service, calls} = serviceWithRows(...lockRows,[{...empty, [field]: 1}]);
      await assert.rejects(service[name]('user', params), /close blocked/);
      assert.equal(calls.length, offset+1);
      if(offset){
        assert.match(calls[0]!.sql,/pg_advisory_xact_lock/);
        assert.equal(calls[0]!.args[0],name==='closePayrollPeriod'?'tenant:payroll:employer':'tenant:fiscal:establishment');
      }
    }
    const {service} = serviceWithRows(...lockRows,[{}]);
    await assert.rejects(service[name]('user', params), /close blocked/);
  });
  test(name + ' allows a clear period and records evidence', async () => {
    const {service, calls} = serviceWithRows(...lockRows,[empty], [{id: 'closure', status: 'closed'}], []);
    const result = await service[name]('user', params);
    assert.equal(result.status, 'closed');
    assert.match(calls[offset+1]!.sql, /period_closures/);
    assert.equal(calls[offset+1]!.args[3], JSON.stringify(empty));
    assert.match(calls[offset+2]!.sql, /audit.events/);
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
  const pending = {status: 'requires_review', author:'user', statement:false, reconciled:false};
  await assert.rejects(serviceWithRows([pending]).service.approveAccountingExecution('other','id'), /completed reconciliations/);
  await assert.rejects(serviceWithRows([{...pending,statement:true}]).service.approveAccountingExecution('user','id'), /preparer/);
  for (const eligible of ['statement', 'reconciled']) {
    const {service,calls} = serviceWithRows([{...pending,[eligible]:true}],[{status:'approved'}],[]);
    const approved = await service.approveAccountingExecution('other','id');
    assert.equal(approved.status,'approved');
    assert.match(calls[2]!.sql,/audit.events/);
  }
});
