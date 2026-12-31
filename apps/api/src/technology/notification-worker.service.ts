import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { env } from '../config/env.js';
import { builtInMail } from './mail-templates.js';

interface Delivery { id: string; event_id: string; channel: 'email' | 'in_app'; attempts: number }
interface Message { to: string; subject: string; html: string }
interface NotificationEvent { event_type: string; template_code: string | null; payload: Record<string, unknown> | null; email: string | null }
const BATCH = 25, MAX_ATTEMPTS = 8;
const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => escapes[char]!);

export function renderTemplate(source: string, payload: Record<string, unknown>, escape: (value: string) => string = value => value) {
  return source.replace(/{{\s*([a-zA-Z0-9_.]+)\s*}}/g, (_match, key: string) => {
    const value = key.split('.').reduce<unknown>((v, k) => v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined, payload);
    return value == null ? '' : escape(String(value).slice(0, 4000));
  });
}

@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private transport?: Transporter;
  private readonly workerId = `orbe-notify-${process.pid}`;
  constructor(private readonly db: TenantDatabaseService) {}

  onModuleInit() {
    if (!['worker','all'].includes(env.ORBE_PROCESS_ROLE) || !env.ORBE_AUTOMATION_USER_ID) return;
    const run = () => void this.tick().catch(error => console.error('[ORBE notification worker]', error));
    this.timer = setInterval(run, 5000);
    this.timer.unref?.();
    run();
  }
  onModuleDestroy() { clearInterval(this.timer); this.transport?.close(); }

  /** Each delivery has its own short transactions, and the email leaves outside them:
   * a failure in one delivery can no longer undo the record of the ones already sent. */
  private async tick() {
    const user = env.ORBE_AUTOMATION_USER_ID;
    if (this.busy || !user) return;
    this.busy = true;
    try {
      for (let count = 0; count < BATCH; count++) {
        const delivery = await this.claim(user);
        if (!delivery) return;
        await this.deliver(user, delivery);
      }
    } finally { this.busy = false; }
  }

  private claim(user: string) {
    return this.db.withUserContext(user, async () => {
      const admin = await this.db.query<{ allowed: boolean }>('SELECT core.is_platform_admin() AS allowed');
      if (!admin.rows[0]?.allowed) throw new Error('Configured automation identity is not a platform administrator.');
      // A delivery still in 'sending' after five minutes belongs to a process that stopped.
      return (await this.db.query<Delivery>(`
        WITH pick AS (
          SELECT d.id FROM notifications.deliveries d
          WHERE d.channel IN ('email','in_app') AND (
            (d.status IN ('queued','failed') AND d.attempts<$2 AND (d.next_retry_at IS NULL OR d.next_retry_at<=now())
              AND (d.locked_at IS NULL OR d.locked_at<now()-interval '5 minutes'))
            OR (d.status='sending' AND d.locked_at<now()-interval '5 minutes'))
          ORDER BY d.created_at FOR UPDATE SKIP LOCKED LIMIT 1
        )
        UPDATE notifications.deliveries d SET status='sending',locked_at=now(),locked_by=$1,
          attempts=d.attempts+1,last_attempt_at=now()
        FROM pick WHERE d.id=pick.id
        RETURNING d.id,d.event_id,d.channel,d.attempts`, [this.workerId, MAX_ATTEMPTS])).rows[0];
    });
  }

  private async deliver(user: string, delivery: Delivery) {
    let messageId: string | null = null;
    try {
      const message = await this.db.withUserContext(user, () => this.prepare(delivery));
      if (message) messageId = (await this.mailer().sendMail({ from: env.ORBE_SMTP_FROM, ...message })).messageId;
    } catch (error) {
      await this.db.withUserContext(user, () => this.recordFailure(delivery, error));
      return;
    }
    await this.db.withUserContext(user, () => this.recordSuccess(delivery, messageId));
  }

  /** The message to send, or null when the notification only appears inside the ERP. */
  private async prepare(delivery: Delivery): Promise<Message | null> {
    const event = (await this.db.query<NotificationEvent>(`SELECT e.event_type,e.template_code,e.payload,u.email
      FROM notifications.events e JOIN core.users u ON u.id=e.recipient_user_id WHERE e.id=$1`, [delivery.event_id])).rows[0];
    if (!event) throw new Error('Notification recipient not found.');
    if (delivery.channel === 'in_app') return null;
    if (!env.ORBE_SMTP_HOST || !env.ORBE_SMTP_FROM || !event.email) throw new Error('SMTP or recipient email is not configured.');
    const template = event.template_code ? (await this.db.query<{ subject_template: string | null; body_template: string | null }>(
      `SELECT subject_template,body_template FROM notifications.templates WHERE code=$1 AND channel='email' AND active=true`, [event.template_code])).rows[0] : undefined;
    const payload = event.payload ?? {}, standard = builtInMail[event.template_code ?? ''], subject = template?.subject_template ?? standard?.subject, body = template?.body_template ?? standard?.body;
    return {
      to: event.email,
      subject: subject ? renderTemplate(subject, payload) : `ORBE: ${event.event_type}`,
      html: body ? renderTemplate(body, payload, escapeHtml) : '<p>Você possui uma nova notificação no ORBE.</p>'
    };
  }

  private mailer() {
    return this.transport ??= nodemailer.createTransport({
      host: env.ORBE_SMTP_HOST, port: env.ORBE_SMTP_PORT, secure: env.ORBE_SMTP_SECURE === 'true',
      connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 60_000,
      auth: env.ORBE_SMTP_USER ? { user: env.ORBE_SMTP_USER, pass: env.ORBE_SMTP_PASSWORD ?? '' } : undefined
    });
  }

  private async recordSuccess(delivery: Delivery, messageId: string | null) {
    await this.db.query(`UPDATE notifications.deliveries SET status='sent',provider_message_id=COALESCE($2,provider_message_id),sent_at=now(),
      finished_at=now(),locked_at=NULL,locked_by=NULL,error_summary=NULL WHERE id=$1`, [delivery.id, messageId]);
    await this.db.query(`UPDATE notifications.events SET status='sent' WHERE id=$1 AND (status IN ('queued','processing')
      OR (status='partially_failed' AND NOT EXISTS(SELECT 1 FROM notifications.deliveries d WHERE d.event_id=$1 AND d.status<>'sent')))`, [delivery.event_id]);
  }

  private async recordFailure(delivery: Delivery, error: unknown) {
    const message = error instanceof Error ? error.message.slice(0, 1000) : 'Unknown delivery error';
    await this.db.query(`UPDATE notifications.deliveries SET status=$2,error_summary=$3,locked_at=NULL,locked_by=NULL,
      next_retry_at=CASE WHEN $2='failed' THEN now()+make_interval(secs=>LEAST(3600,power(2,attempts)::int*15)) ELSE NULL END,
      finished_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END WHERE id=$1`,
      [delivery.id, delivery.attempts >= MAX_ATTEMPTS ? 'dead_letter' : 'failed', message]);
    await this.db.query(`UPDATE notifications.events SET status='partially_failed' WHERE id=$1 AND status<>'read'`, [delivery.event_id]);
  }
}
