import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { decryptBackupFile, parseBackupKey } from './lib/backup-crypto.mjs';
import { ROOT, capture, composeArgs, loadRootEnv, run } from './lib/backup-runtime.mjs';

function runWithInput(command, args, inputPath) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: ROOT, env: process.env, stdio: ['pipe', 'inherit', 'inherit'] });
    createReadStream(inputPath).pipe(child.stdin);
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0 ? resolvePromise() : reject(new Error(`${command} ${args.join(' ')} failed (${signal ?? code}).`)));
  });
}


async function rollbackDatabaseSwap({ promotedNew, renamedOld, stagedDbs, previousDbs, composeArgs, run }) {
  for (const db of [...promotedNew].reverse()) {
    try { await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `ALTER DATABASE ${db} RENAME TO ${stagedDbs[db]}`])); } catch (error) { console.error(`[ORBE restore] Could not demote restored ${db} database: ${error instanceof Error ? error.message : String(error)}`); }
  }
  for (const db of [...renamedOld].reverse()) {
    try { await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `ALTER DATABASE ${previousDbs[db]} RENAME TO ${db}`])); } catch (error) { console.error(`[ORBE restore] Could not restore original ${db} database name: ${error instanceof Error ? error.message : String(error)}`); }
  }
}

const backupPath = process.argv[2];
if (!backupPath) {
  console.error('Usage: ORBE_RESTORE_CONFIRM=YES node scripts/restore.mjs <backup-file>');
  process.exit(2);
}
if (process.env.ORBE_RESTORE_CONFIRM !== 'YES') {
  console.error('Restore refused. Set ORBE_RESTORE_CONFIRM=YES after stopping API/workers and confirming the target environment.');
  process.exit(2);
}

let temp;
let previousStoragePath;
let storageSwapped = false;
let storagePathForRollback;
let renamedOld = [];
let promotedNew = [];
let stagedDbs;
let previousDbs;
try {
  const env = await loadRootEnv();
  Object.assign(process.env, env);
  if (process.env.ORBE_RESTORE_GLOBALS === '1') {
    console.warn('[ORBE restore] ORBE_RESTORE_GLOBALS=1: restoring global PostgreSQL roles; use only on a fresh cluster.');
  }
  const key = parseBackupKey(env.ORBE_BACKUP_ENCRYPTION_KEY);
  const absoluteBackup = resolve(ROOT, backupPath);
  await stat(absoluteBackup);
  console.log('[ORBE restore] Verifying backup and testing restore into temporary databases...');
  await run(process.execPath, ['scripts/backup-verify.mjs', absoluteBackup, '--deep']);

  temp = await mkdtemp(resolve(tmpdir(), 'orbe-restore-'));
  const archive = resolve(temp, 'bundle.tar.gz');
  await decryptBackupFile(absoluteBackup, archive, key);
  await run('tar', ['-xzf', archive, '-C', temp]);
  const manifest = JSON.parse(await readFile(resolve(temp, 'manifest.json'), 'utf8'));

  if (process.env.ORBE_RESTORE_GLOBALS === '1') {
    await runWithInput('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']), resolve(temp, 'globals.sql'));
  }

  console.warn('[ORBE restore] Preparing temporary database restores. Stop API and workers before the final database swap.');
  const suffix = `${process.pid}_${Date.now()}`;
  stagedDbs = { orbe: `orbe_restore_${suffix}`, keycloak: `keycloak_restore_${suffix}` };
  previousDbs = { orbe: `orbe_before_restore_${suffix}`, keycloak: `keycloak_before_restore_${suffix}` };
  for (const db of ['orbe', 'keycloak']) {
    await run('docker', composeArgs(['exec', '-T', 'postgres', 'createdb', '-U', 'postgres', ...(db === 'keycloak' ? ['-O', 'keycloak'] : []), stagedDbs[db]]));
    await runWithInput('docker', composeArgs(['exec', '-T', 'postgres', 'pg_restore', '-U', 'postgres', '-d', stagedDbs[db], '--exit-on-error']), resolve(temp, `${db}.dump`));
  }
  const restoredMigrationCount = await capture('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', stagedDbs.orbe, '-tA', '-c', 'SELECT count(*) FROM public.schema_migrations']));
  const restoredRealm = await capture('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', stagedDbs.keycloak, '-tA', '-c', `SELECT to_regclass('public.realm') IS NOT NULL`]));
  if (!/^\d+$/.test(restoredMigrationCount) || Number(restoredMigrationCount) < 15 || restoredRealm !== 't') throw new Error('Temporary database restore failed its schema checks; original databases were not replaced.');

  // Prepare document storage before replacing the databases. S3 sync is additive
  // (never --delete); local storage is staged for an atomic directory swap.
  let stageStorage;
  let storagePath;
  if (manifest.storageDriver === 's3') {
    if (!env.ORBE_S3_BUCKET) throw new Error('ORBE_S3_BUCKET is required to restore S3 documents.');
    await assertCommandAvailable('aws');
    stageStorage = resolve(temp, 'storage-restore');
    await mkdir(stageStorage, { recursive: true });
    await run('tar', ['-xzf', resolve(temp, 'storage.tar.gz'), '-C', stageStorage]);
    await run('aws', ['s3', 'sync', stageStorage, `s3://${env.ORBE_S3_BUCKET}`, '--only-show-errors', ...(env.ORBE_S3_ENDPOINT ? ['--endpoint-url', env.ORBE_S3_ENDPOINT] : [])], {
      env: { ...process.env, AWS_ACCESS_KEY_ID: env.ORBE_S3_ACCESS_KEY ?? '', AWS_SECRET_ACCESS_KEY: env.ORBE_S3_SECRET_KEY ?? '', AWS_DEFAULT_REGION: env.ORBE_S3_REGION ?? 'us-east-1' }
    });
  } else {
    storagePath = resolve(ROOT, 'apps/api', env.ORBE_DOCUMENT_STORAGE_PATH || '../../var/documents');
    stageStorage = resolve(temp, 'storage-restored');
    await mkdir(stageStorage, { recursive: true, mode: 0o700 });
    await run('tar', ['-xzf', resolve(temp, 'storage.tar.gz'), '-C', stageStorage]);
  }

  console.warn('[ORBE restore] Stopping API/workers is required before database promotion. Existing databases will be preserved under timestamped names.');
  try {
    for (const db of ['orbe', 'keycloak']) {
      const exists = await capture('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', `SELECT 1 FROM pg_database WHERE datname='${db}'`]));
      if (exists === '1') {
        await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${db}' AND pid<>pg_backend_pid()`]));
        await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `ALTER DATABASE ${db} RENAME TO ${previousDbs[db]}`]));
        renamedOld.push(db);
      }
      await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `ALTER DATABASE ${stagedDbs[db]} RENAME TO ${db}`]));
      promotedNew.push(db);
    }
  } catch (swapError) {
    await rollbackDatabaseSwap({ promotedNew, renamedOld, stagedDbs, previousDbs, composeArgs, run });
    throw swapError;
  }

  if (manifest.storageDriver !== 's3') {
    previousStoragePath = `${storagePath}.pre-restore-${Date.now()}`;
    storagePathForRollback = storagePath;
    await mkdir(dirname(storagePath), { recursive: true });
    try { await rename(storagePath, previousStoragePath); storageSwapped = true; } catch (error) { if (error?.code !== 'ENOENT') throw error; previousStoragePath = undefined; }
    await rename(stageStorage, storagePath);
    storageSwapped = true;
  }

  const migrationCount = restoredMigrationCount;
  console.log(`[ORBE restore] Restore completed. Applied migrations in restored database: ${migrationCount}.`);
  if (previousStoragePath) console.log(`[ORBE restore] Previous local documents preserved at: ${previousStoragePath}`);
  console.log('[ORBE restore] Restart API and workers only after reviewing logs and checking Keycloak/API readiness.');
} catch (error) {
  if (promotedNew?.length) {
    await rollbackDatabaseSwap({ promotedNew, renamedOld, stagedDbs, previousDbs, composeArgs, run });
  }
  if (storageSwapped && previousStoragePath && storagePathForRollback) {
    try {
      const env = await loadRootEnv();
      await rm(storagePathForRollback, { recursive: true, force: true });
      await rename(previousStoragePath, storagePathForRollback);
      console.error('[ORBE restore] Local document storage was rolled back after a failure.');
    } catch (rollbackError) {
      console.error(`[ORBE restore] STORAGE ROLLBACK FAILED: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
    }
  }
  console.error(`[ORBE restore] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (temp) await rm(temp, { recursive: true, force: true });
}
