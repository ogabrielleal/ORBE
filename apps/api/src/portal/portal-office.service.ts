import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { OfficialIntegrationsService } from '../official/official-integrations.service.js';
import { isDate } from './rules/common.js';
import { fileFields, month, parse, PortalService, sectors, today, uploadSchema, uuid, type Sector } from './portal.service.js';
import { PortalReportsService, reports, type ReportCode } from './portal-reports.service.js';

const date = z.string().refine(isDate, 'Data inválida.');
export const newsSchema = z.object({title: z.string().trim().min(3).max(140), body: z.string().trim().min(3).max(2000), url: z.string().url().startsWith('https://', 'Use um endereço https.').max(500).optional(), establishmentId: uuid.optional(),
  regime: z.string().regex(/^[A-Z_]{2,40}$/).optional(), sector: z.enum(sectors).default('GENERAL'), startsOn: date.optional(), endsOn: date}).strict();
export const eventSchema = z.object({title: z.string().trim().min(3).max(140), date, kind: z.enum(['EVENT', 'HOLIDAY', 'DEADLINE']), sector: z.enum(sectors).default('GENERAL'), establishmentId: uuid.optional(), notes: z.string().trim().max(1000).optional()}).strict();
const needs = z.enum(['none', 'read', 'approve', 'sign']);
export const publishSchema = uploadSchema.extend({dueOn: date.optional(), needs: needs.default('none'), publish: z.boolean().default(true)});
export const fileChangeSchema = z.object({title: fileFields.title, sector: z.enum(sectors).optional(), competence: month.nullable().optional(), kind: fileFields.kind.optional(), dueOn: date.nullable().optional(), needs: needs.optional(), publish: z.boolean().optional(), remove: z.literal(true).optional()}).strict();
export const benefitSchema = z.object({kind: z.enum(['TRANSPORT', 'MEAL', 'FOOD', 'HEALTH', 'DENTAL', 'LIFE', 'CHILDCARE', 'OTHER']), name: z.string().trim().min(2).max(120), amountCents: z.string().regex(/^\d{1,12}$/).nullable().default(null), discountBps: z.number().int().min(0).max(10000).nullable().default(null)}).strict();
export const ruleSchema = z.object({report: z.enum(['PAYROLL_SUMMARY', 'TAX_SUMMARY', 'TRIAL_BALANCE']), mode: z.enum(['off', 'review', 'automatic'])}).strict();
export const generateSchema = z.object({report: ruleSchema.shape.report, competence: month, establishmentId: uuid.optional(), publish: z.boolean().default(false)}).strict();

/** What the office does in the portal: notices, publications and settings. Approving a request is in the requests service. */
@Injectable()
export class PortalOfficeService {
  constructor(private readonly portal: PortalService, private readonly reporter: PortalReportsService, private readonly official: OfficialIntegrationsService) {}
  private get db() { return this.portal.db; }
  private get tenant() { return this.portal.tenant; }
  private async known(id?: string | null) { if (id) await this.portal.company(id); }

  async listNews() {
    return (await this.db.query(`SELECT n.id,n.title,n.body,n.url,n.sector,n.regime_code AS regime,n.starts_on::text AS "startsOn",n.ends_on::text AS "endsOn",coalesce(nullif(e.trade_name,''),e.legal_name) AS company FROM portal.news n
      LEFT JOIN core.establishments e ON e.tenant_id=n.tenant_id AND e.id=n.establishment_id WHERE n.tenant_id=$1 AND n.removed_at IS NULL ORDER BY n.starts_on DESC,n.created_at DESC LIMIT 200`, [this.tenant])).rows;
  }
  async createNews(user: string, input: z.output<typeof newsSchema>) {
    await this.known(input.establishmentId);
    const start = input.startsOn ?? today();
    if (input.endsOn < start) throw new BadRequestException('O fim deve ser depois do início.');
    const id = (await this.db.query<{id: string}>(`INSERT INTO portal.news(tenant_id,title,body,url,establishment_id,regime_code,sector,starts_on,ends_on,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [this.tenant, input.title, input.body, input.url ?? null, input.establishmentId ?? null, input.regime ?? null, input.sector, start, input.endsOn, user])).rows[0]!.id;
    await this.portal.audit('portal.news.created', 'portal_news', id);
    return {id};
  }
  async listEvents() {
    return (await this.db.query(`SELECT v.id,v.title,v.kind,v.sector,v.event_date::text AS date,v.notes,coalesce(nullif(e.trade_name,''),e.legal_name) AS company FROM portal.events v
      LEFT JOIN core.establishments e ON e.tenant_id=v.tenant_id AND e.id=v.establishment_id WHERE v.tenant_id=$1 AND v.removed_at IS NULL AND v.event_date>=$2::date-60 ORDER BY v.event_date LIMIT 500`, [this.tenant, today()])).rows;
  }
  async createEvent(user: string, input: z.output<typeof eventSchema>) {
    await this.known(input.establishmentId);
    const id = (await this.db.query<{id: string}>(`INSERT INTO portal.events(tenant_id,establishment_id,sector,kind,title,event_date,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [this.tenant, input.establishmentId ?? null, input.sector, input.kind, input.title, input.date, input.notes || null, user])).rows[0]!.id;
    await this.portal.audit('portal.event.created', 'portal_event', id);
    return {id};
  }
  async remove(table: 'news' | 'events', id: string) {
    if (!(await this.db.query(`UPDATE portal.${table} SET removed_at=now() WHERE tenant_id=$1 AND id=$2 AND removed_at IS NULL`, [this.tenant, parse(uuid, id)])).rowCount) throw new NotFoundException('Registro não encontrado.');
    await this.portal.audit(`portal.${table}.removed`, `portal_${table}`, id);
    return {removed: true};
  }

  async rules() {
    const saved = new Map((await this.db.query<{report: ReportCode; mode: string}>('SELECT report,mode FROM portal.publication_rules WHERE tenant_id=$1', [this.tenant])).rows.map(r => [r.report, r.mode]));
    return (Object.keys(reports) as ReportCode[]).map(report => ({report, label: reports[report].label, when: reports[report].when, mode: saved.get(report) ?? 'off'}));
  }
  async setRule(user: string, input: z.output<typeof ruleSchema>) {
    await this.db.query(`INSERT INTO portal.publication_rules(tenant_id,report,mode,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,report) DO UPDATE SET mode=excluded.mode,updated_by=excluded.updated_by,updated_at=now()`, [this.tenant, input.report, input.mode, user]);
    await this.portal.audit('portal.rule.changed', 'portal_rule', input.report, {mode: input.mode});
    return this.rules();
  }
  async generate(user: string, input: z.output<typeof generateSchema>) {
    await this.known(input.establishmentId);
    const sources = await this.reporter.sources(input.report, input), made: string[] = [];
    for (const source of sources) { const id = await this.reporter.publish(user, input.report, source, input.publish); if (id) made.push(id); }
    return {created: made.length, message: made.length ? `${made.length} ${made.length === 1 ? 'relatório criado' : 'relatórios criados'}.` : `Nada novo nesta competência. O relatório depende de ${reports[input.report].when}.`};
  }
  /** Files of every company. Waiting first: what is ready to review and the notes the clients sent. */
  async files() {
    return (await this.db.query(`SELECT f.id,f.document_id AS "documentId",f.establishment_id AS "establishmentId",coalesce(nullif(e.trade_name,''),e.legal_name) AS company,f.sector,f.competence,f.kind,f.title,f.direction,f.origin,f.due_on::text AS "dueOn",f.needs,f.warning,
        f.published_at AS "publishedAt",f.imported_at AS "importedAt",f.created_at AS "createdAt",d.media_type AS "mediaType",
        (SELECT count(DISTINCT a.user_id)::int FROM portal.file_actions a WHERE a.tenant_id=f.tenant_id AND a.file_id=f.id) AS viewers,
        (SELECT jsonb_build_object('action',a.action,'at',a.created_at,'by',a.signer_name,'note',a.note) FROM portal.file_actions a WHERE a.tenant_id=f.tenant_id AND a.file_id=f.id AND a.action<>'viewed' ORDER BY a.created_at DESC LIMIT 1) AS answer
      FROM portal.files f JOIN core.establishments e ON e.tenant_id=f.tenant_id AND e.id=f.establishment_id JOIN docs.documents d ON d.tenant_id=f.tenant_id AND d.id=f.document_id
      WHERE f.tenant_id=$1 AND f.removed_at IS NULL ORDER BY (f.published_at IS NULL AND f.imported_at IS NULL) DESC,f.created_at DESC LIMIT 1000`, [this.tenant])).rows;
  }
  async upload(user: string, companyId: string, input: z.output<typeof publishSchema>) {
    const {dueOn, needs: need, publish, ...file} = input, added = await this.portal.addFile(user, companyId, file, 'office');
    if (added.duplicate) throw new ConflictException('Este arquivo já está no portal desta empresa.');
    await this.db.query('UPDATE portal.files SET due_on=$3,needs=$4 WHERE tenant_id=$1 AND id=$2', [this.tenant, added.id, dueOn ?? null, need]);
    if (publish) await this.show(user, added.id);
    return added;
  }
  private async show(user: string, id: string) {
    const file = (await this.db.query<{establishmentId: string; sector: Sector; title: string}>(`UPDATE portal.files SET published_at=now(),published_by=$3 WHERE tenant_id=$1 AND id=$2 AND removed_at IS NULL AND published_at IS NULL RETURNING establishment_id AS "establishmentId",sector,title`, [this.tenant, id, user])).rows[0];
    if (!file) return;
    await this.portal.audit('portal.file.published', 'portal_file', id);
    await this.reporter.announce(file.establishmentId, file.sector, file.title, id);
  }
  async change(user: string, id: string, input: z.output<typeof fileChangeSchema>) {
    const file = (await this.db.query<{answered: boolean; origin: string}>(`SELECT origin,EXISTS(SELECT 1 FROM portal.file_actions a WHERE a.tenant_id=f.tenant_id AND a.file_id=f.id AND a.action IN ('approved','signed')) AS answered FROM portal.files f WHERE f.tenant_id=$1 AND f.id=$2 AND f.removed_at IS NULL FOR UPDATE`, [this.tenant, parse(uuid, id)])).rows[0];
    if (!file) throw new NotFoundException('Documento não encontrado.');
    if (file.answered && (input.remove || input.needs || input.publish === false)) throw new ConflictException('O cliente já aprovou ou assinou este documento. Ele não pode ser retirado nem mudar de tipo de resposta.');
    if (input.remove) {
      await this.db.query('UPDATE portal.files SET removed_at=now() WHERE tenant_id=$1 AND id=$2', [this.tenant, id]);
      await this.portal.audit('portal.file.removed', 'portal_file', id);
      return {removed: true};
    }
    const {publish, remove: _remove, ...fields} = input, columns = {title: 'title', sector: 'sector', competence: 'competence', kind: 'kind', dueOn: 'due_on', needs: 'needs'} as const;
    const changed = (Object.keys(columns) as (keyof typeof columns)[]).filter(k => fields[k] !== undefined);
    if (changed.length) {
      await this.db.query(`UPDATE portal.files SET ${changed.map((k, i) => `${columns[k]}=$${i + 3}`).join(',')} WHERE tenant_id=$1 AND id=$2`, [this.tenant, id, ...changed.map(k => fields[k])]);
      await this.portal.audit('portal.file.changed', 'portal_file', id, {fields: changed});
    }
    if (publish) await this.show(user, id);
    if (publish === false) { await this.db.query('UPDATE portal.files SET published_at=NULL,published_by=NULL WHERE tenant_id=$1 AND id=$2', [this.tenant, id]); await this.portal.audit('portal.file.hidden', 'portal_file', id); }
    return {changed: true};
  }
  /** Sends a note received from the client to the fiscal import, with the same checks of the fiscal department. */
  async importNote(user: string, id: string) {
    const file = (await this.db.query<{documentId: string; establishmentId: string; kind: string; importedAt: string | null}>(`SELECT document_id AS "documentId",establishment_id AS "establishmentId",kind,imported_at AS "importedAt" FROM portal.files WHERE tenant_id=$1 AND id=$2 AND sector='FISCAL' AND removed_at IS NULL FOR UPDATE`, [this.tenant, parse(uuid, id)])).rows[0];
    if (!file) throw new NotFoundException('Nota não encontrada.');
    if (file.importedAt) throw new ConflictException('Esta nota já foi importada.');
    if (!['NFE', 'NFCE', 'NFSE', 'CTE'].includes(file.kind)) throw new BadRequestException('Este arquivo não é uma nota fiscal. Eventos são conferidos em Fiscal.');
    const access = (await this.db.query<{ok: boolean}>(`SELECT core.has_tenant_permission($1,'fiscal.xml.import') AND saas.has_feature('department.fiscal') AS ok`, [this.tenant])).rows[0]!;
    if (!access.ok) throw new ForbiddenException('O seu perfil não permite importar notas no Fiscal.');
    const result = await this.official.importFiscalXml(user, {establishmentId: file.establishmentId, sourceDocumentId: file.documentId}) as Record<string, unknown>;
    await this.db.query('UPDATE portal.files SET imported_at=now() WHERE tenant_id=$1 AND id=$2', [this.tenant, id]);
    return {imported: true, status: result.status ?? null};
  }

  /** Every note of the company still waiting. One with a problem stays in the list, with the reason. */
  async importNotes(user: string, companyId: string) {
    await this.portal.company(companyId);
    const waiting = (await this.db.query<{id: string; title: string}>(`SELECT id,title FROM portal.files WHERE tenant_id=$1 AND establishment_id=$2 AND sector='FISCAL' AND origin='client' AND kind IN ('NFE','NFCE','NFSE','CTE') AND removed_at IS NULL AND imported_at IS NULL ORDER BY created_at,id LIMIT 201`, [this.tenant, companyId])).rows;
    let imported = 0; const failed: {name: string; text: string}[] = [];
    for (const note of waiting.slice(0, 200)) {
      try { await this.db.savepoint(() => this.importNote(user, note.id)); imported++; }
      catch (error) { if (!(error instanceof HttpException)) throw error; failed.push({name: note.title, text: error.message}); }
    }
    return {imported, failed, more: waiting.length > 200};
  }

  async settings(companyId: string) {
    const company = await this.portal.company(companyId);
    return {company: company.name, payrollDay: await this.portal.payrollDay(companyId), benefits: (await this.db.query(`SELECT id,kind,name,amount_cents::text AS "amountCents",discount_bps AS "discountBps",active FROM portal.benefits WHERE tenant_id=$1 AND establishment_id=$2 ORDER BY active DESC,kind,name`, [this.tenant, companyId])).rows};
  }
  async setPayrollDay(user: string, companyId: string, day: number) {
    await this.portal.company(companyId);
    await this.db.query(`INSERT INTO portal.settings(tenant_id,establishment_id,payroll_day,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,establishment_id) DO UPDATE SET payroll_day=excluded.payroll_day,updated_by=excluded.updated_by,updated_at=now()`, [this.tenant, companyId, day, user]);
    await this.portal.audit('portal.settings.changed', 'establishment', companyId, {payrollDay: day});
    return {payrollDay: day};
  }
  async addBenefit(user: string, companyId: string, input: z.output<typeof benefitSchema>) {
    await this.portal.company(companyId);
    const id = (await this.db.query<{id: string}>(`INSERT INTO portal.benefits(tenant_id,establishment_id,kind,name,amount_cents,discount_bps,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,establishment_id,name) DO NOTHING RETURNING id`,
      [this.tenant, companyId, input.kind, input.name, input.amountCents, input.discountBps, user])).rows[0]?.id;
    if (!id) throw new ConflictException('Já existe um benefício com esse nome nesta empresa.');
    await this.portal.audit('portal.benefit.created', 'portal_benefit', id);
    return {id};
  }
  async toggleBenefit(id: string, active: boolean) {
    if (!(await this.db.query('UPDATE portal.benefits SET active=$3 WHERE tenant_id=$1 AND id=$2', [this.tenant, parse(uuid, id), active])).rowCount) throw new NotFoundException('Benefício não encontrado.');
    await this.portal.audit('portal.benefit.changed', 'portal_benefit', id, {active});
    return {active};
  }
}
