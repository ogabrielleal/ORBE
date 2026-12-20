import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { encryptBackupFile, parseBackupKey, sha256File } from './lib/backup-crypto.mjs';
import { ROOT, assertCommandAvailable, capture, composeArgs, loadRootEnv, recordBackupFailure, recordBackupJob, run } from './lib/backup-runtime.mjs';

const startedAt = new Date().toISOString();
let stage;
let outputPath;
let recorded = false;
let encryptedComplete = false;

async function runToFile(command, args, output) {
  const child = spawn(command, args, { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
  const pump = pipeline(child.stdout, createWriteStream(output, { mode: 0o600 }));
  const exit = new Promise((resolvePromise, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0 ? resolvePromise() : reject(new Error(`${command} ${args.join(' ')} failed (${signal ?? code}).`)));
  });
  await Promise.all([pump, exit]);
}

async function syncS3ToLocal(env, destination) {
  await assertCommandAvailable('aws');
  process.env.AWS_ACCESS_KEY_ID = env.ORBE_S3_ACCESS_KEY ?? '';
  process.env.AWS_SECRET_ACCESS_KEY = env.ORBE_S3_SECRET_KEY ?? '';
  process.env.AWS_DEFAULT_REGION = env.ORBE_S3_REGION ?? 'us-east-1';
  const args = ['s3', 'sync', `s3://${env.ORBE_S3_BUCKET}`, destination, '--only-show-errors'];
  if (env.ORBE_S3_ENDPOINT) args.push('--endpoint-url', env.ORBE_S3_ENDPOINT);
  await run('aws', args);
}

async function applyRetention(directory, retentionDays, currentFile) {
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  for (const name of await readdir(directory)) {
    if (!/^orbe-backup-.*\.tar\.gz\.enc$/.test(name)) continue;
    const path = resolve(directory, name);
    if (path === currentFile) continue;
    const info = await stat(path);
    if (info.mtimeMs < cutoff) await rm(path, { force: true });
  }
}

try {
  const env = await loadRootEnv();
  Object.assign(process.env, env);
  const key = parseBackupKey(env.ORBE_BACKUP_ENCRYPTION_KEY);
  if (env.NODE_ENV === 'production' && env.ORBE_BACKUP_QUIESCE_CONFIRMED !== 'YES') {
    throw new Error('Production backup requires ORBE_BACKUP_QUIESCE_CONFIRMED=YES after API/worker write traffic has been paused.');
  }
  if (!env.POSTGRES_PASSWORD) throw new Error('POSTGRES_PASSWORD is missing from .env.');
  await assertCommandAvailable('docker');
  await assertCommandAvailable('tar');

  const backupDirectory = resolve(ROOT, env.ORBE_BACKUP_DIR || 'backups');
  await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  outputPath = resolve(backupDirectory, `orbe-backup-${stamp}.tar.gz.enc`);
  stage = await mkdtemp(resolve(tmpdir(), 'orbe-backup-'));
  const storageStage = resolve(stage, 'storage');
  await mkdir(storageStage, { recursive: true, mode: 0o700 });

  console.log('[ORBE backup] Exporting PostgreSQL databases...');
  await runToFile('docker', composeArgs(['exec', '-T', 'postgres', 'pg_dump', '-U', 'postgres', '-d', 'orbe', '-Fc']), resolve(stage, 'orbe.dump'));
  await runToFile('docker', composeArgs(['exec', '-T', 'postgres', 'pg_dump', '-U', 'postgres', '-d', 'keycloak', '-Fc']), resolve(stage, 'keycloak.dump'));
  await runToFile('docker', composeArgs(['exec', '-T', 'postgres', 'pg_dumpall', '-U', 'postgres', '--globals-only']), resolve(stage, 'globals.sql'));

  const storageDriver = env.ORBE_DOCUMENT_STORAGE_DRIVER || 'local';
  if (storageDriver === 's3') {
    if (!env.ORBE_S3_BUCKET) throw new Error('ORBE_S3_BUCKET is required for S3 backups.');
    console.log('[ORBE backup] Mirroring S3 object storage...');
    await syncS3ToLocal(env, storageStage);
  } else {
    const storagePath = resolve(ROOT, 'apps/api', env.ORBE_DOCUMENT_STORAGE_PATH || '../../var/documents');
    await mkdir(storagePath, { recursive: true, mode: 0o700 });
    console.log(`[ORBE backup] Archiving local documents from ${storagePath}...`);
    await run('tar', ['-czf', resolve(stage, 'storage.tar.gz'), '-C', storagePath, '.']);
  }
  if (storageDriver === 's3') await run('tar', ['-czf', resolve(stage, 'storage.tar.gz'), '-C', storageStage, '.']);
  await rm(storageStage, { recursive: true, force: true });

  const files = ['orbe.dump', 'keycloak.dump', 'globals.sql', 'storage.tar.gz'];
  const manifest = {
    format: 'orbe-encrypted-bundle-v1',
    createdAt: startedAt,
    applicationVersion: JSON.parse(await readFile(resolve(ROOT, 'package.json'), 'utf8')).version,
    databases: ['orbe', 'keycloak'],
    storageDriver,
    storageBucket: storageDriver === 's3' ? env.ORBE_S3_BUCKET : null,
    encryption: 'AES-256-GCM',
    files: {}
  };
  for (const file of files) manifest.files[file] = { sha256: await sha256File(resolve(stage, file)), bytes: (await stat(resolve(stage, file))).size };
  await writeFile(resolve(stage, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });

  const archivePath = resolve(stage, 'bundle.tar.gz');
  await run('tar', ['-czf', archivePath, '-C', stage, ...files, 'manifest.json']);
  console.log('[ORBE backup] Encrypting backup bundle...');
  await encryptBackupFile(archivePath, outputPath, key);
  encryptedComplete = true;
  const checksum = await sha256File(outputPath);
  const bytesWritten = (await stat(outputPath)).size;

  console.log('[ORBE backup] Running deep restore verification in temporary databases...');
  await run(process.execPath, ['scripts/backup-verify.mjs', outputPath, '--deep']);
  if (env.ORBE_BACKUP_REMOTE_S3_BUCKET) {
    await assertCommandAvailable('aws');
    process.env.AWS_ACCESS_KEY_ID = env.ORBE_S3_ACCESS_KEY ?? '';
    process.env.AWS_SECRET_ACCESS_KEY = env.ORBE_S3_SECRET_KEY ?? '';
    process.env.AWS_DEFAULT_REGION = env.ORBE_S3_REGION ?? 'us-east-1';
    const remoteKey = `${(env.ORBE_BACKUP_REMOTE_S3_PREFIX || 'orbe/backups').replace(/^\/+|\/+$/g, '')}/${basename(outputPath)}`;
    const args = ['s3', 'cp', outputPath, `s3://${env.ORBE_BACKUP_REMOTE_S3_BUCKET}/${remoteKey}`, '--only-show-errors', '--sse', 'AES256'];
    if (env.ORBE_S3_ENDPOINT) args.push('--endpoint-url', env.ORBE_S3_ENDPOINT);
    await run('aws', args);
    const remoteBytes = await capture('aws', ['s3api', 'head-object', '--bucket', env.ORBE_BACKUP_REMOTE_S3_BUCKET, '--key', remoteKey, '--query', 'ContentLength', '--output', 'text', ...(env.ORBE_S3_ENDPOINT ? ['--endpoint-url', env.ORBE_S3_ENDPOINT] : [])]);
    if (Number(remoteBytes) !== bytesWritten) throw new Error('Offsite backup copy size verification failed.');
    manifest.remoteCopy = `s3://${env.ORBE_BACKUP_REMOTE_S3_BUCKET}/${remoteKey}`;
  }
  await recordBackupJob(env, { startedAt, status: 'verified', bytesWritten, checksum, storageReference: outputPath, manifest });
  recorded = true;
  await applyRetention(backupDirectory, Number(env.ORBE_BACKUP_RETENTION_DAYS || 30), outputPath);
  console.log(`[ORBE backup] Verified encrypted backup created: ${outputPath}`);
  console.log(`[ORBE backup] SHA-256: ${checksum}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[ORBE backup] FAILED: ${message}`);
  if (!encryptedComplete && outputPath) await rm(outputPath, { force: true });
  if (!recorded) await recordBackupFailure({ startedAt, error: message });
  process.exitCode = 1;
} finally {
  if (stage) await rm(stage, { recursive: true, force: true });
}
