import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { signRequestContext } from '../src/database/request-context-signature.js';

const secret = 'a'.repeat(64);
const userId = '00000000-0000-4000-8000-000000000001';
const tenantId = '00000000-0000-4000-8000-000000000002';
const issuedAt = '1796673600';

test('signRequestContext uses the canonical user|tenant|issuedAt payload', () => {
  const result = signRequestContext(userId.toUpperCase(), tenantId.toUpperCase(), issuedAt, secret);
  const expected = createHmac('sha256', secret).update(`${userId}|${tenantId}|${issuedAt}`, 'utf8').digest('hex');
  assert.equal(result.userId, userId);
  assert.equal(result.tenantId, tenantId);
  assert.equal(result.signature, expected);
});

test('signRequestContext represents a user-only context with an empty tenant field', () => {
  const result = signRequestContext(userId, undefined, issuedAt, secret);
  const expected = createHmac('sha256', secret).update(`${userId}||${issuedAt}`, 'utf8').digest('hex');
  assert.equal(result.tenantId, '');
  assert.equal(result.signature, expected);
});

test('signRequestContext rejects malformed identities, timestamps and secrets', () => {
  assert.throws(() => signRequestContext('not-a-uuid', tenantId, issuedAt, secret));
  assert.throws(() => signRequestContext('00000000-0000-4000-8000-00000000000-', tenantId, issuedAt, secret));
  assert.throws(() => signRequestContext(userId, 'not-a-uuid', issuedAt, secret));
  assert.throws(() => signRequestContext(userId, tenantId, '123', secret));
  assert.throws(() => signRequestContext(userId, tenantId, issuedAt, 'short'));
});
