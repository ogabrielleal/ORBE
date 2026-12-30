import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

type Value = string | number | boolean;
type Span = {name: string; start: number; end: number; attributes: Record<string, Value>; failed: boolean; id: string};
const nano = (ms: number) => String(BigInt(Math.round(ms * 1000)) * 1000n);
const attribute = ([key, value]: [string, Value]) => ({key, value: typeof value === 'string' ? {stringValue: value}
  : typeof value === 'boolean' ? {boolValue: value} : Number.isInteger(value) ? {intValue: String(value)} : {doubleValue: value}});

/** Steps of one AI call. Only names, numbers and codes: the question, the passages and the answer never enter here. */
export class Trace {
  readonly id = randomBytes(16).toString('hex');
  private readonly root = randomBytes(8).toString('hex');
  private readonly start = Date.now();
  private readonly spans: Span[] = [];
  constructor(private readonly name: string) {}
  async step<T>(name: string, run: () => Promise<T>, describe?: (result: T) => Record<string, Value>): Promise<T> {
    const start = Date.now(), id = randomBytes(8).toString('hex');
    try {
      const result = await run();
      this.spans.push({name, start, end: Date.now(), attributes: describe?.(result) ?? {}, failed: false, id});
      return result;
    } catch (error) {
      this.spans.push({name, start, end: Date.now(), attributes: {}, failed: true, id});
      throw error;
    }
  }
  /** OTLP over HTTP in JSON, the open format that Langfuse and other tools receive. */
  payload(attributes: Record<string, Value>, failed: boolean) {
    const all = [{name: this.name, start: this.start, end: Date.now(), attributes, failed, id: this.root, parent: undefined as string | undefined},
      ...this.spans.map(s => ({...s, parent: this.root}))];
    return {resourceSpans: [{resource: {attributes: Object.entries({'service.name': 'erp-api'}).map(attribute)}, scopeSpans: [{scope: {name: 'ai'},
      spans: all.map(s => ({traceId: this.id, spanId: s.id, ...(s.parent ? {parentSpanId: s.parent} : {}), name: s.name, kind: 1,
        startTimeUnixNano: nano(s.start), endTimeUnixNano: nano(s.end), attributes: Object.entries(s.attributes).map(attribute), status: {code: s.failed ? 2 : 1}}))}]}]};
  }
  /** A failure in the external tool never affects the answer. */
  async send(attributes: Record<string, Value>, failed: boolean) {
    if (!env.ORBE_OTEL_ENDPOINT) return;
    const headers: Record<string, string> = {'content-type': 'application/json'};
    if (env.ORBE_OTEL_AUTHORIZATION) headers.authorization = env.ORBE_OTEL_AUTHORIZATION;
    await fetch(env.ORBE_OTEL_ENDPOINT, {method: 'POST', redirect: 'error', headers, body: JSON.stringify(this.payload(attributes, failed)),
      signal: AbortSignal.timeout(5000)}).catch(() => undefined);
  }
}
