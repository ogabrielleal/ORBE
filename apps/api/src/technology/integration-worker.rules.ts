import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

export const integrationRetryDelaySeconds = (attempt: number): number =>
  Math.min(3600, 15 * (2 ** Math.max(0, Math.min(attempt - 1, 8))));

export function normalizeSecretReference(reference: string): string {
  if (!/^[a-zA-Z0-9_-]{2,100}$/.test(reference)) throw new Error('Invalid secret reference.');
  return reference.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

export function resolveIntegrationSecret(reference: string, prefix: 'ORBE_INTEGRATION_SECRET_' | 'ORBE_WEBHOOK_SECRET_'): string {
  const value = process.env[`${prefix}${normalizeSecretReference(reference)}`];
  if (!value || value.length < 16) throw new Error(`Secret reference ${reference} is not configured or is too short.`);
  return value;
}

export function signWebhookBody(body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split('.').map(Number);
    const [a, b] = octets;
    if (a === undefined || b === undefined) return true;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (family === 6) {
    const value = address.toLowerCase();
    if (value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd') ||
      value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') ||
      value.startsWith('feb') || value.startsWith('ff')) return true;
    const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped?.[1] ? isPrivateAddress(mapped[1]) : false;
  }
  return true;
}

export function validateOutboundUrl(raw: string, allowedHosts: string): URL {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowed = allowedHosts.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443' ||
      isIP(host) !== 0 || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      !allowed.includes(host)) {
    throw new Error('Outbound URL is not HTTPS or its hostname is not explicitly allowlisted.');
  }
  return url;
}

export function buildIntegrationEnvelope(input: {
  runId: string;
  providerCode: string;
  operationCode: string;
  direction: string;
  payload: unknown;
  occurredAt: string;
}) {
  return {
    id: input.runId,
    provider: input.providerCode,
    operation: input.operationCode,
    direction: input.direction,
    occurredAt: input.occurredAt,
    payload: input.payload ?? {}
  };
}
