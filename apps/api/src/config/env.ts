import { savedEnvironment } from './integration-settings.js';
import dotenv from 'dotenv';
import { Buffer } from 'node:buffer';
import { resolve } from 'node:path';
import { z } from 'zod';

// In local development the root .env is shared by the API and infrastructure.
dotenv.config({ path: process.env.ORBE_ENV_FILE ?? resolve(process.cwd(), '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  ORBE_PROCESS_ROLE: z.enum(['api','worker','all']).default('api'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1),
  ORBE_CONTEXT_HMAC_SECRET: z.string().regex(/^[a-f0-9]{64}$/i, 'ORBE_CONTEXT_HMAC_SECRET must be 32 random bytes encoded as 64 hexadecimal characters.'),
  OIDC_ISSUER_URL: z.string().url(),
  OIDC_JWKS_URL: z.string().url(),
  OIDC_AUDIENCE: z.string().min(1).default('orbe-api'),
  OIDC_ALLOWED_CLIENT_IDS: z.string().default('orbe-web'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  ORBE_DEPLOYMENT_MODE: z.enum(['shared', 'dedicated']).default('shared'),
  ORBE_ALLOWED_TENANT_ID: z.union([z.string().uuid(), z.literal('')]).default(''),
  ORBE_PII_ENCRYPTION_KEY: z.string().optional(),
  ORBE_BILLING_ENCRYPTION_KEY: z.string().optional(),
  ORBE_INTER_MODE: z.enum(['off','sandbox','production']).default('off'),
  ORBE_INTER_CLIENT_ID: z.string().optional(),
  ORBE_INTER_CLIENT_SECRET: z.string().optional(),
  ORBE_INTER_CERT_FILE: z.string().optional(),
  ORBE_INTER_KEY_FILE: z.string().optional(),
  ORBE_INTER_MERCHANT_NAME: z.string().optional(),
  ORBE_INTER_MERCHANT_CITY: z.string().optional(),
  ORBE_INTER_AUTOMATIC: z.enum(['true','false']).default('false'),
  ORBE_INTER_AUTO_BRANCH: z.string().optional(),
  ORBE_INTER_AUTO_CNPJ: z.string().optional(),
  ORBE_INTER_ACCOUNT: z.string().optional(),
  ORBE_INTER_SANDBOX_KEY: z.string().optional(),
  ORBE_INTER_PIX_KEY: z.string().optional(),
  ORBE_BILLING_PROVIDER: z.enum(['manual','mercado_pago']).default('manual'),
  ORBE_BILLING_RETURN_URL: z.string().url().default('http://localhost:3000/billing'),
  ORBE_BILLING_WEBHOOK_URL: z.union([z.string().url(), z.literal('')]).default(''),
  ORBE_MERCADO_PAGO_ACCESS_TOKEN: z.string().optional(),
  ORBE_MERCADO_PAGO_WEBHOOK_SECRET: z.string().optional(),
  ORBE_AUTOMATION_USER_ID: z.union([z.string().uuid(), z.literal('')]).default(''),
  ORBE_KEYCLOAK_ADMIN_URL: z.string().url().optional(),
  ORBE_KEYCLOAK_ADMIN_REALM: z.string().default('master'),
  ORBE_KEYCLOAK_ADMIN_CLIENT_ID: z.string().optional(),
  ORBE_KEYCLOAK_ADMIN_CLIENT_SECRET: z.string().optional(),
  ORBE_KEYCLOAK_TARGET_REALM: z.string().default('orbe'),
  ORBE_OUTBOUND_ALLOWED_HOSTS: z.string().default(''),
  ORBE_DOCUMENT_STORAGE_PATH: z.string().default('../../var/documents'),
  // Consulta de CNPJ em serviço de terceiros. Ative só após validação de Segurança e Compliance.
  ORBE_CNPJ_LOOKUP: z.enum(['off','brasilapi']).default('off'),
  // IA desligada por padrão. Só liga com a referência da aprovação de Segurança, Jurídico e Compliance.
  ORBE_AI_MODE: z.enum(['off','on']).default('off'),
  ORBE_AI_APPROVAL: z.string().default(''),
  ORBE_AI_BASE_URL: z.union([z.string().url(), z.literal('')]).default(''),
  ORBE_AI_API_KEY: z.string().optional(),
  ORBE_AI_MODEL: z.string().default(''),
  ORBE_AI_FALLBACK_MODEL: z.string().default(''),
  // Preço em dólares por milhão de tokens e teto mensal por escritório.
  ORBE_AI_PRICE_INPUT: z.coerce.number().min(0).max(1000).default(0),
  ORBE_AI_PRICE_OUTPUT: z.coerce.number().min(0).max(1000).default(0),
  ORBE_AI_MONTHLY_USD: z.coerce.number().min(0).max(100000).default(10),
  // Destino opcional do rastreio (OTLP/HTTP), como o Langfuse. Recebe tempos, tokens e custo, nunca o conteúdo.
  ORBE_OTEL_ENDPOINT: z.union([z.string().url(), z.literal('')]).default(''),
  ORBE_OTEL_AUTHORIZATION: z.string().optional(),
  ORBE_BACKUP_DIR: z.string().default('../../backups'),
  ORBE_BACKUP_ENCRYPTION_KEY: z.string().optional(),
  ORBE_BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  ORBE_BACKUP_REMOTE_S3_BUCKET: z.string().optional(),
  ORBE_BACKUP_REMOTE_S3_PREFIX: z.string().default('orbe/backups'),
  ORBE_DOCUMENT_STORAGE_DRIVER: z.enum(['local','s3']).default('local'),
  ORBE_S3_BUCKET: z.string().optional(),
  ORBE_S3_REGION: z.string().optional(),
  ORBE_S3_ENDPOINT: z.string().url().optional(),
  ORBE_S3_FORCE_PATH_STYLE: z.string().default('false'),
  ORBE_S3_ACCESS_KEY: z.string().optional(),
  ORBE_S3_SECRET_KEY: z.string().optional(),
  ORBE_ANTIVIRUS_MODE: z.enum(['disabled','clamav']).default('disabled'),
  ORBE_CLAMAV_HOST: z.string().default('clamav'),
  ORBE_CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  ORBE_CLAMAV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  ORBE_CLAMAV_MAX_BYTES: z.coerce.number().int().min(1024).max(104857600).default(10485760),
  ORBE_SMTP_HOST: z.string().optional(),
  ORBE_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  ORBE_SMTP_SECURE: z.enum(['true','false']).default('false'),
  ORBE_SMTP_USER: z.string().optional(),
  ORBE_SMTP_PASSWORD: z.string().optional(),
  ORBE_SMTP_FROM: z.string().optional(),
  ORBE_OFFICIAL_SCHEMAS_DIR: z.string().default('../../var/official-schemas'),
  ORBE_XMLSTARLET_BIN: z.string().default('xmlstarlet'),
  ORBE_XMLSEC1_BIN: z.string().default('xmlsec1'),
  ORBE_OPENSSL_BIN: z.string().default('openssl'),
  ORBE_ICP_BRASIL_CA_BUNDLE: z.string().optional(),
  ORBE_ICP_BRASIL_CRL_FILE: z.string().optional(),
  ORBE_REQUIRE_CERT_REVOCATION_CHECK: z.string().default('true'),
  ORBE_GOVERNMENT_ALLOWED_HOSTS: z.string().default('')
});

const mode = process.env.ORBE_INTER_MODE;
const snapshot = process.env.ORBE_INTER_SETTINGS_FILE;
const selected = snapshot && (mode==='sandbox'||mode==='production')
  ? savedEnvironment(mode, snapshot) : {};
export const env = envSchema.parse({...process.env,...selected});

function secureAddress(value: string) {
  const { protocol, hostname } = new URL(value);
  return protocol === 'https:' || (env.NODE_ENV !== 'production' && protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname));
}
if (env.ORBE_AI_MODE === 'on') {
  if (env.ORBE_AI_APPROVAL.trim().length < 5) throw new Error('ORBE_AI_APPROVAL must reference the Security, Legal and Compliance approval before AI is enabled.');
  if (!env.ORBE_AI_BASE_URL || !env.ORBE_AI_API_KEY || !env.ORBE_AI_MODEL) throw new Error('AI requires ORBE_AI_BASE_URL, ORBE_AI_API_KEY and ORBE_AI_MODEL.');
  if (!env.ORBE_AI_PRICE_INPUT || !env.ORBE_AI_PRICE_OUTPUT) throw new Error('AI requires ORBE_AI_PRICE_INPUT and ORBE_AI_PRICE_OUTPUT to control cost.');
  if (!secureAddress(env.ORBE_AI_BASE_URL)) throw new Error('ORBE_AI_BASE_URL must use HTTPS.');
}
if (env.ORBE_OTEL_ENDPOINT && !secureAddress(env.ORBE_OTEL_ENDPOINT)) throw new Error('ORBE_OTEL_ENDPOINT must use HTTPS.');

if (env.NODE_ENV === 'production' && env.ORBE_ANTIVIRUS_MODE !== 'clamav') {
  throw new Error('ORBE_ANTIVIRUS_MODE=clamav is required in production; document uploads must be scanned.');
}
if (env.NODE_ENV === 'production' && env.ORBE_DOCUMENT_STORAGE_DRIVER !== 's3') {
  throw new Error('S3-compatible document storage is required in production.');
}
if (env.ORBE_ANTIVIRUS_MODE === 'clamav' && (!env.ORBE_CLAMAV_HOST || !env.ORBE_CLAMAV_PORT)) {
  throw new Error('ClamAV host and port are required when antivirus mode is clamav.');
}
if (env.ORBE_DOCUMENT_STORAGE_DRIVER === 's3' && !env.ORBE_S3_BUCKET) {
  throw new Error('ORBE_S3_BUCKET is required when S3 storage is enabled.');
}

if (env.NODE_ENV === 'production' && !env.ORBE_GOVERNMENT_ALLOWED_HOSTS.trim()) {
  throw new Error('ORBE_GOVERNMENT_ALLOWED_HOSTS is required in production for government connectors.');
}
if (env.NODE_ENV === 'production' && !env.ORBE_ICP_BRASIL_CA_BUNDLE) {
  throw new Error('ORBE_ICP_BRASIL_CA_BUNDLE is required in production to verify XMLDSig certificate chains.');
}
if (env.NODE_ENV === 'production' && env.ORBE_REQUIRE_CERT_REVOCATION_CHECK !== 'false' && !env.ORBE_ICP_BRASIL_CRL_FILE) {
  throw new Error('ORBE_ICP_BRASIL_CRL_FILE is required in production when certificate revocation checks are enabled.');
}
if (env.NODE_ENV === 'production' && !env.ORBE_PII_ENCRYPTION_KEY) {
  throw new Error('ORBE_PII_ENCRYPTION_KEY is required in production.');
}
if (env.NODE_ENV === 'production' && !env.ORBE_AUTOMATION_USER_ID) {
  throw new Error('ORBE_AUTOMATION_USER_ID must identify an active platform-admin service account in production.');
}
if (env.NODE_ENV === 'production' && (!env.ORBE_KEYCLOAK_ADMIN_URL || !env.ORBE_KEYCLOAK_ADMIN_CLIENT_ID || !env.ORBE_KEYCLOAK_ADMIN_CLIENT_SECRET)) {
  throw new Error('Keycloak Admin API client credentials are required in production for offboarding session revocation.');
}
if (env.ORBE_KEYCLOAK_ADMIN_URL && env.NODE_ENV === 'production' && new URL(env.ORBE_KEYCLOAK_ADMIN_URL).protocol !== 'https:') {
  throw new Error('ORBE_KEYCLOAK_ADMIN_URL must use HTTPS in production.');
}
if (env.NODE_ENV === 'production' && !env.ORBE_BACKUP_ENCRYPTION_KEY) {
  throw new Error('ORBE_BACKUP_ENCRYPTION_KEY is required in production.');
}
if (env.ORBE_BACKUP_ENCRYPTION_KEY) {
  const backupKey = Buffer.from(env.ORBE_BACKUP_ENCRYPTION_KEY, 'base64');
  if (backupKey.length !== 32 || backupKey.toString('base64') !== env.ORBE_BACKUP_ENCRYPTION_KEY) {
    throw new Error('ORBE_BACKUP_ENCRYPTION_KEY must be exactly 32 bytes encoded as canonical base64.');
  }
}
if (env.NODE_ENV === 'production' && !env.ORBE_BILLING_ENCRYPTION_KEY) {
  throw new Error('ORBE_BILLING_ENCRYPTION_KEY is required in production.');
}
if (env.ORBE_BILLING_ENCRYPTION_KEY) {
  const billingKey = Buffer.from(env.ORBE_BILLING_ENCRYPTION_KEY, 'base64');
  if (billingKey.length !== 32 || billingKey.toString('base64') !== env.ORBE_BILLING_ENCRYPTION_KEY) {
    throw new Error('ORBE_BILLING_ENCRYPTION_KEY must be exactly 32 bytes encoded as canonical base64.');
  }
}
if (env.NODE_ENV === 'production' && new URL(env.ORBE_BILLING_RETURN_URL).protocol !== 'https:') {
  throw new Error('ORBE_BILLING_RETURN_URL must use HTTPS in production.');
}
if (env.ORBE_BILLING_PROVIDER === 'mercado_pago') {
  if (!env.ORBE_MERCADO_PAGO_ACCESS_TOKEN || !env.ORBE_MERCADO_PAGO_WEBHOOK_SECRET || !env.ORBE_BILLING_WEBHOOK_URL) {
    throw new Error('Mercado Pago requires access token, webhook secret and webhook URL.');
  }
  if (env.NODE_ENV === 'production' && new URL(env.ORBE_BILLING_WEBHOOK_URL).protocol !== 'https:') {
    throw new Error('ORBE_BILLING_WEBHOOK_URL must use HTTPS in production.');
  }
}

if (env.NODE_ENV === 'production') {
  const issuer = new URL(env.OIDC_ISSUER_URL);
  const jwks = new URL(env.OIDC_JWKS_URL);
  const database = new URL(env.DATABASE_URL);
  const sslMode = (database.searchParams.get('sslmode') ?? '').toLowerCase();
  if (issuer.protocol !== 'https:' || jwks.protocol !== 'https:') {
    throw new Error('OIDC_ISSUER_URL and OIDC_JWKS_URL must use HTTPS in production.');
  }
  if (!['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('DATABASE_URL must enable PostgreSQL TLS in production (sslmode=require or stronger).');
  }
  if (env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean).some((origin) => new URL(origin).protocol !== 'https:')) {
    throw new Error('Every CORS_ORIGINS entry must use HTTPS in production.');
  }
}

if (env.ORBE_DEPLOYMENT_MODE === 'dedicated' && !env.ORBE_ALLOWED_TENANT_ID) {
  throw new Error('ORBE_ALLOWED_TENANT_ID is required when ORBE_DEPLOYMENT_MODE=dedicated');
}

export const allowedOidcClients = env.OIDC_ALLOWED_CLIENT_IDS.split(',').map((client) => client.trim()).filter(Boolean);

export const corsOrigins = env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean);
