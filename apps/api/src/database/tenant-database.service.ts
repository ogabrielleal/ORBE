import {
  ForbiddenException,
  Inject,
  OnModuleDestroy,
  Injectable,
  InternalServerErrorException
} from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env.js';
import { signRequestContext } from './request-context-signature.js';
import { DATABASE_POOL } from './database.constants.js';
import { collector, SLOW_SQL_MS, statementName } from '../monitoring/metrics.js';

interface TenantDatabaseContext {
  client: PoolClient;
  pending: Promise<void>;
  closing: boolean;
  userId: string;
  tenantId?: string;
}

@Injectable()
export class TenantDatabaseService implements OnModuleDestroy {
  private readonly context = new AsyncLocalStorage<TenantDatabaseContext>();

  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async withUserContext<T>(userId: string, work: () => Promise<T>): Promise<T> {
    return this.withTransaction({ userId }, work);
  }

  async assertPlatformAdmin(userId: string): Promise<void> {
    await this.withUserContext(userId, async () => {
      const result = await this.query(`SELECT 1 FROM core.users
        WHERE id=$1 AND status='active' AND core.is_platform_admin()`, [userId]);
      if (result.rowCount !== 1) throw new ForbiddenException('Acesso restrito à administração da plataforma.');
    });
  }

  async withTenantContext<T>(userId: string, tenantId: string, work: () => Promise<T>,
    access: {permissions: string[]; features: string[]} = {permissions: [], features: []}
  ): Promise<T> {
    if (env.ORBE_DEPLOYMENT_MODE === 'dedicated' && tenantId !== env.ORBE_ALLOWED_TENANT_ID)
      throw new ForbiddenException('Escritório fora desta instalação.');
    return this.withTransaction({ userId, tenantId }, async () => {
      // One trip to PostgreSQL, scoped to this transaction. Never cache grants across requests.
      const permissions = [...new Set(access.permissions)];
      const features = [...new Set(access.features)];
      const membership = await this.query<{ granted: number; included: number }>(
        `SELECT
           (SELECT count(DISTINCT p.code)::int AS permission_count
               FROM core.membership_roles mr
               JOIN core.roles r ON r.id = mr.role_id
               JOIN core.role_permissions rp ON rp.role_id = r.id
               JOIN core.permissions p ON p.id = rp.permission_id
              WHERE mr.tenant_id = $1
                AND mr.user_id = $2
                AND p.code = ANY($4::text[])
                AND (mr.department_code IN ('ALL','ADMIN')
                  OR ((p.code LIKE 'fiscal.%' OR p.code LIKE 'tax.%') AND mr.department_code='FISCAL')
                  OR (p.code LIKE 'accounting.%' AND mr.department_code='ACCOUNTING')
                  OR (p.code LIKE 'payroll.%' AND mr.department_code='PAYROLL')
                  OR (p.code LIKE 'corporate.%' AND mr.department_code='CORPORATE')
                  OR (p.code='engine.rules.read' AND mr.department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE'))
                  OR (p.code LIKE 'support.%' AND mr.department_code IN ('SUPPORT','ALL','ADMIN'))
                  OR (p.code LIKE 'quality.%' AND mr.department_code IN ('QUALITY','FISCAL','ACCOUNTING','PAYROLL','CORPORATE','ALL','ADMIN'))
                  OR (p.code LIKE 'expansion.%' AND mr.department_code IN ('EXPANSION','FINANCE','ACCOUNTING','ALL','ADMIN'))
                  OR (p.code LIKE 'portfolio.%' AND mr.department_code IN ('EXPANSION','FINANCE','ACCOUNTING','ALL','ADMIN'))
                  OR ((p.code LIKE 'workflow.%' OR p.code IN ('documents.read','documents.write','documents.download')) AND mr.department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE')))) AS granted,
           (SELECT count(*)::int FROM unnest($5::text[]) AS required(code)
             WHERE saas.has_feature(required.code)) AS included
           FROM core.tenant_memberships m
           JOIN core.tenants t ON t.id = m.tenant_id
           JOIN core.users u ON u.id=m.user_id AND u.status='active'
          WHERE m.tenant_id = $1
            AND m.user_id = $2
            AND m.status = 'active'
            AND core.has_active_tenant_membership(m.tenant_id)
            AND t.status = 'active'
            AND t.deployment_mode = $3
          LIMIT 1`,
        [tenantId, userId, env.ORBE_DEPLOYMENT_MODE, permissions, features]
      );

      if (membership.rowCount !== 1) {
        throw new ForbiddenException('The authenticated user is not an active member of this tenant.');
      }

      if (membership.rows[0]?.granted !== permissions.length)
        throw new ForbiddenException('O perfil não permite esta operação.');
      if (membership.rows[0]?.included !== features.length)
        throw new ForbiddenException('O plano não inclui este recurso.');
      return work();
    });
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = []
  ): Promise<QueryResult<T>> {
    const context = this.context.getStore();
    if (!context || context.closing) {
      throw new InternalServerErrorException('Tenant database query attempted outside a scoped transaction.');
    }
    // A pg client has one protocol stream. Serialize only calls sharing this transaction.
    const request = context.pending.then(async () => {
      const start = performance.now();
      try { return await context.client.query<T>(text, values); }
      finally {
        const time = performance.now() - start;
        if (time >= SLOW_SQL_MS) collector.add('sql', statementName(text), time);
      }
    });
    context.pending = request.then(() => undefined, () => undefined);
    return request;
  }

  currentTenantId(): string {
    const tenantId = this.context.getStore()?.tenantId;
    if (!tenantId) {
      throw new InternalServerErrorException('No tenant context is active for this request.');
    }
    return tenantId;
  }

  private async withTransaction<T>(
    identity: { userId: string; tenantId?: string },
    work: () => Promise<T>
  ): Promise<T> {
    const client = await this.pool.connect();
    let transactionOpen = false;
    let disconnected = false;
    const lost = () => { disconnected = true; };
    client.on('error', lost);

    try {
      await client.query('BEGIN');
      transactionOpen = true;
      // Use the same clock as core.request_context_is_valid, including after host sleep.
      const { rows: [stamp] } = await client.query<{ issued: string }>(
        'SELECT floor(extract(epoch FROM transaction_timestamp()))::bigint::text AS issued'
      );
      if (!stamp) throw new InternalServerErrorException('Horário da transação indisponível.');
      const issuedAt = stamp.issued;
      const signedContext = signRequestContext(identity.userId, identity.tenantId, issuedAt, env.ORBE_CONTEXT_HMAC_SECRET);
      await client.query(
        `SELECT
           set_config('app.user_id', $1, true),
           set_config('app.tenant_id', $2, true),
           set_config('app.context_issued_at', $3, true),
           set_config('app.context_signature', $4, true)`,
        [signedContext.userId, signedContext.tenantId, signedContext.issuedAt, signedContext.signature]
      );

      const scope: TenantDatabaseContext = {
        client, ...identity, pending: Promise.resolve(), closing: false
      };
      const result = await this.context.run(scope, work).finally(async () => {
        // Promise.all may reject while other queries are still in flight.
        scope.closing = true;
        await scope.pending;
      });

      await client.query('COMMIT');
      transactionOpen = false;
      return result;
    } catch (error) {
      if (transactionOpen) {
        await client.query('ROLLBACK').catch(() => { disconnected = true; });
      }
      throw error;
    } finally {
      client.off('error', lost);
      client.release(disconnected);
    }
  }
}
