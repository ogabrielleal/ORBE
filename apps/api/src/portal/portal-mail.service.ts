import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { corsOrigins, env } from '../config/env.js';
import { builtInMail } from '../technology/mail-templates.js';
import { renderTemplate } from '../technology/notification-worker.service.js';
import { PortalService, type Sector, sectors } from './portal.service.js';

export type MailMode = 'off' | 'soon' | 'daily';
export type Audience = 'clients' | 'team';
/** Who receives, about what, and where the link leads. The conditions use n (notice) and are read by the automation user. */
const channels = {
  clients: {
    event: 'PORTAL_DIGEST', path: '/portal', mode: 'mode', since: 'updated_at',
    news: (count: number) => count === 1 ? 'Há 1 aviso novo' : `Há ${count} avisos novos`,
    who: `n.notification_type IN ('PORTAL_FILE','PORTAL_REQUEST') AND EXISTS(SELECT 1 FROM portal.access a WHERE a.tenant_id=n.tenant_id AND a.user_id=n.recipient_user_id AND a.revoked_at IS NULL)`
  },
  // Only what still waits for the office: a request already in analysis or decided does not call anybody.
  team: {
    event: 'PORTAL_TEAM_DIGEST', path: '/atendimento', mode: 'team_mode', since: 'team_updated_at',
    news: (count: number) => count === 1 ? 'Há 1 solicitação de cliente esperando' : `Há ${count} solicitações de clientes esperando`,
    who: `EXISTS(SELECT 1 FROM portal.requests q WHERE q.tenant_id=n.tenant_id AND q.id::text=n.entity_id::text AND q.created_by<>n.recipient_user_id
        AND (n.notification_type='PORTAL_REQUEST' AND q.status='sent' OR n.notification_type='PORTAL_MESSAGE' AND q.status IN ('sent','review','information'))
        AND NOT EXISTS(SELECT 1 FROM portal.mail_sectors c WHERE c.tenant_id=n.tenant_id AND c.user_id=n.recipient_user_id AND NOT q.sector=ANY(c.sectors)))
      AND EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.role_permissions rp ON rp.role_id=mr.role_id JOIN core.permissions p ON p.id=rp.permission_id WHERE mr.tenant_id=n.tenant_id AND mr.user_id=n.recipient_user_id AND mr.department_code IN ('ALL','ADMIN') AND p.code='portal.client.manage')`
  }
} as const;

/** E-mail that calls the client back to the portal, or the team to a request. Nothing enters the queue while the office keeps it off or there is no mail server. */
@Injectable()
export class PortalMailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PortalMailService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly portal: PortalService) {}
  private get db() { return this.portal.db; }
  private get ready() { return Boolean(env.ORBE_SMTP_HOST && env.ORBE_SMTP_FROM); }

  onModuleInit() {
    const user = env.ORBE_AUTOMATION_USER_ID;
    if (!['worker', 'all'].includes(env.ORBE_PROCESS_ROLE) || !user) return;
    this.timer = setInterval(() => void this.automatic(user), 10 * 60_000); this.timer.unref();
    void this.automatic(user);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async automatic(user: string, now = new Date()) {
    if (this.running || !this.ready) return;
    this.running = true;
    try {
      const tenants = await this.db.withUserContext(user, async () => (await this.db.query<{id: string}>(`SELECT m.tenant_id AS id FROM core.tenant_memberships m JOIN core.tenants t ON t.id=m.tenant_id
        WHERE m.user_id=$1 AND m.status='active' AND t.status='active' AND t.deployment_mode=$2`, [user, env.ORBE_DEPLOYMENT_MODE])).rows);
      for (const {id} of tenants) await this.db.withTenantContext(user, id, () => this.queue(now)).catch(error => this.logger.error(`Avisos por e-mail falharam em um escritório: ${error instanceof Error ? error.message : 'falha'}`));
    } catch (error) { this.logger.error('Avisos por e-mail falharam.', error instanceof Error ? error.stack : undefined); }
    finally { this.running = false; }
  }

  /** One message per person, with everything unread. Two processes never prepare the same one: the lock covers the check and the record. */
  async queue(now: Date) {
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`${this.portal.tenant}:portal-mail`]);
    return {clients: await this.prepare('clients', now), team: await this.prepare('team', now)};
  }
  private async prepare(audience: Audience, now: Date) {
    const tenant = this.portal.tenant, {event, who, mode, since} = channels[audience];
    const settings = (await this.db.query<{mode: MailMode; office: string}>(`SELECT s.${mode} AS mode,coalesce(nullif(t.trade_name,''),t.legal_name) AS office FROM portal.mail_settings s JOIN core.tenants t ON t.id=s.tenant_id
      WHERE s.tenant_id=$1 AND s.${mode}<>'off' AND saas.has_feature('portal.access')`, [tenant])).rows[0];
    if (!settings) return 0;
    const hour = Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23'}).format(now));
    if (settings.mode === 'daily' && hour < 8) return 0;
    // Turning it on does not send the past, and an old notice is not worth an e-mail any more.
    const people = (await this.db.query<{user: string; ids: string[]; subjects: number}>(`SELECT n.recipient_user_id AS "user",array_agg(n.id) AS ids,count(DISTINCT n.entity_id)::int AS subjects FROM ops.portal_notifications n
      JOIN core.tenant_memberships m ON m.tenant_id=n.tenant_id AND m.user_id=n.recipient_user_id AND m.status='active'
      JOIN portal.mail_settings s ON s.tenant_id=n.tenant_id
      WHERE n.tenant_id=$1 AND n.read_at IS NULL AND n.emailed_at IS NULL AND n.created_at>=greatest(s.${since},$2::timestamptz-interval '3 days') AND ${who}
        AND NOT EXISTS(SELECT 1 FROM notifications.preferences p WHERE p.user_id=n.recipient_user_id AND p.channel='email' AND p.event_type=$3 AND NOT p.enabled)
        AND NOT EXISTS(SELECT 1 FROM notifications.events e WHERE e.tenant_id=n.tenant_id AND e.recipient_user_id=n.recipient_user_id AND e.event_type=$3
          AND CASE WHEN $4='daily' THEN (e.created_at AT TIME ZONE 'America/Sao_Paulo')::date>=($2::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date ELSE e.created_at>$2::timestamptz-interval '1 hour' END)
      GROUP BY n.recipient_user_id LIMIT 500`, [tenant, now.toISOString(), event, settings.mode])).rows;
    for (const {user, ids, subjects} of people) {
      const id = (await this.db.query<{id: string}>(`INSERT INTO notifications.events(tenant_id,recipient_user_id,event_type,template_code,payload,idempotency_key,created_at) VALUES($1,$2,$3,$3,$4::jsonb,$5,$6) RETURNING id`,
        [tenant, user, event, JSON.stringify(this.content(audience, settings.office, subjects)), `${event}:${tenant}:${user}:${now.getTime()}`, now.toISOString()])).rows[0]!.id;
      await this.db.query(`INSERT INTO notifications.deliveries(event_id,channel) VALUES($1,'email')`, [id]);
      await this.db.query('UPDATE ops.portal_notifications SET emailed_at=$3 WHERE tenant_id=$1 AND id=ANY($2::uuid[])', [tenant, ids, now.toISOString()]);
    }
    return people.length;
  }
  private content(audience: Audience, office: string, count: number) { return {news: channels[audience].news(count), office, link: corsOrigins[0] + channels[audience].path}; }

  async settings(user: string) {
    const row = (await this.db.query<{office: string; clients: MailMode; team: MailMode}>(`SELECT coalesce(nullif(t.trade_name,''),t.legal_name) AS office,coalesce(s.mode,'off') AS clients,coalesce(s.team_mode,'off') AS team FROM core.tenants t LEFT JOIN portal.mail_settings s ON s.tenant_id=t.id WHERE t.id=$1`, [this.portal.tenant])).rows[0]!;
    const show = (audience: Audience) => {
      const {subject, body} = builtInMail[channels[audience].event]!;
      return {mode: row[audience], preview: {subject, text: renderTemplate(body, this.content(audience, row.office, 2)).replace(/<\/p>/g, '\n').replace(/<[^>]+>/g, '').trim()}};
    };
    return {ready: this.ready, clients: show('clients'), team: show('team'), mine: (await this.preference(user, 'team')).enabled, people: await this.people(user)};
  }
  /** Who attends the portal and the sectors each one is told about. */
  private async people(user: string) {
    return (await this.db.query<{id: string; name: string; sectors: Sector[]; receives: boolean; you: boolean}>(`SELECT user_id AS id,name,coalesce(sectors,$1::text[]) AS sectors,receives,user_id=$2 AS you FROM core.portal_team() ORDER BY name,user_id`, [sectors, user])).rows;
  }
  async setSectors(user: string, person: string, chosen: Sector[]) {
    if (!(await this.people(user)).some(p => p.id === person)) throw new NotFoundException('Esta pessoa não atende o portal.');
    const list = sectors.filter(s => chosen.includes(s));
    // Every sector is the same as no choice, so a sector created later is included.
    if (list.length === sectors.length) await this.db.query('DELETE FROM portal.mail_sectors WHERE tenant_id=$1 AND user_id=$2', [this.portal.tenant, person]);
    else await this.db.query(`INSERT INTO portal.mail_sectors(tenant_id,user_id,sectors,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,user_id) DO UPDATE SET sectors=excluded.sectors,updated_by=excluded.updated_by,updated_at=now()`, [this.portal.tenant, person, list, user]);
    await this.portal.audit('portal.mail.sectors', 'portal_mail', person, {sectors: list});
    return this.settings(user);
  }
  async setMode(user: string, audience: Audience, value: MailMode) {
    const {mode, since} = channels[audience];
    // The date only moves when it is turned on, so changing the frequency does not lose what is waiting.
    await this.db.query(`INSERT INTO portal.mail_settings AS s(tenant_id,${mode},updated_by) VALUES($1,$2,$3) ON CONFLICT(tenant_id) DO UPDATE SET ${mode}=excluded.${mode},updated_by=excluded.updated_by,
      ${since}=CASE WHEN s.${mode}='off' THEN now() ELSE s.${since} END`, [this.portal.tenant, value, user]);
    await this.portal.audit('portal.mail.changed', 'portal_mail', this.portal.tenant, {audience, mode: value});
    return this.settings(user);
  }
  /** Choice of the person, valid in every office where the person has access. */
  async preference(user: string, audience: Audience) {
    return {enabled: (await this.db.query<{enabled: boolean}>(`SELECT enabled FROM notifications.preferences WHERE user_id=$1 AND channel='email' AND event_type=$2`, [user, channels[audience].event])).rows[0]?.enabled ?? true};
  }
  async setPreference(user: string, audience: Audience, enabled: boolean) {
    await this.db.query(`INSERT INTO notifications.preferences(user_id,channel,event_type,enabled) VALUES($1,'email',$2,$3) ON CONFLICT(user_id,channel,event_type) DO UPDATE SET enabled=excluded.enabled,updated_at=now()`, [user, channels[audience].event, enabled]);
    return {enabled};
  }
}
