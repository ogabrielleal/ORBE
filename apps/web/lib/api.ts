import { startRequest, takeTimes } from './web-times.ts';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

type RequestOptions = { tenantId?: string; method?: string; body?: unknown; idempotencyKey?: string };

async function request(path: string, token: string, options: RequestOptions, binary = false, signal?: AbortSignal) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: binary ? '*/*' : 'application/json'
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.tenantId) headers['X-Tenant-Id'] = options.tenantId;
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  const finish = startRequest();
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store',
    signal
  }).finally(() => finish());
  const entries = takeTimes();
  // A lost measurement never affects the user.
  if (entries.length) void fetch(API_URL + '/monitoring/web', {method: 'POST', body: JSON.stringify({entries}),
    headers: {Authorization: headers.Authorization!, 'Content-Type': 'application/json'}}).catch(() => undefined);

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string | string[] } | null;
    const message = Array.isArray(payload?.message) ? payload.message.join(', ') : payload?.message;
    throw new Error(message ?? `Falha ao acessar a API (HTTP ${response.status}).`);
  }
  return response;
}

/** Page without sign-in: nothing of the session goes along. */
export async function publicRequest<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(API_URL + path, {method: 'POST', headers: {'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'});
  const payload = await response.json().catch(() => null) as T & {message?: string | string[]} | null;
  if (!response.ok) throw new Error([payload?.message ?? 'Não foi possível concluir. Tente de novo.'].flat().join(', '));
  return payload as T;
}

export async function documentBlob(id: string, token: string, tenantId: string, signal?: AbortSignal) {
  if (!tenantId || !id || !token) throw new Error('Selecione o escritório e o documento.');
  const path = `/tenants/current/documents/${encodeURIComponent(id)}/download`;
  return (await request(path, token, {tenantId}, true, signal)).blob();
}

export async function apiRequest<T>(path: string, token: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(path, token, options);
  // Nest sends an empty body for a null result, e.g. no active subscription.
  const content = await response.text();
  return (content === '' ? null : JSON.parse(content)) as T;
}
