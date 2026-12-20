import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { env } from '../config/env.js';

@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private readonly workerId = `orbe-notify-${process.pid}`;
  constructor(private readonly db: TenantDatabaseService) {}
  onModuleInit() {
    if (!['worker','all'].includes(env.ORBE_PROCESS_ROLE) || !env.ORBE_AUTOMATION_USER_ID) return;
    this.timer = setInterval(() => void this.tick().catch(e => console.error('[ORBE notification worker]', e)), 5000);
    this.timer.unref?.();
    void this.tick().catch(e => console.error('[ORBE notification worker]', e));
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  private render(source: string, payload: Record<string, unknown>) {
    return source.replace(/{{\s*([a-zA-Z0-9_.]+)\s*}}/g, (_m, key: string) => {
      const value = key.split('.').reduce<any>((v, k) => v && typeof v === 'object' ? v[k] : undefined, payload);
      return value == null ? '' : String(value).slice(0, 4000);
    });
  }
  private async tick() {
    if (this.busy || !env.ORBE_AUTOMATION_USER_ID) return;
    this.busy = true;
    try {
      await this.db.withUserContext(env.ORBE_AUTOMATION_USER_ID, async () => {
        const admin = await this.db.query(`SELECT core.is_platform_admin() AS allowed`);
        if (!admin.rows[0]?.allowed) throw new Error('Configured automation identity is not a platform administrator.');
        const claimed = await this.db.query<any>(`
          WITH pick AS (
            SELECT d.id FROM notifications.deliveries d
            WHERE d.status IN ('queued','failed') AND (d.next_retry_at IS NULL OR d.next_retry_at<=now())
              AND d.attempts<8 AND d.channel IN ('email','in_app')
              AND (d.locked_at IS NULL OR d.locked_at<now()-interval '5 minutes')
            ORDER BY d.created_at FOR UPDATE SKIP LOCKED LIMIT 25
          )
          UPDATE notifications.deliveries d SET status='sending',locked_at=now(),locked_by=$1,
            attempts=d.attempts+1,last_attempt_at=now()
          FROM pick WHERE d.id=pick.id
          RETURNING d.id,d.event_id,d.channel,d.attempts`, [this.workerId]);
        for (const delivery of claimed.rows) {
          try {
            const event = await this.db.query<any>(`SELECT e.id,e.tenant_id,e.recipient_user_id,e.event_type,e.template_code,e.payload,
              u.email FROM notifications.events e JOIN core.users u ON u.id=e.recipient_user_id WHERE e.id=$1`, [delivery.event_id]);
            if (!event.rowCount) throw new Error('Notification recipient not found.');
            if (delivery.channel === 'in_app') {
              await this.db.query(`UPDATE notifications.deliveries SET status='sent',sent_at=now(),finished_at=now(),locked_at=NULL,locked_by=NULL WHERE id=$1`, [delivery.id]);
            } else {
              if (!env.ORBE_SMTP_HOST || !env.ORBE_SMTP_FROM || !event.rows[0].email) throw new Error('SMTP or recipient email is not configured.');
              const template = event.rows[0].template_code ? await this.db.query<any>(`SELECT subject_template,body_template FROM notifications.templates WHERE code=$1 AND channel='email' AND active=true`, [event.rows[0].template_code]) : { rows: [] };
              const payload = event.rows[0].payload ?? {};
              const subject = template.rows[0]?.subject_template ? this.render(template.rows[0].subject_template,payload) : `ORBE: ${event.rows[0].event_type}`;
              const html = template.rows[0]?.body_template ? this.render(template.rows[0].body_template,payload) : `<p>Você possui uma nova notificação no ORBE.</p>`;
              const transport = nodemailer.createTransport({ host: env.ORBE_SMTP_HOST, port: env.ORBE_SMTP_PORT, secure: env.ORBE_SMTP_SECURE === 'true', auth: env.ORBE_SMTP_USER ? { user: env.ORBE_SMTP_USER, pass: env.ORBE_SMTP_PASSWORD ?? '' } : undefined });
              const sent = await transport.sendMail({ from: env.ORBE_SMTP_FROM, to: event.rows[0].email, subject, html });
              await this.db.query(`UPDATE notifications.deliveries SET status='sent',provider_message_id=$2,sent_at=now(),finished_at=now(),locked_at=NULL,locked_by=NULL,error_summary=NULL WHERE id=$1`, [delivery.id,sent.messageId]);
            }
            await this.db.query(`UPDATE notifications.events SET status='sent' WHERE id=$1 AND status IN ('queued','processing')`, [delivery.event_id]);
          } catch (error) {
            const message = error instanceof Error ? error.message.slice(0,1000) : 'Unknown delivery error';
            const dead = delivery.attempts >= 8;
            await this.db.query(`UPDATE notifications.deliveries SET status=$2,error_summary=$3,locked_at=NULL,locked_by=NULL,
              next_retry_at=CASE WHEN $2='failed' THEN now()+make_interval(secs=>LEAST(3600,power(2,attempts)::int*15)) ELSE NULL END,
              finished_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END WHERE id=$1`, [delivery.id,dead?'dead_letter':'failed',message]);
            await this.db.query(`UPDATE notifications.events SET status='partially_failed' WHERE id=$1 AND status<>'read'`, [delivery.event_id]);
          }
        }
      });
    } finally { this.busy = false; }
  }
}
