import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from '../config/env.js';
import { ProductionService } from '../production/production.service.js';
import { reais, reportPdf, type Report } from './pdf.js';
import { PortalService, type Sector } from './portal.service.js';

export const reports = {
  PAYROLL_SUMMARY: {label: 'Resumo da folha', sector: 'PAYROLL', when: 'folha aprovada'},
  TAX_SUMMARY: {label: 'Resumo dos impostos', sector: 'FISCAL', when: 'mês fiscal fechado'},
  TRIAL_BALANCE: {label: 'Balancete', sector: 'ACCOUNTING', when: 'mês contábil fechado'}
} as const satisfies Record<string, {label: string; sector: Sector; when: string}>;
export type ReportCode = keyof typeof reports;
export type ReportMode = 'off' | 'review' | 'automatic';
type Source = {id: string; establishmentId: string; competence: string; detail: string | null};
const runs: Record<string, string> = {MONTHLY: 'mensal', THIRTEENTH: '13º salário', VACATION: 'férias', TERMINATION: 'rescisão', PRO_LABORE: 'pró-labore', COMPLEMENTARY: 'complementar'};
const br = (competence: string) => competence.trim().split('-').reverse().join('/');

/** Reports of what the departments already approved. Nothing is calculated here: the figures come from the approved records. */
@Injectable()
export class PortalReportsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PortalReportsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly portal: PortalService, private readonly production: ProductionService) {}
  private get db() { return this.portal.db; }

  onModuleInit() {
    const user = env.ORBE_AUTOMATION_USER_ID;
    if (!['worker', 'all'].includes(env.ORBE_PROCESS_ROLE) || !user) return;
    this.timer = setInterval(() => void this.automatic(user), 10 * 60_000); this.timer.unref();
    void this.automatic(user);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async automatic(user: string) {
    if (this.running) return;
    this.running = true;
    try {
      const tenants = await this.db.withUserContext(user, async () => (await this.db.query<{id: string}>(`SELECT m.tenant_id AS id FROM core.tenant_memberships m JOIN core.tenants t ON t.id=m.tenant_id
        WHERE m.user_id=$1 AND m.status='active' AND t.status='active' AND t.deployment_mode=$2`, [user, env.ORBE_DEPLOYMENT_MODE])).rows);
      for (const {id} of tenants) {
        try {
          const rules = await this.db.withTenantContext(user, id, async () => (await this.db.query<{report: ReportCode; mode: ReportMode; since: string}>(`SELECT report,mode,updated_at::text AS since FROM portal.publication_rules WHERE tenant_id=$1 AND mode<>'off' AND saas.has_feature('portal.access')`, [id])).rows);
          for (const rule of rules) {
            const sources = await this.db.withTenantContext(user, id, () => this.sources(rule.report, {since: rule.since}));
            // One transaction per report: a failure in one company does not hold the others.
            for (const source of sources) await this.db.withTenantContext(user, id, () => this.publish(user, rule.report, source, rule.mode === 'automatic')).catch(error => this.logger.error(`Relatório ${rule.report} não publicado: ${error instanceof Error ? error.message : 'falha'}`));
          }
        } catch (error) { this.logger.error(`Publicação automática falhou em um escritório: ${error instanceof Error ? error.message : 'falha'}`); }
      }
    } catch (error) { this.logger.error('Publicação automática falhou.', error instanceof Error ? error.stack : undefined); }
    finally { this.running = false; }
  }

  /** Approved records that still have no report. `since` keeps an automatic rule from publishing the whole past. */
  async sources(report: ReportCode, filter: {since?: string; competence?: string; establishmentId?: string}): Promise<Source[]> {
    const values = [this.portal.tenant, report, filter.since ?? null, filter.competence ?? null, filter.establishmentId ?? null];
    const rest = (id: string, date: string, company: string) => `AND NOT EXISTS(SELECT 1 FROM portal.files f WHERE f.tenant_id=$1 AND f.source_type=$2 AND f.source_id=${id}) AND ($3::timestamptz IS NULL OR ${date}>=$3::timestamptz)
      AND ($4::text IS NULL OR s.competence=$4) AND ($5::uuid IS NULL OR ${company}=$5) ORDER BY s.competence LIMIT 200`;
    if (report === 'PAYROLL_SUMMARY') return (await this.db.query<Source>(`SELECT s.id,p.establishment_id AS "establishmentId",s.competence,s.run_type AS detail FROM payroll.runs s JOIN payroll.employers p ON p.tenant_id=s.tenant_id AND p.id=s.employer_id
      WHERE s.tenant_id=$1 AND s.status IN ('approved','closed') ${rest('s.id', 's.approved_at', 'p.establishment_id')}`, values)).rows;
    const table = report === 'TAX_SUMMARY' ? 'tax' : 'accounting';
    return (await this.db.query<Source>(`SELECT s.id,s.establishment_id AS "establishmentId",s.competence,NULL AS detail FROM ${table}.period_closures s WHERE s.tenant_id=$1 AND s.status='closed' ${rest('s.id', 's.closed_at', 's.establishment_id')}`, values)).rows;
  }

  async publish(user: string, report: ReportCode, source: Source, visible: boolean) {
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`${this.portal.tenant}:portal-report:${source.id}`]);
    if ((await this.db.query('SELECT 1 FROM portal.files WHERE tenant_id=$1 AND source_type=$2 AND source_id=$3', [this.portal.tenant, report, source.id])).rowCount) return null;
    const company = (await this.db.query<{name: string; cnpj: string}>(`SELECT legal_name AS name,cnpj FROM core.establishments WHERE tenant_id=$1 AND id=$2`, [this.portal.tenant, source.establishmentId])).rows[0]!;
    const {label, sector} = reports[report], suffix = source.detail && source.detail !== 'MONTHLY' ? ` · ${runs[source.detail] ?? source.detail}` : '', title = `${label}${suffix} · ${br(source.competence)}`;
    const cnpj = company.cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
    const base = {title: `${label}${suffix}`, subtitle: [`${company.name} · CNPJ ${cnpj}`, `Competência ${br(source.competence)}`], footer: `Gerado pelo ORBE com os registros aprovados · referência ${source.id.slice(0, 8)}`};
    const pdf = reportPdf(report === 'PAYROLL_SUMMARY' ? await this.payroll(source, base) : report === 'TAX_SUMMARY' ? await this.taxes(source, base) : await this.balance(source, base));
    const document = await this.production.uploadDocument(user, {fileName: `${report.toLowerCase().replaceAll('_', '-')}-${source.competence.trim()}-${source.id.slice(0, 8)}.pdf`, mediaType: 'application/pdf', base64: pdf.toString('base64'), departmentCode: sector});
    const id = (await this.db.query<{id: string}>(`INSERT INTO portal.files(tenant_id,document_id,establishment_id,sector,competence,kind,title,origin,source_type,source_id,published_at,published_by,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,'system',$6,$8,CASE WHEN $9 THEN now() END,CASE WHEN $9 THEN $10::uuid END,$10) RETURNING id`, [this.portal.tenant, document.id, source.establishmentId, sector, source.competence.trim(), report, title, source.id, visible, user])).rows[0]!.id;
    await this.portal.audit(visible ? 'portal.report.published' : 'portal.report.prepared', 'portal_file', id, {report, competence: source.competence.trim()});
    if (visible) await this.announce(source.establishmentId, sector, title, id);
    return id;
  }
  /** Tells the people of the company who have the sector. */
  async announce(establishmentId: string, sector: string, title: string, id: string) {
    await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id)
      SELECT DISTINCT a.tenant_id,a.user_id,'PORTAL_FILE','Novo documento publicado',$4,'portal_file',$5 FROM portal.access a WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.user_id IS NOT NULL AND a.revoked_at IS NULL AND $3=ANY(a.sectors)`,
      [this.portal.tenant, establishmentId, sector, title, id]);
  }

  private async payroll(source: Source, base: Omit<Report, 'columns' | 'rows' | 'total'>): Promise<Report> {
    const items = (await this.db.query<{code: string; name: Buffer; gross: string; deductions: string; net: string; fgts: string | null}>(`SELECT e.employee_code AS code,e.full_name_ciphertext AS name,i.gross_cents::text AS gross,i.deductions_cents::text AS deductions,i.net_cents::text AS net,
      i.result_payload->>'fgtsEmployerChargeCents' AS fgts FROM payroll.run_items i JOIN payroll.employees e ON e.tenant_id=i.tenant_id AND e.id=i.employee_id WHERE i.tenant_id=$1 AND i.payroll_run_id=$2 ORDER BY e.employee_code`, [this.portal.tenant, source.id])).rows;
    const sum = (key: 'gross' | 'deductions' | 'net' | 'fgts') => reais(items.reduce((n, i) => n + BigInt(i[key] ?? 0), 0n));
    return {...base, columns: [{label: 'Matrícula', width: 12}, {label: 'Nome', width: 38}, {label: 'Proventos', width: 14, right: true}, {label: 'Descontos', width: 14, right: true}, {label: 'Líquido', width: 14, right: true}, {label: 'FGTS', width: 12, right: true}],
      rows: items.map(i => [i.code, this.portal.pii.decrypt(i.name), reais(i.gross), reais(i.deductions), reais(i.net), i.fgts === null ? '-' : reais(i.fgts)]), total: ['', `Total · ${items.length} pessoas`, sum('gross'), sum('deductions'), sum('net'), sum('fgts')]};
  }
  private async taxes(source: Source, base: Omit<Report, 'columns' | 'rows' | 'total'>): Promise<Report> {
    const items = (await this.db.query<{code: string | null; debit: string | null; credit: string | null; net: string}>(`SELECT e.result_payload->>'taxCode' AS code,e.result_payload->>'totalTaxCents' AS debit,e.result_payload->>'totalCreditsCents' AS credit,a.total_tax_cents::text AS net
      FROM tax.assessments a LEFT JOIN engine.executions e ON e.tenant_id=a.tenant_id AND e.id=a.execution_id WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status IN ('approved','transmitted') ORDER BY 1`,
      [this.portal.tenant, source.establishmentId, source.competence])).rows, groups = new Map<string, bigint[]>();
    for (const item of items) { const key = item.code ?? 'Outros', old = groups.get(key) ?? [0n, 0n, 0n]; groups.set(key, [old[0]! + BigInt(item.debit ?? item.net), old[1]! + BigInt(item.credit ?? 0), old[2]! + BigInt(item.net)]); }
    return {...base, subtitle: [...base.subtitle, 'O valor a pagar de cada guia pode mudar com retenções, saldo anterior, juros e multa.'], columns: [{label: 'Imposto', width: 40}, {label: 'Débitos', width: 20, right: true}, {label: 'Créditos', width: 20, right: true}, {label: 'Apurado', width: 20, right: true}],
      rows: [...groups].map(([code, values]) => [code, ...values.map(reais)]), total: ['Total', ...[0, 1, 2].map(i => reais([...groups.values()].reduce((n, v) => n + v[i]!, 0n)))]};
  }
  private async balance(source: Source, base: Omit<Report, 'columns' | 'rows' | 'total'>): Promise<Report> {
    const items = (await this.db.query<{code: string; name: string | null; before: string; debit: string; credit: string}>(`SELECT l.account_code AS code,max(c.account_name) AS name,sum(CASE WHEN e.competence<$3 THEN l.debit_cents-l.credit_cents ELSE 0 END)::text AS before,
      sum(CASE WHEN e.competence=$3 THEN l.debit_cents ELSE 0 END)::text AS debit,sum(CASE WHEN e.competence=$3 THEN l.credit_cents ELSE 0 END)::text AS credit
      FROM accounting.journal_lines l JOIN accounting.journal_entries e ON e.tenant_id=l.tenant_id AND e.id=l.journal_entry_id LEFT JOIN accounting.chart_of_accounts c ON c.tenant_id=l.tenant_id AND c.account_code=l.account_code
      WHERE l.tenant_id=$1 AND e.establishment_id=$2 AND e.competence<=$3 AND e.status='posted' GROUP BY l.account_code ORDER BY l.account_code`, [this.portal.tenant, source.establishmentId, source.competence])).rows;
    const side = (value: bigint) => value === 0n ? '0,00' : `${reais(value < 0n ? -value : value)} ${value < 0n ? 'C' : 'D'}`, sum = (key: 'debit' | 'credit') => items.reduce((n, i) => n + BigInt(i[key]), 0n);
    return {...base, columns: [{label: 'Conta', width: 14}, {label: 'Descrição', width: 34}, {label: 'Saldo anterior', width: 17, right: true}, {label: 'Débitos', width: 14, right: true}, {label: 'Créditos', width: 14, right: true}, {label: 'Saldo final', width: 17, right: true}],
      rows: items.map(i => [i.code, i.name ?? '', side(BigInt(i.before)), reais(i.debit), reais(i.credit), side(BigInt(i.before) + BigInt(i.debit) - BigInt(i.credit))]), total: ['', 'Total do mês', '', reais(sum('debit')), reais(sum('credit')), '']};
  }
}
