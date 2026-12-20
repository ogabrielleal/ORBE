import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const api = resolve(root, 'apps/api');
const dev = process.argv.includes('--dev');
const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const args = dev ? ['exec', 'nest', 'start', '--watch', '--entryFile', 'worker'] : ['exec', 'node', 'dist/worker.js'];
const child = spawn(command, args, { cwd: api, env: { ...process.env, ORBE_PROCESS_ROLE: 'worker' }, stdio: 'inherit', shell: process.platform === 'win32' });
child.on('error', (error) => { console.error(`[ORBE worker] ${error.message}`); process.exitCode = 1; });
child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
