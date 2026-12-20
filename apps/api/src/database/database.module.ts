import { Global, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { env } from '../config/env.js';
import { DATABASE_POOL } from './database.constants.js';
import { TenantDatabaseService } from './tenant-database.service.js';

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      useFactory: () => new Pool({
        connectionString: env.DATABASE_URL,
        max: 12,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        application_name: 'orbe-erp-api'
      })
    },
    TenantDatabaseService
  ],
  exports: [DATABASE_POOL, TenantDatabaseService]
})
export class DatabaseModule {}
