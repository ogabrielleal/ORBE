import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const compose = ['compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml', 'exec', '-T', 'postgres'];
function psql(args, capture = false) {
  const result = spawnSync('docker', [...compose, 'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1', ...args], {
    cwd: root, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit'
  });
  if (result.status !== 0) throw new Error(result.stderr || `psql exited with status ${result.status}`);
  return result.stdout?.trim() ?? '';
}
psql(['-c', `CREATE TABLE IF NOT EXISTS public.schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`]);
const files = readdirSync(resolve(root, 'database/migrations')).filter(x => /^\d+_[a-z0-9_-]+\.sql$/i.test(x)).sort();
for (const file of files) {
  const version = file.replace(/\.sql$/i, '');
  const applied = psql(['-tA', '-c', `SELECT 1 FROM public.schema_migrations WHERE version = '${version}'`], true);
  if (applied === '1') { console.log(`Migration ${version} already applied.`); continue; }
  if (version === '001_foundation') {
    const baseline = psql(['-tA', '-c', `SELECT CASE WHEN to_regclass('core.tenants') IS NOT NULL AND to_regclass('core.users') IS NOT NULL AND to_regclass('core.tenant_memberships') IS NOT NULL AND to_regclass('core.module_records') IS NOT NULL AND to_regclass('core.roles') IS NOT NULL AND to_regclass('core.permissions') IS NOT NULL THEN '1' ELSE '0' END`], true);
    if (baseline === '1') {
      console.log('Detected pre-existing ORBE foundation schema; recording migration 001 baseline without reapplying.');
      psql(['-c', `INSERT INTO public.schema_migrations(version) VALUES ('${version}') ON CONFLICT DO NOTHING`]);
      continue;
    }
  }
  console.log(`Applying migration ${version} atomically...`);
  let migrationSql = readFileSync(resolve(root, 'database/migrations', file), 'utf8');
  // Keep psql meta-commands (notably \getenv and :'variables') executable.
  // Sending a full script with -c bypasses psql's script parser, so feed it via stdin.
  migrationSql = migrationSql
    .replace(/^\s*BEGIN;\s*$/gim, '')
    .replace(/^\s*COMMIT;\s*$/gim, '');
  const atomicSql = `BEGIN;\n${migrationSql}\nRESET ROLE;\nINSERT INTO public.schema_migrations(version) VALUES ('${version}');\nCOMMIT;\n`;
  const result = spawnSync('docker', [...compose, 'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1', '-f', '-'], {
    cwd: root, encoding: 'utf8', input: atomicSql, stdio: ['pipe', 'inherit', 'inherit']
  });
  if (result.status !== 0) throw new Error(`Migration ${version} failed with status ${result.status}.`);
  console.log(`Migration ${version} applied and recorded atomically.`);
}
