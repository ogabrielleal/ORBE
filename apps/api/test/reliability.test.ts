import assert from 'node:assert/strict';
import { createServer, type AddressInfo } from 'node:net';
import test from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Pool } from 'pg';
import { traceOf } from '../src/common/filters/database-exception.filter.js';
import { env } from '../src/config/env.js';
import { TenantDatabaseService } from '../src/database/tenant-database.service.js';
import { insertJournalLines } from '../src/engines/bulk-insert.js';
import { domain } from '../src/engines/domain.js';
import { readSefazReply } from '../src/official/sefaz-reply.js';
import { ClamAvScannerService } from '../src/production/antivirus/clamav-scanner.service.js';
import { paymentStep } from '../src/saas/mercado-pago-payment.js';
import { escapeHtml, renderTemplate } from '../src/technology/notification-worker.service.js';

const user = '10000000-0000-4000-8000-000000000001';
/** Pool that records the statements and answers what each test needs. */
function fakeDatabase(answer: (sql: string) => { command?: string } | Error | undefined = () => undefined) {
  const sent: string[] = [];
  const client = {
    on() {}, off() {}, release() {},
    async query(sql: string) {
      sent.push(sql.trim().split('\n')[0]!);
      const custom = answer(sql);
      if (custom instanceof Error) throw custom;
      return { command: sql.split(' ')[0], rowCount: 1, rows: [{ issued: String(Math.floor(Date.now() / 1000)) }], ...custom };
    }
  };
  return { sent, db: new TenantDatabaseService({ connect: async () => client } as unknown as Pool) };
}

test('a COMMIT answered with ROLLBACK is a failure and removes the stored file', async () => {
  const { db } = fakeDatabase(sql => sql === 'COMMIT' ? { command: 'ROLLBACK' } : undefined);
  let removed = 0;
  await assert.rejects(db.withUserContext(user, async () => { db.onRollback(async () => { removed++; }); }), /não foi gravada/);
  assert.equal(removed, 1);
});

test('stored files stay after a saved transaction and when the connection drops during COMMIT', async () => {
  let removed = 0;
  const work = (db: TenantDatabaseService) => db.withUserContext(user, async () => { db.onRollback(async () => { removed++; }); });
  await work(fakeDatabase().db);
  await assert.rejects(work(fakeDatabase(sql => sql === 'COMMIT' ? new Error('Connection terminated') : undefined).db));
  assert.equal(removed, 0);
});

test('a failed step returns to its savepoint and the transaction goes on', async () => {
  const { db, sent } = fakeDatabase();
  await db.withUserContext(user, async () => {
    await assert.rejects(db.savepoint(async () => { throw new Error('step'); }), /step/);
    await db.query('SELECT 7');
  });
  assert.deepEqual(sent.slice(-5), ['SAVEPOINT step', 'ROLLBACK TO SAVEPOINT step', 'RELEASE SAVEPOINT step', 'SELECT 7', 'COMMIT']);
});

test('an antivirus that closes the connection without answering blocks the upload instead of hanging', { timeout: 5000 }, async () => {
  const server = createServer(socket => { socket.resume(); socket.on('end', () => socket.end()); });
  await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready));
  const before = { mode: env.ORBE_ANTIVIRUS_MODE, host: env.ORBE_CLAMAV_HOST, port: env.ORBE_CLAMAV_PORT };
  Object.assign(env, { ORBE_ANTIVIRUS_MODE: 'clamav', ORBE_CLAMAV_HOST: '127.0.0.1', ORBE_CLAMAV_PORT: (server.address() as AddressInfo).port });
  try { await assert.rejects(new ClamAvScannerService().assertClean(Buffer.from('teste')), /upload bloqueado/); }
  finally {
    Object.assign(env, { ORBE_ANTIVIRUS_MODE: before.mode, ORBE_CLAMAV_HOST: before.host, ORBE_CLAMAV_PORT: before.port });
    server.close();
  }
});

test('engine validations answer 400 and keep the status of known errors', () => {
  assert.throws(() => domain(() => { throw new Error('Débitos e créditos divergem.'); }),
    (error: unknown) => error instanceof BadRequestException && error.message === 'Débitos e créditos divergem.');
  assert.throws(() => domain(() => { throw new ConflictException('Fechado.'); }), ConflictException);
  assert.throws(() => domain(() => (undefined as unknown as string).length), /Dados incompletos/);
  assert.equal(domain(() => 5), 5);
});

test('the trace of an unexpected error has no message and no detail', () => {
  const error = Object.assign(new Error('Key (email)=(pessoa@exemplo.test)'), { code: 'XX000', detail: 'pessoa@exemplo.test' });
  const trace = JSON.stringify(traceOf(error));
  assert.ok(trace.includes('XX000') && trace.includes('reliability.test'));
  assert.ok(!trace.includes('exemplo.test'));
});

test('SEFAZ: the situation comes from the document, not from the batch', () => {
  const reply = (inner: string) => `<ns:retEnviNFe><ns:cStat>104</ns:cStat>${inner}</ns:retEnviNFe>`;
  const document = (code: string, protocol = '') => reply(`<ns:infProt Id="a"><ns:cStat>${code}</ns:cStat>${protocol}</ns:infProt>`);
  assert.deepEqual(readSefazReply(document('100', '<ns:nProt>135</ns:nProt>')), { statusCode: '100', protocol: '135', status: 'accepted' });
  assert.equal(readSefazReply(document('539')).status, 'rejected');
  assert.deepEqual(readSefazReply('<retEnviNFe><cStat>103</cStat><nRec>77</nRec></retEnviNFe>'), { statusCode: '103', protocol: '77', status: 'submitted_externally' });
  assert.equal(readSefazReply('').status, 'prepared');
});

test('Mercado Pago: each payment is booked once and a refused card does not close the checkout', () => {
  const pending = { status: 'pending', provider_payment_id: null }, approved = { status: 'approved', provider_payment_id: '1' };
  assert.equal(paymentStep(pending, { id: '1', status: 'rejected' }), 'note');
  assert.equal(paymentStep(pending, { id: '2', status: 'approved' }), 'approve');
  assert.equal(paymentStep(approved, { id: '1', status: 'approved' }), 'done');
  assert.equal(paymentStep(approved, { id: '2', status: 'approved' }), 'review');
  assert.equal(paymentStep(approved, { id: '2', status: 'rejected' }), 'ignore');
  assert.equal(paymentStep(approved, { id: '1', status: 'refunded' }), 'refund');
  assert.equal(paymentStep({ status: 'rejected', provider_payment_id: '1' }, { id: '2', status: 'approved' }), 'review');
});

test('an incomplete bulk insert is refused and lines keep their order', async () => {
  const line = { accountCode: '1', debitCents: '10', creditCents: '0' };
  let rows: { lineNumber: number }[] = [];
  const db = (count: number) => ({ async query(_: string, values: unknown[]) { rows = JSON.parse(String(values.at(-1))); return { rowCount: count }; } });
  await insertJournalLines(db(2), 'tenant', 'entry', [line, line]);
  assert.deepEqual(rows.map(row => row.lineNumber), [1, 2]);
  await assert.rejects(insertJournalLines(db(1), 'tenant', 'entry', [line, line]), /Incomplete insert/);
});

test('data written in a notification cannot become HTML', () => {
  assert.equal(renderTemplate('<b>{{name}}</b>', { name: '<img src=x>' }, escapeHtml), '<b>&lt;img src=x&gt;</b>');
});
