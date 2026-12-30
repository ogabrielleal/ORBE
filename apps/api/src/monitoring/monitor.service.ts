import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { access } from 'node:fs/promises';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import type { Pool } from 'pg';
import { env } from '../config/env.js';
import { DATABASE_POOL } from '../database/database.constants.js';
import { collector, openAlerts, type Component, type Snapshot } from './metrics.js';

type Check = {status: Component['status']; detail?: string};
const EVERY = 60_000;

function socket(host: string, port: number, send?: string): Promise<string> {
  return new Promise((done, fail) => {
    const client = connect({host, port});
    client.setTimeout(4000, () => client.destroy(new Error('timeout')));
    client.on('error', fail);
    client.on('connect', () => { if (send) client.write(send); else { client.destroy(); done(''); } });
    client.on('data', data => { client.destroy(); done(data.toString()); });
  });
}

/** Saves the measurements, checks the services and opens or closes the alerts. Runs outside any request. */
@Injectable()
export class MonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Monitor');
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  onModuleInit() {
    if (env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), EVERY);
    this.timer.unref();
    void this.tick();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  async flush() {
    const rows = collector.take();
    if (rows.length) await this.pool.query('SELECT monitoring.record_samples($1::jsonb)', [JSON.stringify(rows)]);
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.flush();
      if (env.ORBE_PROCESS_ROLE !== 'api') await this.record('worker', {status: 'ok', detail: 'Em execução'});
      if (env.ORBE_PROCESS_ROLE === 'worker') return;
      await this.checkComponents();
      const {rows: [state]} = await this.pool.query<{snapshot: Snapshot; changes: number}>(
        'SELECT monitoring.snapshot() AS snapshot,legal.pending_changes() AS changes');
      await this.pool.query('SELECT monitoring.sync_alerts($1::jsonb)', [JSON.stringify(openAlerts(state!.snapshot, state!.changes))]);
    } catch (error) {
      this.logger.warn('Monitoramento indisponível nesta rodada: ' + (error instanceof Error ? error.message.slice(0, 200) : 'erro'));
    } finally { this.busy = false; }
  }

  private async record(code: string, check: Check, latency: number | null = null) {
    await this.pool.query('SELECT monitoring.record_component($1,$2,$3,$4)', [code, check.status, check.detail ?? '', latency]);
  }
  private async checkComponents() {
    const checks: Record<string, () => Promise<Check>> = {
      database: async () => {
        await this.pool.query('SELECT 1');
        return this.pool.waitingCount ? {status: 'warning', detail: this.pool.waitingCount + ' consultas esperando conexão'} : {status: 'ok'};
      },
      storage: async () => {
        if (env.ORBE_DOCUMENT_STORAGE_DRIVER === 'local') {
          await access(resolve(env.ORBE_DOCUMENT_STORAGE_PATH));
          return {status: 'ok', detail: 'Pasta local'};
        }
        if (!env.ORBE_S3_ENDPOINT) return {status: 'warning', detail: 'Sem endereço para conferir'};
        const response = await fetch(env.ORBE_S3_ENDPOINT, {method: 'HEAD', signal: AbortSignal.timeout(4000)});
        // A refusal without credentials also proves that the service is answering.
        return response.status >= 500 ? {status: 'down', detail: 'HTTP ' + response.status} : {status: 'ok'};
      },
      antivirus: async () => {
        if (env.ORBE_ANTIVIRUS_MODE === 'disabled') return {status: 'off', detail: 'Desligado na configuração'};
        const answer = await socket(env.ORBE_CLAMAV_HOST, env.ORBE_CLAMAV_PORT, 'zPING\0');
        return answer.startsWith('PONG') ? {status: 'ok'} : {status: 'down', detail: 'Resposta inesperada'};
      },
      identity: async () => {
        const response = await fetch(env.OIDC_JWKS_URL, {signal: AbortSignal.timeout(4000)});
        return response.ok ? {status: 'ok'} : {status: 'down', detail: 'HTTP ' + response.status};
      },
      email: async () => {
        if (!env.ORBE_SMTP_HOST) return {status: 'off', detail: 'Não configurado'};
        await socket(env.ORBE_SMTP_HOST, env.ORBE_SMTP_PORT);
        return {status: 'ok'};
      },
      pix: async () => env.ORBE_INTER_MODE === 'off' ? {status: 'off', detail: 'Não configurado'}
        : {status: 'warning', detail: 'Configurado (' + env.ORBE_INTER_MODE + '), sem teste automático'},
      ai: async () => env.ORBE_AI_MODE === 'off' ? {status: 'off', detail: 'Desligada até a validação'}
        : {status: 'ok', detail: 'Ligada · ' + env.ORBE_AI_MODEL}
    };
    await Promise.all(Object.entries(checks).map(async ([code, run]) => {
      const start = performance.now();
      const result = await run().catch((error: unknown): Check => ({status: 'down',
        detail: 'Sem resposta' + (error instanceof Error && 'code' in error ? ' (' + String(error.code) + ')' : '')}));
      await this.record(code, result, result.status === 'off' ? null : Math.round(performance.now() - start));
    }));
    // The worker reports by itself. Without any report, it was never started here.
    if (env.ORBE_PROCESS_ROLE === 'api') await this.pool.query(`SELECT monitoring.record_component('worker','down','Processo não iniciado',NULL)
      WHERE NOT (monitoring.snapshot()->'components') @> '[{"code":"worker","status":"ok"}]'`);
  }
}
