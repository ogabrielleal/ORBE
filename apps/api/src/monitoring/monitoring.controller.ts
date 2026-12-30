import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { collector, componentNames, currentStatus, percentile, queueNames, type Snapshot } from './metrics.js';

type Total = {kind: string; name: string; requests: number; rejected: number; failed: number; total: number; max: number; histogram: number[]};
const columns = Array.from({length: 11}, (_, i) => `sum(histogram[${i + 1}])::int`).join(',');
const sums = `sum(requests)::int AS requests,sum(rejected)::int AS rejected,sum(failed)::int AS failed,sum(total_ms)::float8 AS total,
  max(max_ms) AS max,ARRAY[${columns}] AS histogram`;
const measure = ({histogram, total, ...row}: Total) => ({...row, average: Math.round(total / row.requests),
  p50: percentile(histogram, .5, row.max), p95: percentile(histogram, .95, row.max)});
const PERIODS: Record<string, string> = {1: '5 minutes', 24: '1 hour', 168: '6 hours'};
const since = 'bucket>now()-make_interval(hours=>$1::int)';

@SkipTenant('platform')
@Controller('platform/technology/monitoring')
export class MonitoringController {
  constructor(private readonly db: TenantDatabaseService) {}

  @Get()
  overview(@Req() request: AuthenticatedRequest, @Query('hours') hours = '24') {
    const step = Object.hasOwn(PERIODS, hours) ? PERIODS[hours] : undefined;
    if (!step) throw new BadRequestException('Período inválido.');
    return this.db.withUserContext(request.user!.id, async () => {
      const totals = await this.db.query<Total>(`SELECT kind,name,${sums} FROM monitoring.samples WHERE ${since} GROUP BY kind,name`, [hours]);
      const offices = await this.db.query<Total>(`SELECT 'api' AS kind,t.legal_name AS name,${sums}
        FROM monitoring.samples s JOIN core.tenants t ON t.id=s.tenant_id WHERE s.kind='api' AND ${since} GROUP BY t.id,t.legal_name`, [hours]);
      const series = await this.db.query<Total & {at: string}>(`SELECT date_bin($2::interval,bucket,'2026-01-01') AS at,'api' AS kind,'' AS name,${sums}
        FROM monitoring.samples WHERE kind='api' AND ${since} GROUP BY 1 ORDER BY 1`, [hours, step]);
      const ai = await this.db.query(`SELECT t.legal_name AS office,c.routine,count(*)::int AS calls,count(*) FILTER(WHERE c.status='cached')::int AS cached,
          count(*) FILTER(WHERE c.status IN ('refused','blocked'))::int AS refused,count(*) FILTER(WHERE c.status='failed')::int AS failed,
          sum(c.input_tokens)::int AS "inputTokens",sum(c.output_tokens)::int AS "outputTokens",
          sum(c.cost_micros)::float8/1000000 AS "costUsd",round(avg(c.duration_ms))::int AS average
        FROM ai.calls c JOIN core.tenants t ON t.id=c.tenant_id WHERE c.created_at>now()-make_interval(hours=>$1::int)
        GROUP BY t.id,t.legal_name,c.routine ORDER BY sum(c.cost_micros) DESC LIMIT 100`, [hours]);
      const alerts = await this.db.query(`SELECT id,code,severity,message,opened_at AS "openedAt",resolved_at AS "resolvedAt",acknowledged_at AS "acknowledgedAt"
        FROM monitoring.alerts WHERE resolved_at IS NULL OR opened_at>now()-interval '7 days' ORDER BY resolved_at IS NOT NULL,opened_at DESC LIMIT 60`);
      const {rows: [state]} = await this.db.query<{snapshot: Snapshot}>('SELECT monitoring.snapshot() AS snapshot');
      const checks = await this.db.query<{code: string; latency: number | null; checkedAt: string}>(
        'SELECT code,latency_ms AS latency,checked_at AS "checkedAt" FROM monitoring.components ORDER BY checked_at DESC');
      const all = totals.rows.filter(r => r.kind === 'api');
      const sum = (key: 'requests' | 'rejected' | 'failed' | 'total') => all.reduce((n, r) => n + r[key], 0);
      const summary = all.length ? measure({kind: 'api', name: 'Todas as rotas', requests: sum('requests'), rejected: sum('rejected'),
        failed: sum('failed'), total: sum('total'), max: Math.max(...all.map(r => r.max)),
        histogram: all[0]!.histogram.map((_, i) => all.reduce((n, r) => n + r.histogram[i]!, 0))}) : null;
      const list = (kind: string) => totals.rows.filter(r => r.kind === kind).map(measure).sort((a, b) => b.p95 - a.p95).slice(0, 100);
      return {hours: Number(hours), checkedAt: checks.rows[0]?.checkedAt ?? null, summary, routes: list('api'), sql: list('sql'), web: list('web'),
        offices: offices.rows.map(measure).sort((a, b) => b.requests - a.requests).slice(0, 100), ai: ai.rows, alerts: alerts.rows,
        series: series.rows.map(({at, ...row}) => ({at, ...measure(row)})),
        components: state!.snapshot.components.map(currentStatus).map(c => ({...c, name: componentNames[c.code] ?? c.code,
          latency: checks.rows.find(l => l.code === c.code)?.latency ?? null})).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        queues: state!.snapshot.queues.map(q => ({...q, name: queueNames[q.code] ?? q.code}))};
    });
  }

  @Post('alerts/:id/acknowledge') @HttpCode(200)
  acknowledge(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.withUserContext(request.user!.id, async () => {
      const result = await this.db.query(`UPDATE monitoring.alerts SET acknowledged_by=$2,acknowledged_at=now()
        WHERE id=$1 AND acknowledged_at IS NULL RETURNING id`, [id, request.user!.id]);
      if (!result.rowCount) throw new NotFoundException('Alerta não encontrado ou já visto.');
      return {id};
    });
  }
}

const SCREENS = new Set(['home', 'tasks', 'departments', 'fiscal', 'accounting', 'payroll', 'corporate', 'processes', 'official', 'admin',
  'management', 'expansion', 'technology', 'plans', 'portal', 'billing']);
/** Times seen by the browser. Accepts only the name of a screen and a number. */
@SkipTenant('identity')
@Controller('monitoring/web')
export class WebTimesController {
  private readonly last = new Map<string, number>();
  @Post() @HttpCode(204)
  add(@Req() request: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    const entries = body?.entries, user = request.user!.id, now = Date.now();
    if (!Array.isArray(entries) || entries.length > 40) throw new BadRequestException('Medições inválidas.');
    if (now - (this.last.get(user) ?? 0) < 10_000) return;
    if (this.last.size > 5000) this.last.clear();
    this.last.set(user, now);
    for (const entry of entries as ({screen?: unknown; kind?: unknown; ms?: unknown} | null)[]) {
      if (!entry || !SCREENS.has(String(entry.screen)) || !['open', 'request'].includes(String(entry.kind))
        || typeof entry.ms !== 'number' || !(entry.ms >= 0 && entry.ms <= 120_000)) continue;
      collector.add('web', String(entry.kind) + ':' + String(entry.screen), entry.ms);
    }
  }
}
