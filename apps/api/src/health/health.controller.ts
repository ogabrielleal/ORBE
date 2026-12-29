import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../database/database.constants.js';
import { Public } from '../common/decorators/public.decorator.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}
  @Get()
  @Public()
  @SkipTenant('public')
  getHealth() {
    return {
      status: 'ok',
      service: 'orbe-erp-api',
      timestamp: new Date().toISOString()
    };
  }

  @Get('ready')
  @Public()
  @SkipTenant('public')
  async getReadiness() {
    try {
      await this.pool.query('SELECT 1');
      return { status: 'ready', service: 'orbe-erp-api', database: 'ok', timestamp: new Date().toISOString() };
    } catch {
      throw new ServiceUnavailableException({ status: 'not_ready', service: 'orbe-erp-api', database: 'unavailable' });
    }
  }
}
