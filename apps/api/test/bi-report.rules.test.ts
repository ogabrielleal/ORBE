import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportPayload, isBuiltinReportCode, retryDelaySeconds } from '../src/technology/bi-report.rules.js';

test('accepts only allowlisted deterministic report codes', () => {
  assert.equal(isBuiltinReportCode('orbe.platform.summary'), true);
  assert.equal(isBuiltinReportCode('orbe.partners.overview'), true);
  assert.equal(isBuiltinReportCode('orbe.queues.health'), true);
  assert.equal(isBuiltinReportCode('custom.sql'), false);
});

test('wraps report data in a versioned payload', () => {
  const generatedAt = '2026-12-09T12:00:00.000Z';
  const payload = buildReportPayload('orbe.partners.overview', { groups: [{ status: 'active', total: 3 }] }, generatedAt);
  assert.deepEqual(payload, {
    schemaVersion: 1,
    reportCode: 'orbe.partners.overview',
    generatedAt,
    data: { groups: [{ status: 'active', total: 3 }] }
  });
});

test('uses bounded exponential retry delays', () => {
  assert.equal(retryDelaySeconds(1), 15);
  assert.equal(retryDelaySeconds(2), 30);
  assert.equal(retryDelaySeconds(3), 60);
  assert.equal(retryDelaySeconds(99), 1920);
  assert.equal(retryDelaySeconds(-5), 15);
});
