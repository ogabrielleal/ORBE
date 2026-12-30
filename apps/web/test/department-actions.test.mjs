import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actions, advanceActions, catalogAction, corporateDocumentsAction, decisionActions, ruleReviewAction, departmentRequest, revenueWindow } from '../lib/department-actions.ts';
import { apiRequest, documentBlob } from '../lib/api.ts';

const id = '10000000-0000-4000-8000-000000000001';
const document = '20000000-0000-4000-8000-000000000002';

test('department forms match the methods and paths exposed by the controller', () => {
  const source = readFileSync(new URL('../../api/src/engines/engines.controller.ts', import.meta.url), 'utf8');
  const prefix = source.match(/@Controller\(['"]([^'"]+)['"]\)/)[1];
  const routes = [...source.matchAll(/@(Get|Post|Patch|Put|Delete)\(['"]([^'"]+)['"]\)/g)]
    .map(([,method,path]) => method.toUpperCase() + ' /' + prefix + '/' + path.replace(':caseId', ':id'));
  const forms = [...Object.values(actions),catalogAction,ruleReviewAction,corporateDocumentsAction,...Object.values(decisionActions),...Object.values(advanceActions)].map(action => action.method + ' ' + action.path);
  assert.equal(actions.partnerPay.body.runType,'PRO_LABORE');
  assert.deepEqual([...new Set(forms)].sort(), routes.sort());
});

test('Simples revenue window ends two months before the period from 2027 on', () => {
  assert.deepEqual(['2026-12','2027-01','2027-03','2028-02'].map(revenueWindow),
    ['12/2025 a 11/2026','12/2025 a 11/2026','02/2026 a 01/2027','01/2027 a 12/2027']);
});

test('every department form resolves its parameters and omits GET request bodies', () => {
  for (const [key, action] of Object.entries(actions)) {
    const input=structuredClone(action.body);
    if(key==='fiscalBatch')input.documents[0].normalizedPayload.items[0].metadata.operation='VENDA';
    const request = departmentRequest(key, id, document, input, '{"schemaVersion":1}');
    assert.doesNotMatch(request.path, /:/);
    assert.equal(request.body === undefined, action.method === 'GET');
    if (action.target) assert.throws(() => departmentRequest(key, '../', document, action.body), /UUID/);
  }
});

test('corporate document review needs both a case and a document ID', () => {
  const {body} = actions.corporateReview;
  assert.throws(() => departmentRequest('corporateReview', id, '', body), /UUID/);
  const request = departmentRequest('corporateReview', id, document, body);
  assert.equal(request.path, '/tenants/current/engines/corporate/cases/' + id + '/documents/' + document + '/review');
  assert.equal(request.body.decision, 'validated');
});

test('accounting approval targets a single execution without adding approval data', () => {
  assert.deepEqual(departmentRequest('accountingExecutionApprove', id, '', {}), {
    path: '/tenants/current/engines/accounting/executions/' + id + '/approve',
    method: 'POST',
    body: {}
  });
});

test('fiscal obligation transitions only send evidence for the selected status', () => {
  const input = {status:'in_progress', preparedDocumentId:id, receiptDocumentId:document, externalProtocol:'A'};
  const request = status => departmentRequest('fiscalObligationTransition', id, '', {...input, status}).body;
  assert.deepEqual(request('in_progress'), {status:'in_progress'});
  assert.deepEqual(request('prepared'), {status:'prepared', preparedDocumentId:id});
  assert.deepEqual(request('transmitted'), {status:'transmitted', receiptDocumentId:document, externalProtocol:'A'});
});

test('rule versions and payroll events parse JSON objects and omit optional empty fields', () => {
  for (const [key,field] of [['rulesVersion','rules'], ['payrollEmployeeEvent','payload']]) {
    const request = file => departmentRequest(key, id, '', actions[key].body, file).body;
    for (const malformed of [undefined, '{', '[]', 'null']) assert.throws(() => request(malformed), /JSON/);
    const body = request('{"schemaVersion":1}');
    assert.deepEqual(body[field], {schemaVersion:1});
    assert.equal(body.validTo, undefined);
    assert.equal(body.sourceDocumentId, undefined);
  }
});

test('empty subscription responses represent a tenant without an active plan', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));
  assert.equal(await apiRequest('/tenants/current/billing/subscription', 'test', {tenantId:id}), null);
});

test('GED downloads preserve file bytes and scope the request to the active office', async t => {
  const data = new Uint8Array([0, 1, 255, 128, 0]);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/tenants/current/documents/' + document + '/download'));
    assert.equal(options.headers.Authorization, 'Bearer test');
    assert.equal(options.headers['X-Tenant-Id'], id);
    assert.equal(options.cache, 'no-store');
    return new Response(data);
  });
  const blob = await documentBlob(document, 'test', id);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), data);
});

test('GED downloads require a tenant and return the API error instead of a file on denial', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({message:'Sem permissão para baixar o documento.'}, {status:403})
  );
  await assert.rejects(documentBlob(document, 'test', ''), /escritório/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(documentBlob(document, 'test', id), /Sem permissão/);
});

test('a folha envia somente os campos da modalidade escolhida',()=>{
  const special=(runType)=>departmentRequest('payrollSpecial','','',{...actions.payrollSpecial.body,runType}).body.employees[0];
  assert.equal('installment' in special('VACATION'),false);
  assert.equal('days' in special('THIRTEENTH'),false);
  assert.equal('terminationCode' in special('TERMINATION'),true);
  assert.equal('alimonyCents' in special('VACATION'),true);
  assert.equal('alimonyThirteenthCents' in special('VACATION'),false);
  assert.equal('alimonyThirteenthCents' in special('TERMINATION'),true);
  const correction=departmentRequest('payrollCalculate','','',{...actions.payrollCalculate.body,runType:'COMPLEMENTARY'}).body;
  assert.equal('advancePaidCents' in correction.employees[0],false);
  assert.equal('includeApprovedTimeEntries' in correction,false);
});
