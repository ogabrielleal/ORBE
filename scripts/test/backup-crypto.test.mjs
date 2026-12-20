import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { decryptBackupFile, encryptBackupFile, parseBackupKey, sha256File } from '../lib/backup-crypto.mjs';

test('backup encryption round-trips and authenticates the payload', async () => {
  const directory = await mkdtemp(resolve(tmpdir(), 'orbe-backup-crypto-test-'));
  try {
    const input = resolve(directory, 'source.bin');
    const encrypted = resolve(directory, 'backup.enc');
    const decrypted = resolve(directory, 'restored.bin');
    const content = Buffer.from('ORBE encrypted backup test payload\n'.repeat(128));
    const key = Buffer.alloc(32, 7);
    await writeFile(input, content);
    await encryptBackupFile(input, encrypted, key);
    await decryptBackupFile(encrypted, decrypted, key);
    assert.deepEqual(await readFile(decrypted), content);
    assert.equal(await sha256File(input), await sha256File(decrypted));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('backup decryption rejects a tampered encrypted file', async () => {
  const directory = await mkdtemp(resolve(tmpdir(), 'orbe-backup-tamper-test-'));
  try {
    const input = resolve(directory, 'source.bin');
    const encrypted = resolve(directory, 'backup.enc');
    const tampered = resolve(directory, 'tampered.enc');
    const output = resolve(directory, 'output.bin');
    const key = Buffer.alloc(32, 9);
    await writeFile(input, 'important backup bytes');
    await encryptBackupFile(input, encrypted, key);
    const bytes = await readFile(encrypted);
    bytes[bytes.length - 1] ^= 0xff;
    await writeFile(tampered, bytes);
    await assert.rejects(() => decryptBackupFile(tampered, output, key));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('backup key requires canonical base64 encoding of exactly 32 bytes', () => {
  const key = Buffer.alloc(32, 1).toString('base64');
  assert.equal(parseBackupKey(key).length, 32);
  assert.throws(() => parseBackupKey('not-a-key'));
  assert.throws(() => parseBackupKey(Buffer.alloc(16, 1).toString('base64')));
});
