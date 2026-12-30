import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Pool } from 'pg';
import { signRequestContext } from '../src/database/request-context-signature.js';

const user = '00000000-0000-4000-8000-000000000001';
const secret = 'a'.repeat(64);
Object.assign(process.env, {
  NODE_ENV: 'test', ORBE_ENV_FILE: 'nonexistent.test.env', ORBE_CONTEXT_HMAC_SECRET: secret,
  DATABASE_URL: 'postgres://localhost/test', OIDC_ISSUER_URL: 'http://localhost',
  OIDC_JWKS_URL: 'http://localhost/jwks'
});
const { TenantDatabaseService } = await import('../src/database/tenant-database.service.js');

function fixture(stamp: string) {
  const calls: string[] = [];
  let active = false;
  let args: string[] = [];
  let discarded: boolean | undefined;
  const client = Object.assign(new EventEmitter(), {
    async query(sql: string, values?: string[]) {
      assert.equal(active, false, 'overlapping query on one client');
      active = true;
      calls.push(sql);
      await new Promise(resolve => setImmediate(resolve));
      active = false;
      if (sql === 'FAIL') throw new Error('query rejected');
      if (sql.includes('transaction_timestamp()')) return { rows: [{ issued: stamp }] };
      if (values) args = values;
      return { rows: [], command: sql.split(' ')[0] };
    },
    release(destroy: boolean) { discarded = destroy; }
  });
  const db = new TenantDatabaseService({ connect: async () => client } as unknown as Pool);
  return { db, calls, client, args: () => args, discarded: () => discarded };
}

test('scoped transactions sign the PostgreSQL time even with a different host clock', async () => {
  const stamp = '1700000000';
  const t = fixture(stamp);
  const signed = signRequestContext(user, undefined, stamp, secret);
  await t.db.withUserContext(user, async () => {
    assert.deepEqual(t.args(), [user, '', stamp, signed.signature]);
  });
  assert.equal(t.calls[0], 'BEGIN');
  assert.equal(t.calls.at(-1), 'COMMIT');
  assert.equal(t.discarded(), false);
  assert.equal(t.client.listenerCount('error'), 0);
});

test('an invalid database timestamp rolls back before scoped work starts', async () => {
  const t = fixture('invalid');
  await assert.rejects(t.db.withUserContext(user, async () => assert.fail()), /timestamp/);
  assert.equal(t.calls.at(-1), 'ROLLBACK');
  assert.deepEqual(t.args(), []);
});

test('a connection lost during a transaction is discarded and its listener removed', async () => {
  const t = fixture('1700000000');
  await assert.rejects(t.db.withUserContext(user, async () => {
    t.client.emit('error', new Error('disconnected'));
    throw new Error('query failed');
  }), /query failed/);
  assert.equal(t.discarded(), true);
  assert.equal(t.client.listenerCount('error'), 0);
});

test('parallel queries share a single ordered stream and drain before commit or rollback', async () => {
  for (const fail of [false, true]) {
    const t = fixture('1700000000');
    const first = fail ? 'FAIL' : 'SELECT 1';
    const action = t.db.withUserContext(user, async () => Promise.all([t.db.query(first), t.db.query('SELECT 2')]));
    if (fail) await assert.rejects(action, /query rejected/);
    else await action;
    assert.deepEqual(t.calls.slice(-3), [first, 'SELECT 2', fail ? 'ROLLBACK' : 'COMMIT']);
  }
});
