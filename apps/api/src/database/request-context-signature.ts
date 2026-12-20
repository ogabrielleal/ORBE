import { createHmac } from 'node:crypto';

export interface SignedRequestContext {
  userId: string;
  tenantId: string;
  issuedAt: string;
  signature: string;
}

/**
 * Sign the exact canonical payload validated by core.request_context_is_valid().
 * The HMAC secret must never be exposed to request payloads, logs, or browser code.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function signRequestContext(
  userId: string,
  tenantId: string | undefined,
  issuedAt: string,
  secret: string
): SignedRequestContext {
  const canonicalUserId = userId.toLowerCase();
  const canonicalTenantId = tenantId?.toLowerCase() ?? '';
  if (!UUID_PATTERN.test(canonicalUserId)) throw new Error('Invalid request-context user UUID.');
  if (canonicalTenantId && !UUID_PATTERN.test(canonicalTenantId)) throw new Error('Invalid request-context tenant UUID.');
  if (!/^\d{10}$/.test(issuedAt)) throw new Error('Invalid request-context timestamp.');
  if (!/^[0-9a-f]{64}$/i.test(secret)) throw new Error('Invalid request-context HMAC secret.');

  const payload = `${canonicalUserId}|${canonicalTenantId}|${issuedAt}`;
  const signature = createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  return { userId: canonicalUserId, tenantId: canonicalTenantId, issuedAt, signature };
}
