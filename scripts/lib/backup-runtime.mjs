import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');
export const COMPOSE = ['compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml'];

export async function loadRootEnv() {
  const file = resolve(ROOT, '.env');
  let source;
  try { source = await readFile(file, 'utf8'); }
  catch { throw new Error('Root .env not found. Run pnpm env:init before backup or restore.'); }
  const parsed = {};
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || match[2].startsWith('#')) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    parsed[match[1]] = value;
  }
  return { ...parsed, ...process.env };
}

export function composeArgs(args) { return [...COMPOSE, ...args]; }

export function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: ROOT, env: process.env, stdio: ['inherit', 'inherit', 'inherit'], ...options });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} ${args.join(' ')} failed (${signal ?? code}).`));
    });
  });
}

export function capture(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(command, args, { cwd: ROOT, env: process.env, stdio: ['inherit', 'pipe', 'pipe'], ...options });
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolvePromise(stdout.trim());
      else reject(new Error(`${command} ${args.join(' ')} failed (${signal ?? code}): ${stderr.slice(-4000)}`));
    });
  });
}

export async function recordBackupJob(env, input) {
  const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const manifest = JSON.stringify(input.manifest ?? {}).replace(/'/g, "''");
  const sql = `INSERT INTO itsm.backup_jobs(system_code,started_at,finished_at,status,bytes_written,checksum,storage_reference,error_summary,verified_at,backup_format,manifest,encrypted,restore_tested_at) VALUES(${q('orbe-full-backup')},${q(input.startedAt)},now(),${q(input.status)},${Number(input.bytesWritten)},${q(input.checksum)},${q(input.storageReference)},NULL,CASE WHEN ${q(input.status)}='verified' THEN now() END,${q('orbe-encrypted-bundle-v1')},'${manifest}'::jsonb,true,CASE WHEN ${q(input.status)}='verified' THEN now() END)`;
  await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1', '-c', sql]));
}

export async function recordBackupFailure(input) {
  const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const sql = `INSERT INTO itsm.backup_jobs(system_code,started_at,finished_at,status,error_summary,encrypted) VALUES(${q('orbe-full-backup')},${q(input.startedAt)},now(),'failed',${q(String(input.error).slice(0,1000))},true)`;
  try { await run('docker', composeArgs(['exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1', '-c', sql])); } catch { /* Preserve the original backup failure. */ }
}

export function assertCommandAvailable(command) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, ['--version'], { cwd: ROOT, stdio: 'ignore' });
    child.once('error', () => reject(new Error(`${command} is required but was not found in PATH.`)));
    child.once('close', (code) => code === 0 ? resolvePromise() : reject(new Error(`${command} is unavailable.`)));
  });
}
