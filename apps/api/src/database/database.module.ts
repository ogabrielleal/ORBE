import { Global, Logger, Module } from '@nestjs/common';
import pg, { Pool } from 'pg';
import { env } from '../config/env.js';
import { DATABASE_POOL } from './database.constants.js';
import { TenantDatabaseService } from './tenant-database.service.js';

// DATE represents a civil day. Converting it to a local midnight breaks
// competence checks and rule validity when the application expects YYYY-MM-DD.
const poolTypes = new pg.TypeOverrides();
poolTypes.setTypeParser(pg.types.builtins.DATE, 'text', value => value);

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      useFactory: () => {
        const pool = new Pool({
          connectionString: env.DATABASE_URL,
          types: poolTypes,
          max: 12,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 5_000,
          application_name: env.ORBE_PROCESS_ROLE === 'worker' ? 'orbe-erp-worker' : 'orbe-erp-api'
        });
        // pg removes a failed idle client. A new connection is acquired on the next cycle.
        pool.on('error', () => Logger.warn('Conexão ociosa encerrada pelo banco.', 'DatabasePool'));
        return pool;
      }
    },
    TenantDatabaseService
  ],
  exports: [DATABASE_POOL, TenantDatabaseService]
})
export class DatabaseModule {}
