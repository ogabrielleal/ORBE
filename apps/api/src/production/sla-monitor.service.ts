import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { env } from '../config/env.js';

@Injectable()
export class SlaMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SlaMonitorService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly db: TenantDatabaseService) {}

  onModuleInit() {
    if (!['worker','all'].includes(env.ORBE_PROCESS_ROLE)) return;
    const userId = env.ORBE_AUTOMATION_USER_ID;
    if (!userId) {
      this.logger.warn('ORBE_AUTOMATION_USER_ID is not configured; scheduled SLA monitoring remains disabled.');
      return;
    }
    const timer = setInterval(() => void this.run(userId), 60_000);
    timer.unref();
    this.timer = timer;
    void this.run(userId);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async run(userId: string) {
    if (this.running) return;
    this.running = true;
    try {
      await this.db.withUserContext(userId, async () => {
        const admin = await this.db.query<{ allowed: boolean }>('SELECT core.is_platform_admin() AS allowed');
        if (!admin.rows[0]?.allowed) {
          this.logger.error('Configured SLA automation identity is not an active platform administrator.');
          return;
        }
        const result = await this.db.query<{ processed: number }>('SELECT ops.process_overdue_work_items()::int AS processed');
        const processed = result.rows[0]?.processed ?? 0;
        if (processed > 0) this.logger.warn(`SLA monitor processed ${processed} SLA event(s).`);
      });
    } catch (error) {
      this.logger.error('SLA monitor execution failed.', error instanceof Error ? error.stack : undefined);
    } finally {
      this.running = false;
    }
  }
}
