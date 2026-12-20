import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { decryptBackupFile, parseBackupKey, sha256File } from './lib/backup-crypto.mjs';
import { ROOT, capture, composeArgs, loadRootEnv, run } from './lib/backup-runtime.mjs';

function runWithInput(command, args, inputPath) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: ROOT, env: process.env, stdio: ['pipe', 'inherit', 'inherit'] });
    const input = createReadStream(inputPath);
    input.pipe(child.stdin);
    let error;
    child.once('error', (value) => { error = value; });
    child.once('close', (code, signal) => {
      if (error) reject(error);
      else if (code === 0) resolvePromise();
      else reject(new Error(`${command} ${args.join(' ')} failed (${signal ?? code}).`));
    });
  });
}

const backupPath = process.argv[2];
if (!backupPath) {
  console.error('Usage: node scripts/backup-verify.mjs <backup-file> [--deep]');
  process.exit(2);
}
const deep = process.argv.includes('--deep');
let temp;
const verifyDatabases = [];
try {
  const env = await loadRootEnv();
  Object.assign(process.env, env);
  const key = parseBackupKey(env.ORBE_BACKUP_ENCRYPTION_KEY);
  const absoluteBackup = resolve(ROOT, backupPath);
  await stat(absoluteBackup);
  temp = await mkdtemp(resolve(tmpdir(), 'orbe-backup-verify-'));
  const archive = resolve(temp, 'bundle.tar.gz');
  const extracted = resolve(temp, 'extracted');
  await decryptBackupFile(absoluteBackup, archive, key);
  await run('tar', ['-tzf', archive], { stdio: 'ignore' });
  await run('tar', ['-xzf', archive, '-C', temp]);
  const manifest = JSON.parse(await readFile(resolve(temp, 'manifest.json'), 'utf8'));
  if (manifest.format !== 'orbe-encrypted-bundle-v1' || !['orbe', 'keycloak'].every((name) => manifest.databases.includes(name))) throw new Error('Backup manifest is incompatible or incomplete.');
  for (const [file, expected] of Object.entries(manifest.files ?? {})) {
    const path = resolve(temp, file);
    const actual = await sha256File(path);
    const info = await stat(path);
    if (actual !== expected.sha256 || info.size !== expected.bytes) throw new Error(`Checksum or size mismatch: ${file}`);
  }
  await run('tar', ['-tzf', resolve(temp, 'storage.tar.gz')], { stdio: 'ignore' });
  console.log(`[ORBE backup verify] Bundle integrity and SHA-256 checks passed (${manifest.storageDriver} storage).`);

  if (deep) {
    const suffix = `${process.pid}_${Date.now()}`;
    const dbs = [`orbe_verify_${suffix}`, `keycloak_verify_${suffix}`];
    for (const db of dbs) {
      if (!/^[a-z0-9_]+$/.test(db)) throw new Error('Invalid temporary database name.');
      await run('docker', composeArgs(['exec', '-T', 'postgres', 'createdb', '-U', 'postgres', db]));
      verifyDatabases.push(db);
    }
    await runWithInput('docker', composeArgs(['exec', '-T', 'postgres', 'pg_restore', '-U', 'postgres', '-d', dbs[0], '--exit-on-error']), resolve(temp, 'orbe.dump'));
    await runWithInput('docker', composeArgs(['exec', '-T', 'postgres', 'pg_restore', '-U', 'postgres', '-d', dbs[1], '--exit-on-error']), resolve(temp, 'keycloak.dump'));
    const migrationCount = await capture('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', dbs[0], '-tA', '-c', `SELECT count(*) FROM public.schema_migrations`]));
    if (!/^\d+$/.test(migrationCount) || Number(migrationCount) < 1) throw new Error('Restored ORBE database does not contain a valid schema_migrations ledger.');
    const keycloakRealm = await capture('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', dbs[1], '-tA', '-c', `SELECT to_regclass('public.realm') IS NOT NULL`]));
    if (keycloakRealm !== 't') throw new Error('Restored Keycloak database is missing the realm table.');
    console.log(`[ORBE backup verify] Deep restore passed: ORBE migrations=${migrationCount}; Keycloak realm table present.`);
  }
} catch (error) {
  console.error(`[ORBE backup verify] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  for (const db of verifyDatabases.reverse()) {
    try { await run('docker', composeArgs(['exec', '-T', 'postgres', 'dropdb', '-U', 'postgres', '--if-exists', db])); }
    catch (error) { console.error(`[ORBE backup verify] Could not remove temporary database ${db}: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; }
  }
  if (temp) await rm(temp, { recursive: true, force: true });
}
