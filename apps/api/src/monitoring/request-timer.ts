import type { NextFunction, Request, Response } from 'express';
import { collector, type Outcome } from './metrics.js';

/** Measures each request by the route pattern, never by the address with identifiers. */
export function requestTimer(request: Request, response: Response, next: NextFunction) {
  if (request.method === 'OPTIONS') return next();
  const start = performance.now();
  let done = false;
  const finish = (aborted: boolean) => {
    if (done) return;
    done = true;
    const pattern: unknown = (request as {route?: {path?: unknown}}).route?.path;
    const route = typeof pattern === 'string' ? pattern.replace(/^\/api\/v1/, '') || '/' : '(rota inexistente)';
    if (route.startsWith('/health')) return;
    const status = response.statusCode;
    const outcome: Outcome = status >= 500 ? 'failed' : aborted || status >= 400 ? 'rejected' : 'ok';
    // The header is only trusted after the access check let the request through.
    const header = request.headers['x-tenant-id'];
    const office = (request as {user?: unknown}).user && ![400, 401, 403].includes(status) && typeof header === 'string' ? header : null;
    collector.add('api', request.method + ' ' + route, performance.now() - start, outcome, office);
  };
  response.on('finish', () => finish(false));
  response.on('close', () => finish(true));
  next();
}
