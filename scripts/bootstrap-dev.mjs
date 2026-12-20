import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

function loadRootEnv() {
  const envText = readFileSync(resolve(root, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && process.env[match[1]] === undefined) {
      const raw = match[2];
      process.env[match[1]] = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
    }
  }
}

loadRootEnv();

const keycloakUrl = 'http://localhost:8080';
const realm = 'orbe';
const adminUsername = process.env.KC_BOOTSTRAP_ADMIN_USERNAME ?? 'admin';
const adminPassword = process.env.KC_BOOTSTRAP_ADMIN_PASSWORD;
const username = process.env.ORBE_DEV_USER_USERNAME ?? 'gabriel';
const email = process.env.ORBE_DEV_USER_EMAIL ?? 'gabriel@orbe.local';
const fullName = process.env.ORBE_DEV_USER_FULL_NAME ?? 'Gabriel Leal';
const password = process.env.ORBE_DEV_USER_PASSWORD;

if (!adminPassword || !password) throw new Error('Missing Keycloak bootstrap credentials in .env.');

async function request(path, options = {}, token) {
  const headers = { ...(options.headers ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  return fetch(`${keycloakUrl}${path}`, { ...options, headers });
}

const tokenResponse = await request('/realms/master/protocol/openid-connect/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'password',
    client_id: 'admin-cli',
    username: adminUsername,
    password: adminPassword
  })
});
if (!tokenResponse.ok) throw new Error(`Could not authenticate Keycloak admin: ${tokenResponse.status}`);
const tokenPayload = await tokenResponse.json();
const adminToken = tokenPayload.access_token;

async function provisionUser(username, email, fullName, password, roleName) {
  if (!password) throw new Error('Run pnpm env:init to generate local credentials.');
  const usersPath = `/admin/realms/${realm}/users?username=${encodeURIComponent(username)}&exact=true`;
  let usersResponse = await request(usersPath, {}, adminToken);
  if (!usersResponse.ok) throw new Error(`Could not search Keycloak users: ${usersResponse.status}`);
  let users = await usersResponse.json();
  let user = users[0];

  if (!user) {
    const createResponse = await request(`/admin/realms/${realm}/users`, {
      method: 'POST',
      body: JSON.stringify({
        username,
        email,
        firstName: fullName.split(' ')[0] ?? 'ORBE',
        lastName: fullName.split(' ').slice(1).join(' ') || 'Admin',
        enabled: true,
        emailVerified: true,
        credentials: [{ type: 'password', value: password, temporary: false }]
      })
    }, adminToken);
    if (!createResponse.ok && createResponse.status !== 409) {
      throw new Error(`Could not create Keycloak demo user: ${createResponse.status} ${await createResponse.text()}`);
    }
    usersResponse = await request(usersPath, {}, adminToken);
    users = await usersResponse.json();
    user = users[0];
  }

  if (!user?.id) throw new Error('Keycloak demo user could not be resolved.');

  const updateUserResponse = await request(`/admin/realms/${realm}/users/${user.id}`, {
    method: 'PUT',
    body: JSON.stringify({ ...user, enabled: true, email, emailVerified: true })
  }, adminToken);
  if (!updateUserResponse.ok) throw new Error(`Could not enable Keycloak demo user: ${updateUserResponse.status}`);

  const resetPasswordResponse = await request(`/admin/realms/${realm}/users/${user.id}/reset-password`, {
    method: 'PUT',
    body: JSON.stringify({ type: 'password', value: password, temporary: false })
  }, adminToken);
  if (!resetPasswordResponse.ok) throw new Error(`Could not set Keycloak demo password: ${resetPasswordResponse.status}`);

  const roleResponse = await request(`/admin/realms/${realm}/roles/${roleName}`, {}, adminToken);
  if (!roleResponse.ok) throw new Error(`Could not load ${roleName} realm role: ${roleResponse.status}`);
  const role = await roleResponse.json();
  const mappingResponse = await request(`/admin/realms/${realm}/users/${user.id}/role-mappings/realm`, {
    method: 'POST',
    body: JSON.stringify([role])
  }, adminToken);
  if (!mappingResponse.ok && mappingResponse.status !== 409) {
    throw new Error(`Could not assign ${roleName} role: ${mappingResponse.status}`);
  }
  return user;
}

const user = await provisionUser(username, email, fullName, password, 'partner-admin');
const reviewer = await provisionUser('revisor', 'revisor@orbe.local', 'Revisor Local',
  process.env.ORBE_DEV_REVIEWER_PASSWORD, 'orbe-manager');

const psql = spawnSync('docker', [
  'compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml', 'exec', '-T', 'postgres',
  'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1',
  '-v', `idp_subject=${user.id}`,
  '-v', `review_subject=${reviewer.id}`,
  '-v', `email=${email}`,
  '-v', `full_name=${fullName}`,
  '-v', `deployment_mode=${process.env.ORBE_DEPLOYMENT_MODE ?? 'shared'}`,
  '-f', '/database/seeds/dev-bootstrap.sql'
], { cwd: root, stdio: 'inherit' });

if (psql.status !== 0) throw new Error('Could not seed the ORBE demo tenant and membership.');
const identity = spawnSync('docker', [
  'compose', '--env-file', '.env', '-f', 'infra/docker/docker-compose.yml', 'exec', '-T', 'postgres',
  'psql', '-U', 'postgres', '-d', 'orbe', '-v', 'ON_ERROR_STOP=1', '-tA',
  '-v', `idp_subject=${user.id}`,
  '-f', '-'
], { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
  input: "SELECT id::text FROM core.users WHERE idp_subject=:'idp_subject' AND status='active';\n" });
if (identity.status !== 0 || !/^[0-9a-f-]{36}$/i.test(identity.stdout.trim())) throw new Error('Could not resolve the active development automation identity.');
const envPath = resolve(root, '.env');
let envText = readFileSync(envPath, 'utf8');
if (/^ORBE_AUTOMATION_USER_ID=.*$/m.test(envText)) envText = envText.replace(/^ORBE_AUTOMATION_USER_ID=.*$/m, `ORBE_AUTOMATION_USER_ID=${identity.stdout.trim()}`);
else envText = `${envText.trimEnd()}\nORBE_AUTOMATION_USER_ID=${identity.stdout.trim()}\n`;
writeFileSync(envPath, envText, { mode: 0o600 });
chmodSync(envPath, 0o600);
console.log(`Demo identity ready: ${email}`);
console.log('Development-only platform automation identity configured in .env. Restart API and worker processes to load it.');
console.log('Demo tenant: orbe-demo');
