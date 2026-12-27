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

  async withTenantContext<T>(userId: string, tenantId: string, work: () => Promise<T>): Promise<T> {
    return this.withTransaction({ userId, tenantId }, async () => {
      const membership = await this.query<{ tenant_id: string }>(
        `SELECT m.tenant_id
           FROM core.tenant_memberships m
           JOIN core.tenants t ON t.id = m.tenant_id
          WHERE m.tenant_id = $1
            AND m.user_id = $2
            AND m.status = 'active'
            AND core.has_active_tenant_membership(m.tenant_id)
            AND t.status = 'active'
            AND t.deployment_mode = $3
          LIMIT 1`,
        [tenantId, userId, env.ORBE_DEPLOYMENT_MODE]
      );

      if (membership.rowCount !== 1) {
        throw new ForbiddenException('The authenticated user is not an active member of this tenant.');
      }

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
    const request = context.pending.then(() => context.client.query<T>(text, values));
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
        await client.query('ROLLBACK').catch(() => undefined);
      }
      throw error;
    } finally {
      client.off('error', lost);
      client.release(disconnected);
    }
  }
}
