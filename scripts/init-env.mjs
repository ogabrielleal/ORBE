import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const envPath = resolve(root, '.env');
const examplePath = resolve(root, '.env.example');
const webEnvPath = resolve(root, 'apps/web/.env.local');

function syncWebEnv() {
  const envText = readFileSync(envPath, 'utf8');
  const values = Object.fromEntries(envText.split(/\r?\n/).map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((match) => [match[1], match[2].replace(/^\"|\"$/g, '')]));
  const webKeys = ['NEXT_PUBLIC_API_URL', 'NEXT_PUBLIC_KEYCLOAK_URL', 'NEXT_PUBLIC_KEYCLOAK_REALM', 'NEXT_PUBLIC_KEYCLOAK_CLIENT_ID'];
  writeFileSync(webEnvPath, webKeys.map((key) => `${key}=${values[key] ?? ''}`).join('\n') + '\n', { mode: 0o600 });
}

if (existsSync(envPath)) {
  let existing = readFileSync(envPath, 'utf8');
  if (!/^ORBE_CONTEXT_HMAC_SECRET=[0-9a-f]{64}$/im.test(existing)) {
    existing = `${existing.trimEnd()}\nORBE_CONTEXT_HMAC_SECRET=${randomBytes(32).toString('hex')}\n`;
    writeFileSync(envPath, existing, { mode: 0o600 });
    chmodSync(envPath, 0o600);
    console.log('Added a new ORBE_CONTEXT_HMAC_SECRET to the existing .env file.');
  }
  if (!/^ORBE_DEV_REVIEWER_PASSWORD=.+$/m.test(existing)) {
    existing = existing.trimEnd() + '\nORBE_DEV_REVIEWER_PASSWORD=' + randomBytes(24).toString('base64url') + '\n';
  }
  const backupKeyLine = existing.match(/^ORBE_BACKUP_ENCRYPTION_KEY=(.*)$/im);
  if (!backupKeyLine || !backupKeyLine[1].trim() || backupKeyLine[1].trim() === '__BACKUP_ENCRYPTION_KEY__') {
    const generatedBackupKey = randomBytes(32).toString('base64');
    existing = backupKeyLine
      ? existing.replace(/^ORBE_BACKUP_ENCRYPTION_KEY=.*$/im, `ORBE_BACKUP_ENCRYPTION_KEY=${generatedBackupKey}`)
      : `${existing.trimEnd()}\nORBE_BACKUP_ENCRYPTION_KEY=${generatedBackupKey}\n`;
    console.log('Added a separate ORBE_BACKUP_ENCRYPTION_KEY to the existing .env file.');
  }
  const billingKeyLine = existing.match(/^ORBE_BILLING_ENCRYPTION_KEY=(.*)$/im);
  if (!billingKeyLine || !billingKeyLine[1].trim() || billingKeyLine[1].trim() === '__BILLING_ENCRYPTION_KEY__') {
    const generatedBillingKey = randomBytes(32).toString('base64');
    existing = billingKeyLine
      ? existing.replace(/^ORBE_BILLING_ENCRYPTION_KEY=.*$/im, `ORBE_BILLING_ENCRYPTION_KEY=${generatedBillingKey}`)
      : `${existing.trimEnd()}\nORBE_BILLING_ENCRYPTION_KEY=${generatedBillingKey}\n`;
    console.log('Added a separate ORBE_BILLING_ENCRYPTION_KEY to the existing .env file.');
  }
  // Add newly introduced non-secret defaults without overwriting the operator's values.
  const known = new Set(existing.split(/\r?\n/).map((line) => line.match(/^([A-Z0-9_]+)=/)?.[1]).filter(Boolean));
  const defaults = readFileSync(examplePath, 'utf8').split(/\r?\n/).filter((line) => /^[A-Z0-9_]+=/.test(line));
  const additions = defaults.filter((line) => {
    const key = line.slice(0, line.indexOf('='));
    return !known.has(key) && !line.includes('__');
  });
  if (additions.length) {
    existing = `${existing.trimEnd()}\n${additions.join('\n')}\n`;
    console.log(`Added ${additions.length} new default setting(s) to the existing .env file.`);
  }
  writeFileSync(envPath, existing, { mode: 0o600 });
  chmodSync(envPath, 0o600);
  syncWebEnv();
  console.log('.env was preserved; apps/web/.env.local was synchronized.');
  process.exit(0);
}

const secrets = {
  '__POSTGRES_PASSWORD__': randomBytes(32).toString('hex'),
  '__APP_PASSWORD__': randomBytes(32).toString('hex'),
  '__CONTEXT_HMAC_SECRET__': randomBytes(32).toString('hex'),
  '__KEYCLOAK_DB_PASSWORD__': randomBytes(32).toString('hex'),
  '__KC_ADMIN_PASSWORD__': randomBytes(32).toString('hex'),
  '__DEV_REVIEWER_PASSWORD__': randomBytes(24).toString('base64url'),
  '__DEV_USER_PASSWORD__': randomBytes(24).toString('base64url'),
  '__PII_ENCRYPTION_KEY__': randomBytes(32).toString('base64'),
  '__BILLING_ENCRYPTION_KEY__': randomBytes(32).toString('base64'),
  '__BACKUP_ENCRYPTION_KEY__': randomBytes(32).toString('base64'),
  '__S3_SECRET_KEY__': randomBytes(32).toString('hex')
};

let content = readFileSync(examplePath, 'utf8');
for (const [placeholder, secret] of Object.entries(secrets)) {
  content = content.replaceAll(placeholder, secret);
}
writeFileSync(envPath, content, { mode: 0o600 });
syncWebEnv();

console.log('Created .env with locally generated secrets. Keep this file private.');
console.log('Local Keycloak admin: admin / value of KC_BOOTSTRAP_ADMIN_PASSWORD in .env');
console.log('Local demo user: gabriel@orbe.local');
console.log('Local demo password is stored in ORBE_DEV_USER_PASSWORD in .env.');
