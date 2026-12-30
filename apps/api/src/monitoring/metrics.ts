/** Upper limit of each histogram column in milliseconds. The last column has no limit. */
export const BOUNDS = [25, 50, 100, 200, 300, 500, 1000, 2000, 5000, 10000] as const;
export const SLOW_SQL_MS = 200;
export type Kind = 'api' | 'sql' | 'web' | 'ai';
export type Sample = {kind: Kind; name: string; tenant_id: string | null; requests: number; rejected: number; failed: number;
  total_ms: number; max_ms: number; histogram: number[]};
export type Outcome = 'ok' | 'rejected' | 'failed';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function column(ms: number) {
  const index = BOUNDS.findIndex(limit => ms <= limit);
  return index === -1 ? BOUNDS.length : index;
}
/** Estimate by linear interpolation inside the column; never above the longest time seen. */
export function percentile(histogram: number[], share: number, max: number) {
  const total = histogram.reduce((a, b) => a + b, 0);
  if (!total) return 0;
  const target = total * share;
  let seen = 0;
  for (let i = 0; i < histogram.length; i++) {
    const inside = histogram[i] ?? 0;
    if (inside && seen + inside >= target) {
      const from = Math.min(i ? BOUNDS[i - 1]! : 0, max), to = Math.min(BOUNDS[i] ?? max, max);
      return Math.round(from + (to - from) * (target - seen) / inside);
    }
    seen += inside;
  }
  return max;
}
/** The statement without any value, so that no data of a client reaches the panel. */
export function statementName(text: string) {
  return text.replace(/'(?:[^']|'')*'/g, '?').replace(/(?<![\w$])\d+(?:\.\d+)?\b/g, '?').replace(/\s+/g, ' ').trim().slice(0, 180) || 'SQL';
}

const MAX_KEYS = 3000;
/** Sums in memory. The monitor saves and clears it every minute. */
export class Collector {
  private rows = new Map<string, Sample>();
  add(kind: Kind, name: string, ms: number, outcome: Outcome = 'ok', tenant?: string | null) {
    const office = tenant && UUID.test(tenant) ? tenant.toLowerCase() : null;
    const key = [kind, name, office].join('\n');
    let row = this.rows.get(key);
    if (!row) {
      if (this.rows.size >= MAX_KEYS) return;
      row = {kind, name: name.slice(0, 200), tenant_id: office, requests: 0, rejected: 0, failed: 0, total_ms: 0, max_ms: 0,
        histogram: Array<number>(BOUNDS.length + 1).fill(0)};
      this.rows.set(key, row);
    }
    const time = Math.max(0, Math.min(Math.round(ms), 3_600_000));
    row.requests++;
    if (outcome === 'rejected') row.rejected++;
    if (outcome === 'failed') row.failed++;
    row.total_ms += time;
    row.max_ms = Math.max(row.max_ms, time);
    row.histogram[column(time)]!++;
  }
  take() { const rows = [...this.rows.values()]; this.rows.clear(); return rows; }
}
export const collector = new Collector();

export type Component = {code: string; status: 'ok' | 'warning' | 'down' | 'off'; detail: string; failures: number; age: number};
export type Queue = {code: string; pending: number; failed: number; oldest: number};
export type Snapshot = {api: {requests: number; failed: number; max: number; histogram: number[]}; components: Component[]; queues: Queue[]};
export type Alert = {code: string; severity: 'warning' | 'critical'; message: string};
export const componentNames: Record<string, string> = {database: 'Banco de dados', storage: 'Armazenamento de arquivos', antivirus: 'Antivírus',
  identity: 'Login (Keycloak)', email: 'E-mail', worker: 'Automações em segundo plano', pix: 'Pix', ai: 'Inteligência artificial'};
export const queueNames: Record<string, string> = {platform: 'Eventos da plataforma', events: 'Eventos dos escritórios', integrations: 'Integrações',
  notifications: 'Notificações', reports: 'Relatórios', sieg: 'Sincronização do SIEG'};
export const LIMITS = {minimumRequests: 20, failedShare: 0.05, p95Ms: 2000, queueSeconds: 900, workerSeconds: 180} as const;

/** The component as the panel must show it: a process that stopped reporting is not healthy. */
export function currentStatus(component: Component): Component {
  return component.code === 'worker' && component.status === 'ok' && component.age > LIMITS.workerSeconds
    ? {...component, status: 'down', failures: 2, detail: 'Sem sinal há ' + Math.round(component.age / 60) + ' min'} : component;
}
export function openAlerts(snapshot: Snapshot, legalChanges = 0): Alert[] {
  const alerts: Alert[] = [];
  const {requests, failed, histogram, max} = snapshot.api;
  if (requests >= LIMITS.minimumRequests) {
    if (failed / requests > LIMITS.failedShare)
      alerts.push({code: 'api.failures', severity: 'critical', message: `${failed} de ${requests} chamadas falharam nos últimos 15 minutos.`});
    const slow = percentile(histogram, .95, max);
    if (slow > LIMITS.p95Ms)
      alerts.push({code: 'api.slow', severity: 'warning', message: `5% das chamadas passaram de ${(slow / 1000).toFixed(1).replace('.', ',')} s nos últimos 15 minutos.`});
  }
  for (const component of snapshot.components.map(currentStatus))
    if (component.status === 'down' && component.failures >= 2)
      alerts.push({code: 'component.' + component.code, severity: ['worker', 'email'].includes(component.code) ? 'warning' : 'critical',
        message: `${componentNames[component.code] ?? component.code}: ${component.detail || 'sem resposta'}.`});
  for (const queue of snapshot.queues) {
    const name = queueNames[queue.code] ?? queue.code;
    if (queue.pending && queue.oldest > LIMITS.queueSeconds)
      alerts.push({code: 'queue.' + queue.code, severity: 'warning', message: `${name}: ${queue.pending} na fila, o mais antigo há ${Math.round(queue.oldest / 60)} min.`});
    if (queue.failed) alerts.push({code: 'failed.' + queue.code, severity: 'warning', message: `${name}: ${queue.failed} com falha.`});
  }
  if (legalChanges) alerts.push({code: 'legal.review', severity: 'warning',
    message: `Legislação: ${legalChanges} texto(s) mudaram na fonte oficial e aguardam conferência.`});
  return alerts;
}
