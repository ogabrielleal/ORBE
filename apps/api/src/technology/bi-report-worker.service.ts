import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { env } from '../config/env.js';
import { buildReportPayload, isBuiltinReportCode, retryDelaySeconds } from './bi-report.rules.js';

interface ClaimedJob {
  id: string;
  payload: { reportRunId?: string };
  attempts: number;
  max_attempts: number;
}

@Injectable()
export class BiReportWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BiReportWorkerService.name);
  private readonly workerId = `orbe-bi-${process.pid}`;
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(private readonly db: TenantDatabaseService) {}

  onModuleInit() {
    if (!['worker', 'all'].includes(env.ORBE_PROCESS_ROLE) || !env.ORBE_AUTOMATION_USER_ID) return;
    this.timer = setInterval(() => void this.tick().catch(error => this.logger.error('BI worker tick failed', error instanceof Error ? error.stack : undefined)), 5000);
    this.timer.unref?.();
    void this.tick().catch(error => this.logger.error('BI worker initial tick failed', error instanceof Error ? error.stack : undefined));
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.busy || !env.ORBE_AUTOMATION_USER_ID) return;
    this.busy = true;
    try {
      await this.db.withUserContext(env.ORBE_AUTOMATION_USER_ID, async () => {
        const admin = await this.db.query<{ allowed: boolean }>('SELECT core.is_platform_admin() AS allowed');
        if (!admin.rows[0]?.allowed) throw new Error('BI worker identity is not an active platform administrator.');
        const claimed = await this.db.query<ClaimedJob>(`
          WITH candidate AS (
            SELECT id FROM jobs.queue
             WHERE queue_name='bi' AND job_type='bi.report.generate'
               AND status IN ('queued','retry') AND available_at<=now()
               AND attempts<max_attempts
               AND (locked_at IS NULL OR locked_at<now()-interval '10 minutes')
             ORDER BY available_at,created_at
             FOR UPDATE SKIP LOCKED LIMIT 1
          )
          UPDATE jobs.queue j
             SET status='running',attempts=j.attempts+1,locked_at=now(),locked_by=$1,last_error=NULL
            FROM candidate c WHERE j.id=c.id
          RETURNING j.id,j.payload,j.attempts,j.max_attempts`, [this.workerId]);
        if (!claimed.rows[0]) return;
        await this.processJob(claimed.rows[0]);
      });
    } finally {
      this.busy = false;
    }
  }

  private async processJob(job: ClaimedJob) {
    const reportRunId = job.payload?.reportRunId;
    try {
      // A failed statement undoes only the report. The attempt and its error are still recorded below.
      await this.db.savepoint(() => this.generate(job, reportRunId));
    } catch (error) {
      await this.recordFailure(job, reportRunId, error);
    }
  }

  private async generate(job: ClaimedJob, reportRunId: unknown) {
    if (typeof reportRunId !== 'string') throw new Error('BI job payload does not contain reportRunId.');
    const run = await this.db.query<any>(`
      SELECT rr.id,rr.status,rr.parameters,rd.code
        FROM bi.report_runs rr JOIN bi.report_definitions rd ON rd.id=rr.report_id
       WHERE rr.id=$1 FOR UPDATE`, [reportRunId]);
    if (!run.rowCount) throw new Error('BI report run does not exist.');
    if (run.rows[0].status === 'succeeded') {
      await this.db.query(`UPDATE jobs.queue SET status='succeeded',completed_at=now(),locked_at=NULL,locked_by=NULL WHERE id=$1`, [job.id]);
      return;
    }
    if (!isBuiltinReportCode(run.rows[0].code)) throw new Error(`Unsupported BI report code: ${run.rows[0].code}`);
    await this.db.query(`UPDATE bi.report_runs SET status='running',started_at=COALESCE(started_at,now()),error_summary=NULL WHERE id=$1`, [reportRunId]);

    let data: unknown = {};
    switch (run.rows[0].code) {
      case 'orbe.platform.summary': {
        const result = await this.db.query(`SELECT bi.platform_operational_summary() AS summary`);
        data = result.rows[0]?.summary ?? {};
        break;
      }
      case 'orbe.partners.overview': {
        const result = await this.db.query(`
          SELECT status,deployment_mode AS "deploymentMode",count(*)::int AS total
            FROM core.tenants GROUP BY status,deployment_mode ORDER BY status,deployment_mode`);
        data = { groups: result.rows };
        break;
      }
      case 'orbe.queues.health': {
        const result = await this.db.query(`
          SELECT
            (SELECT jsonb_object_agg(status,total) FROM (SELECT status,count(*)::int total FROM jobs.queue GROUP BY status) q) AS jobs,
            (SELECT jsonb_object_agg(status,total) FROM (SELECT status,count(*)::int total FROM integration.runs GROUP BY status) i) AS integrations,
            (SELECT jsonb_object_agg(status,total) FROM (SELECT status,count(*)::int total FROM notifications.deliveries GROUP BY status) n) AS notifications,
            (SELECT jsonb_object_agg(status,total) FROM (SELECT status,count(*)::int total FROM bi.report_runs GROUP BY status) b) AS reports`);
        data = result.rows[0] ?? {};
        break;
      }
    }

    const payload = buildReportPayload(run.rows[0].code, data, new Date().toISOString());
    const serialized = JSON.stringify(payload);
    const hash = createHash('sha256').update(serialized).digest('hex');
    await this.db.query(`
      UPDATE bi.report_runs
         SET status='succeeded',output_payload=$2::jsonb,output_sha256=$3,output_format='json',
             generated_at=now(),row_count=$4,finished_at=now(),error_summary=NULL
       WHERE id=$1`, [reportRunId, serialized, hash, Array.isArray(data) ? data.length : 1]);
    await this.db.query(`UPDATE jobs.queue SET status='succeeded',completed_at=now(),locked_at=NULL,locked_by=NULL WHERE id=$1`, [job.id]);
  }

  private async recordFailure(job: ClaimedJob, reportRunId: unknown, error: unknown) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : 'Unknown BI report error';
    const dead = job.attempts >= job.max_attempts;
    const delay = retryDelaySeconds(job.attempts);
    if (typeof reportRunId === 'string') {
      await this.db.query(`
        UPDATE bi.report_runs SET status=$2,error_summary=$3,finished_at=CASE WHEN $2='failed' THEN now() ELSE NULL END
         WHERE id=$1 AND status<>'succeeded'`, [reportRunId, dead ? 'failed' : 'queued', message]);
    }
    await this.db.query(`
      UPDATE jobs.queue SET status=$2,last_error=$3,locked_at=NULL,locked_by=NULL,
        available_at=CASE WHEN $2='retry' THEN now()+make_interval(secs=>$4) ELSE available_at END,
        completed_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END
       WHERE id=$1`, [job.id, dead ? 'dead_letter' : 'retry', message, delay]);
    this.logger.error(`BI report ${reportRunId} ${dead ? 'moved to dead-letter' : 'scheduled for retry'}: ${message}`);
  }
}
