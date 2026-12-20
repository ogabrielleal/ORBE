import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { env } from '../config/env.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import {
  buildIntegrationEnvelope,
  integrationRetryDelaySeconds,
  isPrivateAddress,
  resolveIntegrationSecret,
  signWebhookBody,
  validateOutboundUrl
} from './integration-worker.rules.js';

interface OutboxRow {
  id: string;
  tenant_id?: string | null;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}
interface IntegrationRun {
  id: string;
  connection_id: string;
  provider_code: string;
  adapter_status: string;
  display_name: string;
  secret_reference: string | null;
  config: Record<string, unknown>;
  operation_code: string;
  direction: 'inbound' | 'outbound';
  payload: unknown;
  attempt_count: number;
  max_attempts: number;
}

@Injectable()
export class IntegrationOutboxWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IntegrationOutboxWorkerService.name);
  private readonly workerId = `orbe-integration-${process.pid}`;
  private timer?: NodeJS.Timeout;
  private activeTick?: Promise<void>;
  private stopping = false;

  constructor(private readonly db: TenantDatabaseService) {}

  onModuleInit() {
    if (!['worker', 'all'].includes(env.ORBE_PROCESS_ROLE) || !env.ORBE_AUTOMATION_USER_ID) return;
    this.timer = setInterval(() => this.startTick(), 3000);
    this.timer.unref?.();
    this.startTick();
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.activeTick;
  }

  private startTick() {
    if (this.activeTick || this.stopping) return;
    this.activeTick = this.tick()
      .catch((error) => this.logger.error('Integration worker tick failed', error instanceof Error ? error.stack : undefined))
      .finally(() => { this.activeTick = undefined; });
  }

  private async withPlatformContext<T>(work: () => Promise<T>): Promise<T> {
    if (!env.ORBE_AUTOMATION_USER_ID) throw new Error('ORBE_AUTOMATION_USER_ID is not configured.');
    return this.db.withUserContext(env.ORBE_AUTOMATION_USER_ID, async () => {
      const admin = await this.db.query<{ allowed: boolean }>('SELECT core.is_platform_admin() AS allowed');
      if (!admin.rows[0]?.allowed) throw new Error('Integration worker identity is not an active platform administrator.');
      return work();
    });
  }

  private async tick() {
    if (this.stopping || !env.ORBE_AUTOMATION_USER_ID) return;
    await this.withPlatformContext(() => this.sweepDeadLetters());
    for (let i = 0; i < 10 && !this.stopping; i++) {
      const processed = await this.withPlatformContext(() => this.dispatchOnePlatformOutbox());
      if (!processed) break;
    }
    for (let i = 0; i < 10 && !this.stopping; i++) {
      const processed = await this.withPlatformContext(() => this.dispatchOneTenantOutbox());
      if (!processed) break;
    }
    for (let i = 0; i < 10 && !this.stopping; i++) {
      const processed = await this.withPlatformContext(() => this.deliverOneWebhook());
      if (!processed) break;
    }
    for (let i = 0; i < 5 && !this.stopping; i++) {
      const processed = await this.withPlatformContext(() => this.executeOneIntegrationRun());
      if (!processed) break;
    }
  }

  private async sweepDeadLetters() {
    await this.db.query(`UPDATE management.platform_outbox SET status='dead_letter',processed_at=now(),locked_at=NULL,locked_by=NULL,last_error=COALESCE(last_error,'Maximum attempts exhausted') WHERE attempts>=max_attempts AND status IN ('pending','failed','processing') AND (status<>'processing' OR locked_at IS NULL OR locked_at<now()-interval '10 minutes')`);
    await this.db.query(`UPDATE integration.outbox_events SET status='dead_letter',processed_at=now(),locked_at=NULL,locked_by=NULL,last_error=COALESCE(last_error,'Maximum attempts exhausted') WHERE attempts>=max_attempts AND status IN ('pending','failed','processing') AND (status<>'processing' OR locked_at IS NULL OR locked_at<now()-interval '10 minutes')`);
    await this.db.query(`UPDATE integration.webhook_deliveries SET status='dead_letter',finished_at=now(),locked_at=NULL,locked_by=NULL,last_error=COALESCE(last_error,'Maximum attempts exhausted') WHERE attempts>=max_attempts AND status IN ('queued','failed','sending') AND (status<>'sending' OR locked_at IS NULL OR locked_at<now()-interval '5 minutes')`);
    await this.db.query(`UPDATE integration.runs SET status='dead_letter',finished_at=now(),locked_at=NULL,locked_by=NULL,error_code=COALESCE(error_code,'MAX_ATTEMPTS'),error_summary=COALESCE(error_summary,'Maximum attempts exhausted') WHERE attempt_count>=max_attempts AND status IN ('queued','failed','running') AND (status<>'running' OR locked_at IS NULL OR locked_at<now()-interval '10 minutes')`);
  }

  private async claimOutbox(table: 'management.platform_outbox' | 'integration.outbox_events'): Promise<OutboxRow | null> {
    const claimed = await this.db.query<OutboxRow>(`
      WITH candidate AS (
        SELECT id${table === 'integration.outbox_events' ? ',tenant_id' : ''}
          FROM ${table}
         WHERE ((status IN ('pending','failed') AND available_at<=now()) OR (status='processing' AND (locked_at IS NULL OR locked_at<now()-interval '10 minutes')))
           AND attempts<max_attempts
           AND (locked_at IS NULL OR locked_at<now()-interval '10 minutes')
         ORDER BY available_at,created_at
         FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE ${table} o
         SET status='processing',attempts=o.attempts+1,locked_at=now(),locked_by=$1,last_error=NULL
        FROM candidate c WHERE o.id=c.id${table === 'integration.outbox_events' ? ' AND o.tenant_id=c.tenant_id' : ''}
      RETURNING o.id,${table === 'integration.outbox_events' ? 'o.tenant_id,' : ''}o.event_type,o.aggregate_type,o.aggregate_id,o.payload,o.attempts,o.max_attempts`, [this.workerId]);
    return claimed.rows[0] ?? null;
  }

  private async dispatchOnePlatformOutbox(): Promise<boolean> {
    const event = await this.claimOutbox('management.platform_outbox');
    if (!event) return false;
    try {
      await this.dispatchPlatformEvent(event);
      await this.db.query(`UPDATE management.platform_outbox SET status='published',published_at=now(),processed_at=now(),locked_at=NULL,locked_by=NULL,last_error=NULL WHERE id=$1`, [event.id]);
    } catch (error) {
      await this.failOutbox('management.platform_outbox', event, error);
    }
    return true;
  }

  private async dispatchPlatformEvent(event: OutboxRow) {
    switch (event.event_type) {
      case 'integration.run.requested':
      case 'integration.run.retry_requested': {
        const exists = await this.db.query(`SELECT 1 FROM integration.runs WHERE id=$1`, [event.aggregate_id]);
        if (!exists.rowCount) throw new Error('INTEGRATION_RUN_NOT_FOUND');
        return;
      }
      case 'notification.delivery.requested': {
        const exists = await this.db.query(`SELECT 1 FROM notifications.deliveries WHERE event_id=$1`, [event.aggregate_id]);
        if (!exists.rowCount) throw new Error('NOTIFICATION_DELIVERY_NOT_FOUND');
        return;
      }
      case 'bi.report.requested': {
        const exists = await this.db.query(`SELECT 1 FROM jobs.queue WHERE queue_name='bi' AND job_type='bi.report.generate' AND payload->>'reportRunId'=$1`, [event.aggregate_id]);
        if (!exists.rowCount) throw new Error('BI_REPORT_JOB_NOT_FOUND');
        return;
      }
      case 'identity.revoke_idp_sessions':
        await this.revokeKeycloakSession(event);
        return;
      default: {
        const fannedOut = await this.fanoutWebhook(event, 'platform', null);
        if (fannedOut === 0) throw new Error(`NO_PLATFORM_OUTBOX_HANDLER:${event.event_type}`);
      }
    }
  }

  private async revokeKeycloakSession(event: OutboxRow) {
    if (!env.ORBE_KEYCLOAK_ADMIN_URL || !env.ORBE_KEYCLOAK_ADMIN_CLIENT_ID || !env.ORBE_KEYCLOAK_ADMIN_CLIENT_SECRET) {
      throw new Error('KEYCLOAK_ADMIN_API_NOT_CONFIGURED');
    }
    const userId = typeof event.payload?.userId === 'string' ? event.payload.userId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      throw new Error('IDENTITY_REVOCATION_USER_ID_INVALID');
    }
    const user = await this.db.query<{ idp_subject: string }>(`SELECT core.get_user_idp_subject($1) AS idp_subject`, [userId]);
    if (!user.rows[0]?.idp_subject) throw new Error('IDENTITY_REVOCATION_USER_NOT_FOUND_OR_STILL_ACTIVE');
    const base = new URL(env.ORBE_KEYCLOAK_ADMIN_URL);
    const tokenUrl = new URL(`/realms/${encodeURIComponent(env.ORBE_KEYCLOAK_ADMIN_REALM)}/protocol/openid-connect/token`, base);
    const tokenResponse = await fetch(tokenUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.ORBE_KEYCLOAK_ADMIN_CLIENT_ID, client_secret: env.ORBE_KEYCLOAK_ADMIN_CLIENT_SECRET })
    });
    if (!tokenResponse.ok) { await tokenResponse.body?.cancel(); throw new Error(`KEYCLOAK_TOKEN_HTTP_${tokenResponse.status}`); }
    const token = await tokenResponse.json() as { access_token?: string };
    if (!token.access_token) throw new Error('KEYCLOAK_ADMIN_ACCESS_TOKEN_MISSING');
    const logoutUrl = new URL(`/admin/realms/${encodeURIComponent(env.ORBE_KEYCLOAK_TARGET_REALM)}/users/${encodeURIComponent(user.rows[0].idp_subject)}/logout`, base);
    const logout = await fetch(logoutUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${token.access_token}`, accept: 'application/json' }
    });
    if (!logout.ok && logout.status !== 404) { await logout.body?.cancel(); throw new Error(`KEYCLOAK_LOGOUT_HTTP_${logout.status}`); }
  }

  private async dispatchOneTenantOutbox(): Promise<boolean> {
    const event = await this.claimOutbox('integration.outbox_events');
    if (!event) return false;
    try {
      const fannedOut = await this.fanoutWebhook(event, 'tenant', event.tenant_id ?? null);
      await this.db.query(`UPDATE integration.outbox_events SET status='published',published_at=now(),processed_at=now(),locked_at=NULL,locked_by=NULL,last_error=NULL WHERE tenant_id=$1 AND id=$2`, [event.tenant_id, event.id]);
      if (fannedOut > 0) this.logger.log(`Outbox event ${event.id} queued for ${fannedOut} webhook(s).`);
    } catch (error) {
      await this.failOutbox('integration.outbox_events', event, error);
    }
    return true;
  }

  private async fanoutWebhook(event: OutboxRow, sourceKind: 'tenant' | 'platform', tenantId: string | null): Promise<number> {
    const endpoints = await this.db.query<any>(`
      SELECT id FROM integration.webhook_endpoints
       WHERE status='active' AND subscribed_events @> ARRAY[$1]::text[]
         AND (($2::uuid IS NULL AND tenant_id IS NULL) OR ($2::uuid IS NOT NULL AND (tenant_id=$2 OR tenant_id IS NULL)))
    `, [event.event_type, tenantId]);
    for (const endpoint of endpoints.rows) {
      await this.db.query(`
        INSERT INTO integration.webhook_deliveries(endpoint_id,event_id,source_kind,source_tenant_id,event_type,payload,idempotency_key)
        VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)
        ON CONFLICT(endpoint_id,event_id) DO NOTHING
      `, [endpoint.id, event.id, sourceKind, tenantId, event.event_type, JSON.stringify(event.payload ?? {}), `${sourceKind}:${tenantId ?? 'platform'}:${event.id}`]);
    }
    return endpoints.rowCount ?? 0;
  }

  private async deliverOneWebhook(): Promise<boolean> {
    const claimed = await this.db.query<any>(`
      WITH candidate AS (
        SELECT d.id FROM integration.webhook_deliveries d
        JOIN integration.webhook_endpoints e ON e.id=d.endpoint_id
        WHERE ((d.status IN ('queued','failed') AND (d.next_retry_at IS NULL OR d.next_retry_at<=now())) OR (d.status='sending' AND (d.locked_at IS NULL OR d.locked_at<now()-interval '5 minutes'))) AND e.status='active'
          AND d.attempts<d.max_attempts
          AND (d.locked_at IS NULL OR d.locked_at<now()-interval '5 minutes')
        ORDER BY COALESCE(d.next_retry_at,d.created_at),d.created_at
        FOR UPDATE OF d SKIP LOCKED LIMIT 1
      )
      UPDATE integration.webhook_deliveries d
         SET status='sending',attempts=d.attempts+1,locked_at=now(),locked_by=$1,last_error=NULL
        FROM candidate c WHERE d.id=c.id
      RETURNING d.id,d.endpoint_id,d.event_id,d.source_tenant_id,d.event_type,d.payload,d.idempotency_key,d.attempts,d.max_attempts
    `, [this.workerId]);
    if (!claimed.rowCount) return false;
    const delivery = claimed.rows[0];
    try {
      const endpoint = await this.db.query<any>(`SELECT target_url,secret_reference FROM integration.webhook_endpoints WHERE id=$1 AND status='active'`, [delivery.endpoint_id]);
      if (!endpoint.rowCount) throw new Error('WEBHOOK_ENDPOINT_NOT_ACTIVE');
      const response = await this.postSigned(endpoint.rows[0].target_url, endpoint.rows[0].secret_reference, 'ORBE_WEBHOOK_SECRET_', {
        id: delivery.event_id,
        type: delivery.event_type,
        tenantId: delivery.source_tenant_id,
        occurredAt: new Date().toISOString(),
        payload: delivery.payload
      }, delivery.idempotency_key ?? delivery.event_id);
      await this.db.query(`UPDATE integration.webhook_deliveries SET status='delivered',response_code=$2,response_summary=$3,delivered_at=now(),finished_at=now(),locked_at=NULL,locked_by=NULL,last_error=NULL WHERE id=$1`, [delivery.id, response.status, response.summary]);
    } catch (error) {
      await this.failWebhook(delivery, error);
    }
    return true;
  }

  private async executeOneIntegrationRun(): Promise<boolean> {
    const claimed = await this.db.query<IntegrationRun>(`
      WITH candidate AS (
        SELECT id FROM integration.runs
         WHERE ((status IN ('queued','failed') AND available_at<=now()) OR (status='running' AND (locked_at IS NULL OR locked_at<now()-interval '10 minutes')))
           AND attempt_count<max_attempts
           AND (locked_at IS NULL OR locked_at<now()-interval '10 minutes')
         ORDER BY available_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE integration.runs r SET status='running',attempt_count=r.attempt_count+1,
        locked_at=now(),locked_by=$1,last_attempt_at=now(),error_code=NULL,error_summary=NULL
      FROM candidate c WHERE r.id=c.id
      RETURNING r.id,r.connection_id,r.operation_code,r.direction,r.payload,r.attempt_count,r.max_attempts
    `, [this.workerId]);
    if (!claimed.rowCount) return false;
    const run = claimed.rows[0];
    try {
      const connection = await this.db.query<any>(`
        SELECT c.provider_code,c.secret_reference,c.config,p.adapter_status
          FROM integration.connections c JOIN integration.providers p ON p.code=c.provider_code
         WHERE c.id=$1 AND c.status='active'
      `, [run.connection_id]);
      if (!connection.rowCount) throw new Error('INTEGRATION_CONNECTION_NOT_ACTIVE');
      const c = connection.rows[0];
      if (c.provider_code !== 'webhook.generic' || c.adapter_status !== 'available') {
        throw new TerminalIntegrationError(`NO_ADAPTER:${c.provider_code}`);
      }
      if (run.direction !== 'outbound') throw new TerminalIntegrationError('INBOUND_ADAPTER_NOT_IMPLEMENTED');
      const endpoint = c.config?.endpoint ?? c.config?.targetUrl;
      if (typeof endpoint !== 'string' || !c.secret_reference) throw new TerminalIntegrationError('WEBHOOK_CONNECTION_CONFIGURATION_INCOMPLETE');
      const result = await this.postSigned(endpoint, c.secret_reference, 'ORBE_INTEGRATION_SECRET_', buildIntegrationEnvelope({
        runId: run.id,
        providerCode: c.provider_code,
        operationCode: run.operation_code,
        direction: run.direction,
        payload: run.payload,
        occurredAt: new Date().toISOString()
      }), run.id);
      await this.db.query(`UPDATE integration.runs SET status='succeeded',result_summary=$2::jsonb,finished_at=now(),locked_at=NULL,locked_by=NULL,next_retry_at=NULL WHERE id=$1`, [run.id, JSON.stringify({ httpStatus: result.status, response: result.summary })]);
    } catch (error) {
      const terminal = error instanceof TerminalIntegrationError;
      const dead = terminal || run.attempt_count >= run.max_attempts;
      const message = error instanceof Error ? error.message.slice(0, 1000) : 'Unknown integration error';
      const delay = integrationRetryDelaySeconds(run.attempt_count);
      await this.db.query(`UPDATE integration.runs SET status=$2,error_code=$3,error_summary=$4,finished_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END,next_retry_at=CASE WHEN $2='failed' THEN now()+make_interval(secs=>$5) ELSE NULL END,available_at=CASE WHEN $2='failed' THEN now()+make_interval(secs=>$5) ELSE available_at END,locked_at=NULL,locked_by=NULL WHERE id=$1`, [run.id, dead ? 'dead_letter' : 'failed', terminal ? 'NO_ADAPTER' : 'DELIVERY_FAILED', message, delay]);
      this.logger.error(`Integration run ${run.id} ${dead ? 'moved to dead-letter' : 'scheduled for retry'}: ${message}`);
    }
    return true;
  }

  private async postSigned(rawUrl: string, secretReference: string, secretPrefix: 'ORBE_INTEGRATION_SECRET_' | 'ORBE_WEBHOOK_SECRET_', payload: unknown, idempotencyKey: string) {
    const url = validateOutboundUrl(rawUrl, env.ORBE_OUTBOUND_ALLOWED_HOSTS);
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) throw new Error('OUTBOUND_DNS_RESOLVED_TO_PRIVATE_OR_RESERVED_ADDRESS');
    const body = JSON.stringify(payload);
    const secret = resolveIntegrationSecret(secretReference, secretPrefix);
    const signature = signWebhookBody(body, secret);
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json,text/plain;q=0.8',
        'user-agent': 'ORBE-ERP-Webhook/1.0',
        'x-orbe-signature': signature,
        'x-orbe-delivery-id': idempotencyKey,
        'idempotency-key': idempotencyKey
      },
      body
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`OUTBOUND_HTTP_${response.status}`);
    return { status: response.status, summary: `HTTP ${response.status}` };
  }

  private async failWebhook(delivery: any, error: unknown) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : 'Unknown webhook delivery error';
    const dead = delivery.attempts >= delivery.max_attempts;
    const delay = integrationRetryDelaySeconds(delivery.attempts);
    await this.db.query(`UPDATE integration.webhook_deliveries SET status=$2,last_error=$3,response_summary=$3,locked_at=NULL,locked_by=NULL,next_retry_at=CASE WHEN $2='failed' THEN now()+make_interval(secs=>$4) ELSE NULL END,finished_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END WHERE id=$1`, [delivery.id, dead ? 'dead_letter' : 'failed', message, delay]);
  }

  private async failOutbox(table: 'management.platform_outbox' | 'integration.outbox_events', event: OutboxRow, error: unknown) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : 'Unknown outbox dispatch error';
    const dead = event.attempts >= event.max_attempts;
    const delay = integrationRetryDelaySeconds(event.attempts);
    if (table === 'management.platform_outbox') {
      await this.db.query(`UPDATE management.platform_outbox SET status=$2,last_error=$3,available_at=CASE WHEN $2='failed' THEN now()+make_interval(secs=>$4) ELSE available_at END,locked_at=NULL,locked_by=NULL,processed_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END WHERE id=$1`, [event.id, dead ? 'dead_letter' : 'failed', message, delay]);
    } else {
      await this.db.query(`UPDATE integration.outbox_events SET status=$3,last_error=$4,available_at=CASE WHEN $3='failed' THEN now()+make_interval(secs=>$5) ELSE available_at END,locked_at=NULL,locked_by=NULL,processed_at=CASE WHEN $3='dead_letter' THEN now() ELSE NULL END WHERE tenant_id=$1 AND id=$2`, [event.tenant_id, event.id, dead ? 'dead_letter' : 'failed', message, delay]);
    }
    this.logger.error(`Outbox event ${event.id} ${dead ? 'moved to dead-letter' : 'scheduled for retry'}: ${message}`);
  }
}

class TerminalIntegrationError extends Error {}
