import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIntegrationEnvelope,
  integrationRetryDelaySeconds,
  isPrivateAddress,
  normalizeSecretReference,
  resolveIntegrationSecret,
  signWebhookBody,
  validateOutboundUrl
} from '../src/technology/integration-worker.rules.js';

test('integration retry delay is exponential and capped', () => {
  assert.equal(integrationRetryDelaySeconds(1), 15);
  assert.equal(integrationRetryDelaySeconds(2), 30);
  assert.equal(integrationRetryDelaySeconds(9), 3600);
  assert.equal(integrationRetryDelaySeconds(20), 3600);
});

test('secret references map to deterministic environment variable names', () => {
  assert.equal(normalizeSecretReference('finance-main_v2'), 'FINANCE_MAIN_V2');
  assert.throws(() => normalizeSecretReference('../secret'));
});

test('secret values are read from environment and require minimum entropy length', () => {
  process.env.ORBE_WEBHOOK_SECRET_TEST_REF = '0123456789abcdef0123456789abcdef';
  assert.equal(resolveIntegrationSecret('test-ref', 'ORBE_WEBHOOK_SECRET_'), process.env.ORBE_WEBHOOK_SECRET_TEST_REF);
  process.env.ORBE_WEBHOOK_SECRET_TEST_REF = 'short';
  assert.throws(() => resolveIntegrationSecret('test-ref', 'ORBE_WEBHOOK_SECRET_'));
  delete process.env.ORBE_WEBHOOK_SECRET_TEST_REF;
});

test('webhook signatures are deterministic HMAC-SHA256 values', () => {
  const signature = signWebhookBody('{"ok":true}', 'secret-value');
  assert.match(signature, /^sha256=[a-f0-9]{64}$/);
  assert.equal(signature, signWebhookBody('{"ok":true}', 'secret-value'));
  assert.notEqual(signature, signWebhookBody('{"ok":false}', 'secret-value'));
});

test('outbound URLs require HTTPS and an exact allowlisted host', () => {
  assert.equal(validateOutboundUrl('https://hooks.example.com/events', 'hooks.example.com').hostname, 'hooks.example.com');
  assert.throws(() => validateOutboundUrl('http://hooks.example.com/events', 'hooks.example.com'));
  assert.throws(() => validateOutboundUrl('https://other.example.com/events', 'hooks.example.com'));
  assert.throws(() => validateOutboundUrl('https://127.0.0.1/events', '127.0.0.1'));
  assert.throws(() => validateOutboundUrl('https://user:pass@hooks.example.com/events', 'hooks.example.com'));
});

test('private and reserved IP ranges are rejected', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('2606:4700:4700::1111'), false);
});

test('integration envelope is stable and contains only the expected contract', () => {
  assert.deepEqual(buildIntegrationEnvelope({
    runId: 'run-1', providerCode: 'webhook.generic', operationCode: 'invoice.created',
    direction: 'outbound', payload: { invoiceId: 'inv-1' }, occurredAt: '2026-12-10T00:00:00.000Z'
  }), {
    id: 'run-1', provider: 'webhook.generic', operation: 'invoice.created', direction: 'outbound',
    occurredAt: '2026-12-10T00:00:00.000Z', payload: { invoiceId: 'inv-1' }
  });
});
