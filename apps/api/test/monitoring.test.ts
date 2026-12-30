import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import { Collector, collector, currentStatus, openAlerts, percentile, statementName, type Snapshot } from '../src/monitoring/metrics.js';
import { requestTimer } from '../src/monitoring/request-timer.js';
import { WebTimesController } from '../src/monitoring/monitoring.controller.js';

const office = '00000000-0000-4000-8000-000000000001';
const empty = Array<number>(11).fill(0);
const calm = (): Snapshot => ({api: {requests: 100, failed: 0, max: 40, histogram: [100, ...empty.slice(1)]}, components: [], queues: []});

describe('monitoring', () => {
  it('adds the times by name and office and clears after saving', () => {
    const c = new Collector();
    c.add('api', 'GET /x', 30, 'ok', office); c.add('api', 'GET /x', 700, 'failed', office); c.add('api', 'GET /x', 10, 'rejected', 'texto qualquer');
    const [first, second] = c.take();
    assert.deepEqual({...first, histogram: undefined}, {kind: 'api', name: 'GET /x', tenant_id: office, requests: 2, rejected: 0, failed: 1, total_ms: 730, max_ms: 700, histogram: undefined});
    assert.equal(second!.tenant_id, null);
    assert.equal(c.take().length, 0);
  });
  it('estimates percentiles inside the measured limits', () => {
    assert.equal(percentile(empty, .95, 0), 0);
    assert.equal(percentile([100, ...empty.slice(1)], .5, 25), 13);
    assert.ok(percentile([90, 0, 0, 0, 0, 0, 0, 10, 0, 0, 0], .95, 1400) > 1000);
    assert.equal(percentile([...empty.slice(1), 1], .95, 12000), 11900);
  });
  it('removes every value from the statement', () => {
    const name = statementName(`SELECT * FROM t WHERE cnpj='11222333000181' AND n=42 AND id=$1`);
    assert.equal(name, 'SELECT * FROM t WHERE cnpj=? AND n=? AND id=$1');
  });
  it('opens alerts only outside the limits', () => {
    assert.deepEqual(openAlerts(calm()), []);
    const bad = calm();
    bad.api.failed = 10;
    bad.components = [{code: 'storage', status: 'down', detail: 'Sem resposta', failures: 1, age: 5}, {code: 'worker', status: 'ok', detail: '', failures: 0, age: 600}];
    bad.queues = [{code: 'sieg', pending: 3, failed: 0, oldest: 3600}, {code: 'reports', pending: 1, failed: 2, oldest: 10}];
    assert.deepEqual(openAlerts(bad, 1).map(a => a.code), ['api.failures', 'component.worker', 'queue.sieg', 'failed.reports', 'legal.review']);
    assert.equal(openAlerts({...calm(), api: {requests: 5, failed: 5, max: 9000, histogram: [...empty.slice(1), 5]}}).length, 0, 'few requests are not an alert');
    assert.equal(currentStatus(bad.components[1]!).status, 'down');
  });
  it('measures by the route pattern and trusts the office only after the access check', () => {
    collector.take();
    const run = (status: number, user: unknown) => {
      const response = Object.assign(new EventEmitter(), {statusCode: status});
      requestTimer({method: 'GET', headers: {'x-tenant-id': office}, route: {path: '/api/v1/clients/:id'}, user} as never, response as never, () => undefined);
      response.emit('finish'); response.emit('close');
    };
    run(200, {id: 'u'}); run(403, {id: 'u'}); run(500, undefined);
    const rows = collector.take();
    assert.deepEqual(rows.map(r => [r.name, r.tenant_id, r.requests, r.rejected, r.failed]), [['GET /clients/:id', office, 1, 0, 0], ['GET /clients/:id', null, 2, 1, 1]]);
  });
  it('accepts from the browser only known screens and valid times', () => {
    const web = new WebTimesController(), request = {user: {id: 'u'}} as never;
    web.add(request, {entries: [{screen: 'fiscal', kind: 'open', ms: 900}, {screen: 'Empresa X', kind: 'open', ms: 5}, {screen: 'home', kind: 'open', ms: -1}, null]});
    assert.deepEqual(collector.take().map(r => r.name), ['open:fiscal']);
    assert.throws(() => web.add(request, {entries: 'x'}));
    web.add(request, {entries: [{screen: 'home', kind: 'open', ms: 5}]});
    assert.equal(collector.take().length, 0, 'one delivery every 10 seconds');
  });
});
