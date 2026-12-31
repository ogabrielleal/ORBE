import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { PayrollPiiCryptoService } from '../engines/payroll/pii-crypto.service.js';
import { ProductionService } from '../production/production.service.js';
import { DOCUMENT_STORAGE } from '../production/storage/document-storage.factory.js';
import type { DocumentStoragePort } from '../production/storage/document-storage.port.js';
import { decodeText } from './table-file.js';
import { addDays, addMonths, isDate, nationalHolidays } from './rules/common.js';
import { classifyInvoice } from './rules/invoices.js';
import { openPeriods, vacationPeriods, type Taken } from './rules/vacation.js';
import { xmlFiles, ZipProblem } from './zip-file.js';

export const sectors = ['GENERAL', 'FISCAL', 'ACCOUNTING', 'PAYROLL', 'CORPORATE'] as const;
export type Sector = typeof sectors[number];
export type Company = {id: string; name: string; cnpj: string; city: string | null; state: string | null; regime: string; sectors: Sector[]; canWrite: boolean; owner: boolean};
export type Employee = {id: string; employerId: string; code: string; name: string; admission: string; status: string; salaryCents: string; category: string | null};
export const uuid = z.string().uuid();
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Competência inválida.');
export const fileFields = {sector: z.enum(sectors), competence: month.optional(), kind: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/), title: z.string().trim().min(1).max(180).optional()};
export const uploadSchema = z.object({fileName: z.string().min(1).max(180), mediaType: z.string().max(120), base64: z.string().min(1), ...fileFields}).strict();
export type Upload = z.output<typeof uploadSchema>;
export const zipSchema = z.object({fileName: z.string().min(1).max(180), base64: z.string().min(1).max(14_000_000)}).strict();
export const attachmentSchema = z.object({fileName: z.string().min(1).max(180), mediaType: z.string().max(120), base64: z.string().min(1), sector: z.enum(sectors)}).strict();
const profiles = {owner: sectors as readonly Sector[], hr: ['GENERAL', 'PAYROLL'], finance: ['GENERAL', 'FISCAL', 'ACCOUNTING'], viewer: sectors} as const;
export const inviteSchema = z.object({email: z.string().trim().max(254).email('E-mail inválido.'), name: z.string().trim().min(2).max(140), profile: z.enum(['owner', 'hr', 'finance', 'viewer']),
  sectors: z.array(z.enum(sectors)).min(1).max(5).optional()}).strict();
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0]!;
    throw new BadRequestException(`Confira os dados enviados${issue.path.length ? ' (' + issue.path.join('.') + ')' : ''}: ${issue.message}`);
  }
  return result.data;
}
/** Today in Brasília, where the deadlines of the portal are read. */
export const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Sao_Paulo'}).format(new Date());

@Injectable()
export class PortalService {
  constructor(readonly db: TenantDatabaseService, readonly pii: PayrollPiiCryptoService, private readonly production: ProductionService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStoragePort) {}
  get tenant() { return this.db.currentTenantId(); }
  async audit(action: string, type: string, id: string, details: Record<string, unknown> = {}) {
    await this.db.query('INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)',
      [this.tenant, action, type, id, JSON.stringify(details)]);
  }

  async context() {
    const {client, manage} = (await this.db.query<{client: boolean; manage: boolean}>(`SELECT core.portal_restricted() AS client,core.has_tenant_permission($1,'portal.client.manage') AS manage`, [this.tenant])).rows[0]!;
    const base = `e.id,coalesce(nullif(e.trade_name,''),e.legal_name) AS name,e.cnpj,e.municipality_code AS city,e.state,e.tax_regime_code AS regime`;
    const companies = (await this.db.query<Company>(client
      ? `SELECT ${base},s.sectors,s.write AS "canWrite",s.owner FROM core.establishments e JOIN (SELECT establishment_id,array_agg(DISTINCT sector) AS sectors,bool_or(can_write) AS write,bool_or(can_manage) AS owner
          FROM core.portal_scopes() GROUP BY establishment_id) s ON s.establishment_id=e.id WHERE e.tenant_id=$1 AND e.status='active' ORDER BY name`
      : `SELECT ${base},$2::text[] AS sectors,$3::boolean AS "canWrite",$3::boolean AS owner FROM core.establishments e WHERE e.tenant_id=$1 AND e.status='active' ORDER BY name`,
      client ? [this.tenant] : [this.tenant, sectors, manage])).rows;
    return {client, manage: !client && manage, companies};
  }
  /** The database already hides other companies. This check gives a clear answer and covers the staff, who see every company. */
  async company(id: string, sector?: Sector, write = false): Promise<Company & {client: boolean}> {
    parse(uuid, id);
    const {client, companies} = await this.context(), company = companies.find(c => c.id === id);
    if (!company) throw new NotFoundException('Empresa não encontrada ou não liberada para o seu acesso.');
    if (sector && !company.sectors.includes(sector)) throw new ForbiddenException('O seu acesso não inclui este setor.');
    if (write && !company.canWrite) throw new ForbiddenException('O seu acesso é só de consulta.');
    return {...company, client};
  }

  async employees(companyId: string, includeInactive = false): Promise<Employee[]> {
    const rows = (await this.db.query<Omit<Employee, 'name'> & {cipher: Buffer}>(`SELECT e.id,e.employer_id AS "employerId",e.employee_code AS code,e.full_name_ciphertext AS cipher,e.admission_date::text AS admission,e.status,
      e.monthly_salary_cents::text AS "salaryCents",e.category_code AS category FROM payroll.employees e JOIN payroll.employers p ON p.tenant_id=e.tenant_id AND p.id=e.employer_id
      WHERE e.tenant_id=$1 AND p.establishment_id=$2 AND p.status='active' AND ($3 OR e.status IN ('active','leave'))`, [this.tenant, companyId, includeInactive])).rows;
    return rows.map(({cipher, ...row}) => ({...row, name: this.pii.decrypt(cipher)})).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  async taken(employeeIds: string[]) {
    const rows = employeeIds.length ? (await this.db.query<{employeeId: string; type: string; startsOn: string; endsOn: string; days: number; status: string}>(`SELECT employee_id AS "employeeId",leave_type AS type,starts_on::text AS "startsOn",
      ends_on::text AS "endsOn",requested_days AS days,status FROM payroll.leave_periods WHERE tenant_id=$1 AND employee_id=ANY($2::uuid[]) AND status IN ('requested','approved')`, [this.tenant, employeeIds])).rows : [];
    const map = new Map<string, {vacations: Taken[]; leaves: {startsOn: string; endsOn: string; type: string}[]}>();
    for (const id of employeeIds) map.set(id, {vacations: [], leaves: []});
    for (const row of rows) { const item = map.get(row.employeeId)!; item.leaves.push(row); if (row.type === 'VACATION') item.vacations.push({startsOn: row.startsOn, days: row.days}); }
    return map;
  }
  async listEmployees(companyId: string) {
    const company = await this.company(companyId, 'PAYROLL'), list = await this.employees(companyId, true), taken = await this.taken(list.map(e => e.id)), day = today();
    await this.audit('portal.employees.viewed', 'establishment', company.id, {count: list.length});
    return list.map(({employerId: _employer, ...e}) => {
      const facts = taken.get(e.id)!, {list: open, unknown} = openPeriods(vacationPeriods(e.admission, day, facts.vacations), facts.vacations);
      return {...e, vacation: {days: open.reduce((sum, p) => sum + p.left, 0), limit: open[0]?.limit ?? null, from: open[0]?.from ?? null, firstOn: addMonths(e.admission, 12), historyUnknown: unknown},
        leave: facts.leaves.find(l => l.startsOn <= day && l.endsOn >= day) ?? null};
    });
  }
  async benefits(companyId: string) {
    await this.company(companyId, 'PAYROLL');
    return (await this.db.query(`SELECT id,kind,name,amount_cents::text AS "amountCents",discount_bps AS "discountBps",active FROM portal.benefits WHERE tenant_id=$1 AND establishment_id=$2 AND active ORDER BY kind,name`, [this.tenant, companyId])).rows;
  }
  /** Holidays of the city or state registered by the office. The national ones are fixed. */
  async holidays(companyId: string, from: string, to: string) {
    return new Map((await this.db.query<{date: string; title: string}>(`SELECT event_date::text AS date,title FROM portal.events WHERE tenant_id=$1 AND kind='HOLIDAY' AND removed_at IS NULL
      AND (establishment_id IS NULL OR establishment_id=$2) AND event_date BETWEEN $3 AND $4`, [this.tenant, companyId, from, to])).rows.map(r => [r.date, r.title]));
  }
  async payrollDay(companyId: string) {
    return (await this.db.query<{day: number}>('SELECT payroll_day AS day FROM portal.settings WHERE tenant_id=$1 AND establishment_id=$2', [this.tenant, companyId])).rows[0]?.day ?? 20;
  }

  async calendar(companyId: string, from: string, to: string) {
    if (!isDate(from) || !isDate(to) || to < from || addDays(from, 370) < to) throw new BadRequestException('Escolha um período de até um ano.');
    const company = await this.company(companyId), has = (s: Sector) => company.sectors.includes(s), items: {date: string; kind: string; sector: Sector; title: string; detail?: string; view?: string; id?: string}[] = [];
    for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) for (const [date, title] of nationalHolidays(year)) items.push({date, kind: 'HOLIDAY', sector: 'GENERAL', title});
    for (const row of (await this.db.query<{date: string; kind: string; sector: Sector; title: string; detail: string | null}>(`SELECT event_date::text AS date,kind,sector,title,notes AS detail FROM portal.events WHERE tenant_id=$1 AND removed_at IS NULL
      AND (establishment_id IS NULL OR establishment_id=$2) AND sector=ANY($5::text[]) AND event_date BETWEEN $3 AND $4`, [this.tenant, companyId, from, to, company.sectors])).rows) items.push({...row, detail: row.detail ?? undefined});
    for (const row of (await this.db.query<{date: string; sector: Sector; title: string; id: string}>(`SELECT due_on::text AS date,sector,title,id FROM portal.files WHERE tenant_id=$1 AND establishment_id=$2 AND removed_at IS NULL AND published_at IS NOT NULL
      AND sector=ANY($5::text[]) AND due_on BETWEEN $3 AND $4`, [this.tenant, companyId, from, to, company.sectors])).rows) items.push({...row, kind: 'PAYMENT', title: 'Vencimento: ' + row.title, view: 'documents'});
    if (has('FISCAL')) for (const row of (await this.db.query<{date: string; code: string; competence: string}>(`SELECT due_date::text AS date,obligation_code AS code,competence FROM tax.obligations WHERE tenant_id=$1 AND establishment_id=$2 AND due_date BETWEEN $3 AND $4
      UNION SELECT (due_at AT TIME ZONE 'America/Sao_Paulo')::date::text,obligation_code,competence FROM ops.obligations WHERE tenant_id=$1 AND establishment_id=$2 AND (due_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $3 AND $4`,
      [this.tenant, companyId, from, to])).rows) items.push({date: row.date, kind: 'DEADLINE', sector: 'FISCAL', title: `${row.code} · ${row.competence.trim().split('-').reverse().join('/')}`, detail: 'Entrega feita pelo escritório'});
    if (has('PAYROLL')) {
      const day = await this.payrollDay(companyId), list = await this.employees(companyId), taken = await this.taken(list.map(e => e.id));
      for (let current = from.slice(0, 7); current <= to.slice(0, 7); current = addMonths(current + '-01', 1).slice(0, 7))
        items.push({date: `${current}-${String(day).padStart(2, '0')}`, kind: 'DEADLINE', sector: 'PAYROLL', title: 'Prazo dos lançamentos da folha', detail: 'Faltas, horas extras e descontos do mês', view: 'requests'});
      for (const e of list) {
        const facts = taken.get(e.id)!, open = openPeriods(vacationPeriods(e.admission, to, facts.vacations), facts.vacations);
        const limit = open.list[0] && addDays(open.list[0].limit, -(open.list[0].left - 1));
        if (limit) items.push({date: limit, kind: 'VACATION_LIMIT', sector: 'PAYROLL', title: `Último dia para iniciar as férias de ${e.name}`, detail: open.unknown ? 'Confira o histórico: não há férias registradas no sistema' : 'Depois disso, o pagamento é em dobro', view: 'people'});
        for (const leave of facts.leaves) if (leave.type === 'VACATION') items.push({date: leave.startsOn, kind: 'VACATION', sector: 'PAYROLL', title: `Férias de ${e.name}`, view: 'people'});
      }
    }
    return items.filter(i => i.date >= from && i.date <= to).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title));
  }
  async news(company: Company) {
    return (await this.db.query(`SELECT id,title,body,url,sector,starts_on::text AS "startsOn" FROM portal.news WHERE tenant_id=$1 AND removed_at IS NULL AND (establishment_id IS NULL OR establishment_id=$2)
      AND (regime_code IS NULL OR regime_code=$3) AND sector=ANY($4::text[]) AND $5::date BETWEEN starts_on AND ends_on ORDER BY starts_on DESC,created_at DESC LIMIT 10`,
      [this.tenant, company.id, company.regime, company.sectors, today()])).rows;
  }
  async home(companyId: string) {
    const company = await this.company(companyId), day = today();
    const files = await this.files(companyId, {recent: true}), waiting = files.filter(f => f.needs !== 'none' && !f.done);
    const requests = (await this.db.query<{status: string; total: number}>(`SELECT status,count(*)::int AS total FROM portal.requests WHERE tenant_id=$1 AND establishment_id=$2 AND sector=ANY($3::text[]) GROUP BY status`,
      [this.tenant, companyId, company.sectors])).rows;
    const count = (...list: string[]) => requests.filter(r => list.includes(r.status)).reduce((sum, r) => sum + r.total, 0);
    return {company, requests: {drafts: count('draft'), running: count('sent', 'review'), information: count('information')}, waiting: waiting.slice(0, 6), waitingTotal: waiting.length,
      recent: files.filter(f => f.origin !== 'client').slice(0, 5), next: (await this.calendar(companyId, day, addDays(day, 45))).slice(0, 6), news: await this.news(company)};
  }

  async files(companyId: string, filter: {year?: string; recent?: boolean} = {}) {
    const company = await this.company(companyId);
    if (filter.year && !/^20\d{2}$/.test(filter.year)) throw new BadRequestException('Ano inválido.');
    type Row = {id: string; documentId: string; sector: Sector; competence: string | null; kind: string; title: string; direction: string | null; origin: string; dueOn: string | null; needs: string; warning: string | null;
      publishedAt: string | null; createdAt: string; mediaType: string; fileName: string; byteSize: string; done: {action: string; at: string; by: string | null} | null; viewed: boolean};
    return (await this.db.query<Row>(`SELECT f.id,f.document_id AS "documentId",f.sector,f.competence,f.kind,f.title,f.direction,f.origin,f.due_on::text AS "dueOn",f.needs,f.warning,f.published_at AS "publishedAt",f.created_at AS "createdAt",
        d.media_type AS "mediaType",d.file_name AS "fileName",d.byte_size::text AS "byteSize",
        (SELECT jsonb_build_object('action',a.action,'at',a.created_at,'by',a.signer_name) FROM portal.file_actions a WHERE a.tenant_id=f.tenant_id AND a.file_id=f.id AND a.action<>'viewed' ORDER BY a.created_at DESC LIMIT 1) AS done,
        EXISTS(SELECT 1 FROM portal.file_actions a WHERE a.tenant_id=f.tenant_id AND a.file_id=f.id AND a.user_id=core.current_user_id()) AS viewed
      FROM portal.files f JOIN docs.documents d ON d.tenant_id=f.tenant_id AND d.id=f.document_id
      WHERE f.tenant_id=$1 AND f.establishment_id=$2 AND f.removed_at IS NULL AND (f.published_at IS NOT NULL OR f.origin='client') AND f.sector=ANY($3::text[])
        AND ($4::text IS NULL OR f.competence LIKE $4||'-%' OR (f.competence IS NULL AND extract(year FROM f.created_at)=$4::int))
      ORDER BY coalesce(f.published_at,f.created_at) DESC LIMIT $5`, [this.tenant, companyId, company.sectors, filter.year ?? null, filter.recent ? 100 : 2000])).rows;
  }
  /** Stores the file and puts it in its folder. The XML of a note is classified by its content, whatever the folder chosen. */
  async addFile(user: string, companyId: string, input: Upload, origin: 'client' | 'office' = 'client') {
    const company = await this.company(companyId, input.sector, true), bytes = Buffer.from(input.base64, 'base64');
    const xml = /xml$/.test(input.mediaType) && input.sector === 'FISCAL' ? classifyInvoice(decodeText(bytes), company.cnpj) : null;
    const document = await this.production.uploadDocument(user, {fileName: input.fileName, mediaType: input.mediaType, base64: input.base64, departmentCode: input.sector});
    const repeated = (await this.db.query<{id: string; removed: boolean}>(`SELECT id FROM portal.files WHERE tenant_id=$1 AND establishment_id=$2 AND removed_at IS NULL AND (document_id=$3 OR ($4::text IS NOT NULL AND access_key=$4 AND kind=$5))`,
      [this.tenant, companyId, document.id, xml?.accessKey ?? null, xml?.kind ?? null])).rows[0];
    if (repeated) return {id: repeated.id, duplicate: true, title: xml?.title ?? input.title ?? input.fileName, kind: xml?.kind ?? input.kind, direction: xml?.direction ?? null, warning: 'Este arquivo já foi enviado antes.'};
    const title = xml?.title ?? input.title ?? input.fileName.replace(/\.[^.]+$/, ''), kind = xml?.kind ?? input.kind, competence = xml?.competence ?? input.competence ?? null;
    const id = (await this.db.query<{id: string}>(`INSERT INTO portal.files(tenant_id,document_id,establishment_id,sector,competence,kind,title,direction,origin,access_key,amount_cents,issued_on,warning,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, [this.tenant, document.id, companyId, input.sector, competence, kind, title || 'Documento', xml?.direction ?? null, origin, xml?.accessKey ?? null,
      xml?.amountCents ?? null, xml?.issuedOn ?? null, xml?.warning ?? null, user])).rows[0]!.id;
    await this.audit('portal.file.added', 'portal_file', id, {kind, sector: input.sector, origin});
    return {id, duplicate: false, title, kind, direction: xml?.direction ?? null, warning: xml?.warning ?? null};
  }
  /** Notes of a ZIP, each one as if it had been sent alone: a note with a problem does not hold the others. The ZIP itself is not kept. */
  async addZip(user: string, companyId: string, input: z.output<typeof zipSchema>) {
    await this.company(companyId, 'FISCAL', true);
    let content: Awaited<ReturnType<typeof xmlFiles>>;
    try { content = await xmlFiles(Buffer.from(input.base64, 'base64')); } catch (error) { throw error instanceof ZipProblem ? new BadRequestException(error.message) : error; }
    const result = {added: 0, duplicates: 0, ignored: content.ignored, directions: {} as Record<string, number>, warnings: [] as {name: string; text: string}[], failed: [] as {name: string; text: string}[]};
    for (const {name, bytes} of content.files) {
      try {
        const file = await this.db.savepoint(() => this.addFile(user, companyId, {fileName: name, mediaType: 'application/xml', base64: bytes.toString('base64'), sector: 'FISCAL', kind: 'OTHER'}));
        if (file.duplicate) { result.duplicates++; continue; }
        result.added++; result.directions[file.direction ?? 'OTHER'] = (result.directions[file.direction ?? 'OTHER'] ?? 0) + 1;
        if (file.warning) result.warnings.push({name, text: file.warning});
      } catch (error) { if (!(error instanceof HttpException)) throw error; result.failed.push({name, text: error.message}); }
    }
    await this.audit('portal.zip.received', 'establishment', companyId, {added: result.added, duplicates: result.duplicates, failed: result.failed.length});
    return result;
  }
  async attach(user: string, companyId: string, {sector, ...file}: z.output<typeof attachmentSchema>) {
    await this.company(companyId, sector, true);
    return {id: (await this.production.uploadDocument(user, {...file, departmentCode: sector})).id as string, fileName: file.fileName};
  }
  async invoices(companyId: string, competence: string) {
    parse(month, competence);
    const company = await this.company(companyId, 'FISCAL');
    const official = (await this.db.query(`SELECT d.id,d.source_document_id AS "documentId",CASE WHEN d.document_type LIKE 'NFS%' THEN 'NFSE' ELSE d.document_type END AS kind,d.document_number AS number,d.series,d.issued_at::text AS "issuedOn",
        d.gross_amount_cents::text AS "amountCents",d.document_key AS "accessKey",CASE WHEN d.issuer_cnpj=$3 THEN d.recipient_cnpj ELSE d.issuer_cnpj END AS counterpart,
        CASE WHEN d.document_type LIKE 'NFS%' OR d.document_type LIKE 'CT%' THEN CASE WHEN d.issuer_cnpj=$3 THEN 'PROVIDED' ELSE 'TAKEN' END
          WHEN upper(coalesce(d.normalized_payload->'items'->0->>'direction',CASE WHEN d.issuer_cnpj=$3 THEN 'SAIDA' ELSE 'ENTRADA' END)) LIKE 'SA%' THEN 'OUT' ELSE 'IN' END AS direction,
        'office' AS origin,NULL::text AS warning,NULL::uuid AS "fileId" FROM tax.fiscal_documents d WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND d.competence=$4 AND d.status<>'rejected' ORDER BY d.issued_at DESC,d.document_number LIMIT 3000`,
      [this.tenant, companyId, company.cnpj, competence])).rows;
    const sent = (await this.db.query(`SELECT f.id,f.id AS "fileId",f.document_id AS "documentId",f.kind,f.title AS number,NULL AS series,f.issued_on::text AS "issuedOn",f.amount_cents::text AS "amountCents",f.access_key AS "accessKey",NULL AS counterpart,f.direction,f.origin,f.warning
      FROM portal.files f WHERE f.tenant_id=$1 AND f.establishment_id=$2 AND f.sector='FISCAL' AND f.removed_at IS NULL AND f.kind IN ('NFE','NFCE','NFSE','CTE','EVENT','UNREADABLE') AND (f.competence=$3 OR (f.competence IS NULL AND to_char(f.created_at,'YYYY-MM')=$3))
        AND (f.kind='EVENT' OR NOT EXISTS(SELECT 1 FROM tax.fiscal_documents d WHERE d.tenant_id=f.tenant_id AND d.establishment_id=f.establishment_id AND (d.source_document_id=f.document_id OR d.document_key=f.access_key))) ORDER BY f.created_at DESC`,
      [this.tenant, companyId, competence])).rows;
    return {notes: [...sent.filter(n => n.kind !== 'EVENT'), ...official], events: sent.filter(n => n.kind === 'EVENT')};
  }
  async invoice(id: string) {
    parse(uuid, id);
    const note = (await this.db.query<{establishmentId: string; items: unknown}>(`SELECT establishment_id AS "establishmentId",jsonb_path_query_array(normalized_payload,'$.items[0 to 199]') AS items FROM tax.fiscal_documents WHERE tenant_id=$1 AND id=$2`, [this.tenant, id])).rows[0];
    if (!note) throw new NotFoundException('Nota não encontrada.');
    await this.company(note.establishmentId, 'FISCAL');
    const items = (note.items as {description?: string; quantityMilli?: string; unit?: string; grossCents?: string; metadata?: Record<string, string>}[]);
    return {items: items.map(i => ({description: i.description ?? '', quantityMilli: i.quantityMilli ?? null, unit: i.unit ?? '', amountCents: i.grossCents ?? null, ncm: i.metadata?.ncm ?? '', cfop: i.metadata?.cfop ?? '', service: i.metadata?.serviceCode ?? ''}))};
  }

  async readDocument(documentId: string) {
    const row = (await this.db.query<{storageKey: string; fileName: string; mediaType: string; sha256: string}>(`SELECT storage_key AS "storageKey",file_name AS "fileName",media_type AS "mediaType",sha256 FROM docs.documents
      WHERE tenant_id=$1 AND id=$2 AND status='active' AND scan_status IN ('clean','not_configured')`, [this.tenant, parse(uuid, documentId)])).rows[0];
    if (!row) throw new NotFoundException('Documento não encontrado.');
    const bytes = await this.storage.get(row.storageKey);
    if (createHash('sha256').update(bytes).digest('hex') !== row.sha256.trim()) throw new ConflictException('O arquivo guardado não confere com o registro. Avise o escritório.');
    return {...row, bytes};
  }
  private async file(id: string) {
    const file = (await this.db.query<{id: string; documentId: string; establishmentId: string; sector: Sector; needs: string; title: string; published: boolean}>(`SELECT id,document_id AS "documentId",establishment_id AS "establishmentId",sector,needs,title,published_at IS NOT NULL AS published
      FROM portal.files WHERE tenant_id=$1 AND id=$2 AND removed_at IS NULL`, [this.tenant, parse(uuid, id)])).rows[0];
    if (!file) throw new NotFoundException('Documento não encontrado.');
    const company = await this.company(file.establishmentId, file.sector);
    return {file, company};
  }
  async openFile(user: string, id: string) {
    const {file} = await this.file(id), content = await this.readDocument(file.documentId);
    await this.db.query(`INSERT INTO portal.file_actions(tenant_id,file_id,user_id,action,sha256) SELECT $1,$2,$3,'viewed',$4 WHERE NOT EXISTS(SELECT 1 FROM portal.file_actions WHERE tenant_id=$1 AND file_id=$2 AND user_id=$3 AND action='viewed' AND sha256=$4)`,
      [this.tenant, id, user, content.sha256]);
    return content;
  }
  /** Files of a note or of a request, reached by the document. Only what is linked to a company of the person opens. */
  async openDocument(documentId: string) {
    parse(uuid, documentId);
    const link = (await this.db.query<{establishmentId: string; sector: Sector}>(`SELECT establishment_id AS "establishmentId",'FISCAL' AS sector FROM tax.fiscal_documents WHERE tenant_id=$1 AND source_document_id=$2
      UNION ALL SELECT r.establishment_id,r.sector FROM portal.request_documents x JOIN portal.requests r ON r.tenant_id=x.tenant_id AND r.id=x.request_id WHERE x.tenant_id=$1 AND x.document_id=$2 LIMIT 1`, [this.tenant, documentId])).rows[0];
    if (!link) throw new NotFoundException('Documento não encontrado.');
    await this.company(link.establishmentId, link.sector);
    const content = await this.readDocument(documentId);
    await this.audit('portal.document.viewed', 'document', documentId);
    return content;
  }
  async act(user: string, id: string, input: {action: 'read' | 'approved' | 'contested' | 'signed'; signer?: string; note?: string}) {
    const {file, company} = await this.file(id);
    if (!company.canWrite) throw new ForbiddenException('O seu acesso é só de consulta.');
    if (!file.published) throw new ConflictException('O documento não está publicado.');
    const allowed: Record<string, string[]> = {none: [], read: ['read'], approve: ['approved', 'contested'], sign: ['signed', 'contested']};
    if (!allowed[file.needs]!.includes(input.action)) throw new BadRequestException('Este documento não pede essa resposta.');
    if (input.action === 'contested' && !input.note?.trim()) throw new BadRequestException('Explique o que precisa ser corrigido.');
    if (input.action === 'signed' && (input.signer?.trim().length ?? 0) < 5) throw new BadRequestException('Digite o seu nome completo para assinar.');
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`${this.tenant}:portal-file:${id}`]);
    const last = (await this.db.query<{action: string}>(`SELECT action FROM portal.file_actions WHERE tenant_id=$1 AND file_id=$2 AND action<>'viewed' ORDER BY created_at DESC LIMIT 1`, [this.tenant, id])).rows[0];
    if (last && last.action !== 'contested') throw new ConflictException('Este documento já foi respondido.');
    const {sha256} = await this.readDocument(file.documentId);
    await this.db.query('INSERT INTO portal.file_actions(tenant_id,file_id,user_id,action,sha256,signer_name,note) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [this.tenant, id, user, input.action, sha256, input.action === 'signed' ? input.signer!.trim() : null, input.note?.trim() || null]);
    await this.audit(`portal.file.${input.action}`, 'portal_file', id, {sha256});
    const text = {read: 'confirmou a leitura', approved: 'aprovou', contested: 'pediu correção', signed: 'assinou'}[input.action];
    await this.notifyOffice('PORTAL_FILE', `${company.name}: cliente ${text}`, file.title, 'portal_file', id);
    return {action: input.action, sha256};
  }
  async notifyOffice(type: string, title: string, body: string, entity: string, id: string) {
    await this.db.query('SELECT core.portal_notify_office($1,$2,$3,$4,$5)', [type, title.slice(0, 200), body, entity, id]);
  }

  async people(companyId: string) {
    const company = await this.company(companyId);
    if (!company.owner) throw new ForbiddenException('Só o responsável da empresa e o escritório gerenciam os acessos.');
    return (await this.db.query('SELECT id,name,email,profile,sectors,status,created_at AS "createdAt" FROM core.portal_people($1)', [companyId])).rows;
  }
  /** The code is shown once. Whoever invites sends it to the person by a trusted channel. */
  async invite(companyId: string, input: z.output<typeof inviteSchema>) {
    const company = await this.company(companyId);
    if (!company.owner) throw new ForbiddenException('Só o responsável da empresa e o escritório gerenciam os acessos.');
    const allowed = profiles[input.profile] as readonly Sector[], chosen = (input.sectors ?? [...allowed]).filter(s => allowed.includes(s) && company.sectors.includes(s));
    if (!chosen.length) throw new BadRequestException('Escolha ao menos um setor permitido para este perfil.');
    const token = randomBytes(32).toString('hex');
    let result: string;
    try {
      result = await this.db.savepoint(async () => (await this.db.query<{result: string}>('SELECT core.portal_invite($1,$2,$3,$4,$5::text[],$6) AS result',
        [companyId, input.email, input.name, input.profile, [...new Set(chosen)], createHash('sha256').update(token).digest('hex')])).rows[0]!.result);
    } catch (error) {
      const code = (error as {code?: string}).code;
      if (code === '42501') throw new ForbiddenException('O responsável da empresa não pode criar outro responsável. Peça ao escritório.');
      if (code === '23505') throw new ConflictException('Este e-mail já pertence à equipe do escritório ou tem outro convite.');
      throw error;
    }
    await this.audit('portal.access.granted', 'establishment', companyId, {profile: input.profile, sectors: chosen, result});
    return {result, code: result === 'invited' ? `${this.tenant}.${token}` : null};
  }
  async revoke(id: string) {
    let done: boolean;
    try { done = await this.db.savepoint(async () => (await this.db.query<{done: boolean}>('SELECT core.portal_revoke($1) AS done', [parse(uuid, id)])).rows[0]!.done); }
    catch (error) { if ((error as {code?: string}).code === '42501') throw new ForbiddenException('Só o escritório remove o acesso do responsável.'); throw error; }
    if (!done) throw new NotFoundException('Acesso não encontrado.');
    await this.audit('portal.access.revoked', 'portal_access', id);
    return {revoked: true};
  }
}
