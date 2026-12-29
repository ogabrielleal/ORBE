// Tests never read the developer's .env. These values are fake and point nowhere.
Object.assign(process.env, {
  NODE_ENV: 'test',
  ORBE_ENV_FILE: new URL('./no-env-file', import.meta.url).pathname,
  DATABASE_URL: 'postgresql://localhost:1/orbe_test',
  ORBE_CONTEXT_HMAC_SECRET: '0'.repeat(64),
  OIDC_ISSUER_URL: 'http://localhost:1/realms/test',
  OIDC_JWKS_URL: 'http://localhost:1/realms/test/certs'
});
