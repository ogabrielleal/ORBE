import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '..');
const fail = (message) => { throw new Error(`[ORBE homologation] ${message}`); };
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', env: process.env,
    shell: command === 'pnpm' && process.platform === 'win32', ...options });
  if (result.error) fail(`${command} could not start: ${result.error.message}`);
  if (result.status !== 0) fail(`${command} ${args.join(' ')} failed with status ${result.status}.`);
};

const major = Number(process.versions.node.split('.')[0]);
if (major < 26) fail(`Node.js 26+ is required; found ${process.version}.`);
if (!existsSync(resolve(root, 'pnpm-lock.yaml'))) fail('pnpm-lock.yaml is missing. Run corepack prepare pnpm@12.26.0 --activate, then pnpm install --lockfile-only and commit the generated lockfile.');
run(process.execPath, ['scripts/init-env.mjs']);
run('pnpm', ['install', '--frozen-lockfile']);
run('pnpm', ['typecheck']);
run('pnpm', ['build']);
run('pnpm', ['test']);
run('docker', ['compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml', 'config', '--quiet']);
run('docker', ['compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml', 'up', '-d', '--wait', '--wait-timeout', '600']);

async function waitFor(url, label, timeoutMs = 180_000) {
  const until = Date.now() + timeoutMs;
  let last = 'not reachable';
  while (Date.now() < until) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) return;
      last = `HTTP ${response.status}`;
    } catch (error) { last = error instanceof Error ? error.message : String(error); }
    await delay(2000);
  }
  fail(`${label} did not become ready: ${last}`);
}

await waitFor('http://localhost:8080/realms/orbe/.well-known/openid-configuration', 'Keycloak');
run('pnpm', ['db:migrate']);
run('pnpm', ['bootstrap:dev']);
run('pnpm', ['storage:init']);
run('pnpm', ['test:sql']);
run('pnpm', ['test:departments']);

const apiDir = resolve(root, 'apps/api');
const apiProcess = spawn(process.execPath, ['dist/main.js'], { cwd: apiDir, env: process.env, stdio: 'inherit' });
const workerProcess = spawn(process.execPath, ['dist/worker.js'], { cwd: apiDir, env: { ...process.env, ORBE_PROCESS_ROLE: 'worker' }, stdio: 'inherit' });
const stopProcesses = () => { if (apiProcess.exitCode === null) apiProcess.kill('SIGTERM'); if (workerProcess.exitCode === null) workerProcess.kill('SIGTERM'); };
try {
  await waitFor('http://localhost:3001/api/v1/health/ready', 'ORBE API readiness');
  if (apiProcess.exitCode !== null) fail(`ORBE API exited early with status ${apiProcess.exitCode}.`);
  if (workerProcess.exitCode !== null) fail(`ORBE worker exited early with status ${workerProcess.exitCode}.`);

const smokeFiles = [
  'foundation-admin-smoke.sql',
  'portal-production-smoke.sql',
  '004_department_engines_smoke.sql',
  '006_technology_smoke.sql',
  'management-smoke.sql',
  'security-p1-smoke.sql',
  'rls-smoke.sql',
  '010_production_operations_smoke.sql',
  '013_collective_agreements_smoke.sql',
  '014_bi_report_worker_smoke.sql',
  '015_integration_outbox_backup_smoke.sql',
  '016_official_integrations_smoke.sql',
  '017_official_connectors_smoke.sql',
  'saas-h-smoke.sql'
];
for (const file of smokeFiles) {
  console.log(`[ORBE homologation] Running SQL smoke: ${file}`);
  run('docker', ['compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1', '-f', `/database/tests/${file}`]);
}
run('pnpm', ['test:p0p3']);
run('pnpm', ['test:backup-crypto']);
run('pnpm', ['test:integration-worker-rules']);
run('pnpm', ['test:official']);
console.log('[ORBE homologation] P0-P3 checks completed. Review the smoke-test output and professional/legal acceptance records before production release.');
} finally {
  stopProcesses();
}
