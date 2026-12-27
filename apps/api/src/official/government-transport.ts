import { Injectable } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import type { RequestOptions } from 'node:https';

export interface MutualTlsMaterial { pfx: Buffer; passphrase: string; }
export interface GovernmentHttpResponse { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer; }

function isPrivateAddress(address: string): boolean {
  if (address.includes(':')) {
    const value = address.toLowerCase();
    return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:') || value.startsWith('2001:db8:') || value.startsWith('ff') || value.startsWith('::ffff:127.') || value.startsWith('::ffff:10.') || value.startsWith('::ffff:192.168.') || value.startsWith('::ffff:169.254.') || value.startsWith('::ffff:172.16.') || value.startsWith('::ffff:172.17.') || value.startsWith('::ffff:172.18.') || value.startsWith('::ffff:172.19.') || value.startsWith('::ffff:172.2') || value.startsWith('::ffff:172.30.') || value.startsWith('::ffff:172.31.');
  }
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  const c=parts[2];
  return a === 0 || a === 10 || a === 127 || a! >= 224 || (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && (b === 0 || b === 168 || b === 2)) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113) || (a === 100 && b! >= 64 && b! <= 127);
}

@Injectable()
export class GovernmentTransport {
  private readonly allowedHosts = new Set((process.env.ORBE_GOVERNMENT_ALLOWED_HOSTS ?? '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean));

  async request(input: { url: string; method: 'GET' | 'POST' | 'HEAD'; headers?: Record<string, string>; body?: Buffer | string; tls?: MutualTlsMaterial; timeoutMs?: number; maxResponseBytes?: number }): Promise<GovernmentHttpResponse> {
    const url = new URL(input.url);
    if (url.protocol !== 'https:') throw new Error('Government integrations require HTTPS.');
    if (url.username || url.password || url.hash) throw new Error('Government endpoint URL cannot contain credentials or fragments.');
    if (!this.allowedHosts.has(url.hostname.toLowerCase())) throw new Error(`Government host ${url.hostname} is not present in ORBE_GOVERNMENT_ALLOWED_HOSTS.`);
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) throw new Error('Government endpoint resolved to a private, loopback or reserved IP address.');
    const body = input.body === undefined ? undefined : Buffer.isBuffer(input.body) ? input.body : Buffer.from(input.body, 'utf8');
    const options: RequestOptions = {
      protocol: 'https:', hostname: url.hostname, port: url.port ? Number(url.port) : 443,
      path: `${url.pathname}${url.search}`, method: input.method,
      headers: { accept: 'application/xml, text/xml, application/json', ...(body ? { 'content-length': String(body.length) } : {}), ...(input.headers ?? {}) },
      // Node can request the full list for IPv4/IPv6 selection. Only return addresses already checked above.
      agent: false,
      lookup: (_hostname, options, callback) => {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      },
      ...(input.tls ? { pfx: input.tls.pfx, passphrase: input.tls.passphrase, minVersion: 'TLSv1.2' as const } : { minVersion: 'TLSv1.2' as const })
    };
    return new Promise((resolve, reject) => {
      const req = httpsRequest(options, (res) => {
        res.on('error', reject);
        const chunks: Buffer[] = []; let total = 0;
        const max = input.maxResponseBytes ?? 5 * 1024 * 1024;
        res.on('data', (chunk: Buffer) => { total += chunk.length; if (total > max) { req.destroy(new Error('Government response exceeds the configured size limit.')); return; } chunks.push(Buffer.from(chunk)); });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.setTimeout(input.timeoutMs ?? 30_000, () => req.destroy(new Error('Government endpoint timed out.')));
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  }

  async json(input: { url: string; method: 'GET' | 'POST' | 'HEAD'; tls: MutualTlsMaterial; payload?: unknown; headers?: Record<string, string> }) {
    const response = await this.request({ url: input.url, method: input.method, tls: input.tls, headers: { ...(input.payload ? { 'content-type': 'application/json' } : {}), ...(input.headers ?? {}) }, body: input.payload ? JSON.stringify(input.payload) : undefined });
    const text = response.body.toString('utf8');
    let parsed: unknown = text;
    if (text && (response.headers['content-type'] ?? '').toString().includes('json')) { try { parsed = JSON.parse(text); } catch { throw new Error('Government endpoint returned malformed JSON.'); } }
    if (response.status < 200 || response.status >= 300) throw new Error(`Government endpoint returned HTTP ${response.status}: ${text.slice(0, 2000)}`);
    return { status: response.status, headers: response.headers, body: parsed };
  }
}
