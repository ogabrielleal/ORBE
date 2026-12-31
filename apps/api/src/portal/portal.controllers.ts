import { BadRequestException, Body, Controller, Delete, Get, HttpException, HttpStatus, Inject, Ip, NotFoundException, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { Public } from '../common/decorators/public.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { DATABASE_POOL } from '../database/database.constants.js';
import { PayrollPiiCryptoService } from '../engines/payroll/pii-crypto.service.js';
import { ProductionService } from '../production/production.service.js';
import { attachmentSchema, inviteSchema, month, parse, PortalService, sectors, uploadSchema, uuid, zipSchema } from './portal.service.js';
import { changeRequestSchema, checkSchema, draftSchema, PortalRequestsService } from './portal-requests.service.js';
import { benefitSchema, eventSchema, fileChangeSchema, generateSchema, newsSchema, PortalOfficeService, publishSchema, ruleSchema } from './portal-office.service.js';
import { PortalMailService } from './portal-mail.service.js';
import { candidateSchema } from './rules/admission.js';

type User = AuthenticatedRequest;
const act = z.object({action: z.enum(['read', 'approved', 'contested', 'signed']), signer: z.string().trim().max(140).optional(), note: z.string().trim().max(1000).optional()}).strict();
const text = z.object({message: z.string().trim().min(2).max(2000)}).strict();
const timeFile = z.object({documentId: uuid, competence: month, mapping: z.unknown().optional()}).strict();
const decision = z.object({decision: z.enum(['review', 'information', 'rejected', 'approved']), revision: z.number().int().min(1), message: z.string().trim().max(2000).optional(), employeeCode: z.string().trim().max(40).optional(),
  categoryCode: z.string().trim().max(40).optional(), rubrics: z.record(z.string(), z.string().max(40)).optional(), apply: z.boolean().optional()}).strict();
const content = (file: {fileName: string; mediaType: string; sha256: string; bytes: Buffer}) => ({fileName: file.fileName, mediaType: file.mediaType, sha256: file.sha256.trim(), base64: file.bytes.toString('base64')});

@RequireFeatures('portal.access')
@Controller('tenants/current/client-portal')
export class ClientPortalController {
  constructor(private readonly portal: PortalService, private readonly requests: PortalRequestsService, private readonly production: ProductionService, private readonly mail: PortalMailService) {}
  @Get() @RequirePermissions('portal.client.use') context() { return this.portal.context(); }
  @Get('notifications') @RequirePermissions('portal.client.use') notifications() { return this.production.listNotifications(50); }
  @Post('notifications/:id/read') @RequirePermissions('portal.client.use') read(@Param('id') id: string) { return this.production.markNotificationRead(parse(uuid, id)); }
  @Get('mail') @RequirePermissions('portal.client.use') mailChoice(@Req() req: User) { return this.mail.preference(req.user!.id, 'clients'); }
  @Put('mail') @RequirePermissions('portal.client.use') setMailChoice(@Req() req: User, @Body() body: unknown) { return this.mail.setPreference(req.user!.id, 'clients', parse(z.object({enabled: z.boolean()}).strict(), body).enabled); }
  @Get('companies/:company/home') @RequirePermissions('portal.client.use') home(@Param('company') company: string) { return this.portal.home(company); }
  @Get('companies/:company/calendar') @RequirePermissions('portal.client.use') calendar(@Param('company') company: string, @Query('from') from: string, @Query('to') to: string) { return this.portal.calendar(company, from, to); }
  @Get('companies/:company/files') @RequirePermissions('portal.client.use') files(@Param('company') company: string, @Query('year') year?: string) { return this.portal.files(company, {year: year || undefined}); }
  @Post('companies/:company/files') @RequirePermissions('portal.client.use') upload(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.portal.addFile(req.user!.id, company, parse(uploadSchema, body)); }
  @Post('companies/:company/zip') @RequirePermissions('portal.client.use') zip(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.portal.addZip(req.user!.id, company, parse(zipSchema, body)); }
  /** Attachment of a request. It only appears in the request, not in the folders. */
  @Post('companies/:company/attachments') @RequirePermissions('portal.client.use') attach(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.portal.attach(req.user!.id, company, parse(attachmentSchema, body)); }
  @Get('files/:id/content') @RequirePermissions('portal.client.use') async open(@Req() req: User, @Param('id') id: string) { return content(await this.portal.openFile(req.user!.id, id)); }
  @Post('files/:id/actions') @RequirePermissions('portal.client.use') act(@Req() req: User, @Param('id') id: string, @Body() body: unknown) { return this.portal.act(req.user!.id, id, parse(act, body)); }
  @Get('documents/:id/content') @RequirePermissions('portal.client.use') async document(@Param('id') id: string) { return content(await this.portal.openDocument(id)); }
  @Get('companies/:company/invoices') @RequirePermissions('portal.client.use') invoices(@Param('company') company: string, @Query('competence') competence: string) { return this.portal.invoices(company, competence); }
  @Get('invoices/:id') @RequirePermissions('portal.client.use') invoice(@Param('id') id: string) { return this.portal.invoice(id); }
  @Get('companies/:company/employees') @RequirePermissions('portal.client.use') employees(@Param('company') company: string) { return this.portal.listEmployees(company); }
  @Get('companies/:company/benefits') @RequirePermissions('portal.client.use') benefits(@Param('company') company: string) { return this.portal.benefits(company); }
  @Get('companies/:company/requests') @RequirePermissions('portal.client.use') list(@Param('company') company: string) { return this.requests.list(company); }
  @Post('companies/:company/requests') @RequirePermissions('portal.client.use') create(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.requests.create(req.user!.id, company, parse(draftSchema, body)); }
  @Post('companies/:company/check') @RequirePermissions('portal.client.use') async check(@Param('company') company: string, @Body() body: unknown) {
    const {checks, result} = await this.requests.check(company, parse(checkSchema, body)); return {checks, details: result};
  }
  @Get('companies/:company/previous-entries') @RequirePermissions('portal.client.use') previous(@Param('company') company: string, @Query('competence') competence: string) { return this.requests.previousEntries(company, parse(month, competence)); }
  @Post('companies/:company/time-file') @RequirePermissions('portal.client.use') timeFile(@Param('company') company: string, @Body() body: unknown) { return this.requests.readTime(company, parse(timeFile, body)); }
  @Post('companies/:company/time-file/suggestion') @RequirePermissions('portal.client.use') suggest(@Param('company') company: string, @Body() body: unknown) { return this.requests.suggestTime(company, parse(timeFile, body).documentId); }
  @Get('companies/:company/people') @RequirePermissions('portal.client.use') people(@Param('company') company: string) { return this.portal.people(company); }
  @Post('companies/:company/people') @RequirePermissions('portal.client.use') invite(@Param('company') company: string, @Body() body: unknown) { return this.portal.invite(company, parse(inviteSchema, body)); }
  @Delete('people/:id') @RequirePermissions('portal.client.use') revoke(@Param('id') id: string) { return this.portal.revoke(id); }
  @Get('requests/:id') @RequirePermissions('portal.client.use') detail(@Param('id') id: string) { return this.requests.detail(id); }
  @Put('requests/:id') @RequirePermissions('portal.client.use') update(@Req() req: User, @Param('id') id: string, @Body() body: unknown) { return this.requests.update(req.user!.id, id, parse(changeRequestSchema, body)); }
  @Post('requests/:id/messages') @RequirePermissions('portal.client.use') message(@Req() req: User, @Param('id') id: string, @Body() body: unknown) { return this.requests.message(req.user!.id, id, parse(text, body).message); }
  @Post('requests/:id/cancel') @RequirePermissions('portal.client.use') cancel(@Req() req: User, @Param('id') id: string) { return this.requests.cancel(req.user!.id, id); }
  @Post('requests/:id/candidate') @RequirePermissions('portal.client.use') link(@Req() req: User, @Param('id') id: string) { return this.requests.candidateLink(req.user!.id, id); }
  @Get('requests/:id/candidate') @RequirePermissions('portal.client.use') candidate(@Param('id') id: string) { return this.requests.candidateData(id); }
}

@RequireFeatures('portal.access')
@Controller('tenants/current/portal-office')
export class PortalOfficeController {
  constructor(private readonly office: PortalOfficeService, private readonly requests: PortalRequestsService, private readonly mail: PortalMailService) {}
  @Get('mail') @RequirePermissions('portal.client.manage') mailSettings(@Req() req: User) { return this.mail.settings(req.user!.id); }
  @Put('mail') @RequirePermissions('portal.client.manage') setMail(@Req() req: User, @Body() body: unknown) { const {audience, mode} = parse(z.object({audience: z.enum(['clients', 'team']), mode: z.enum(['off', 'soon', 'daily'])}).strict(), body); return this.mail.setMode(req.user!.id, audience, mode); }
  @Put('mail/people/:user') @RequirePermissions('portal.client.manage') setMailSectors(@Req() req: User, @Param('user') user: string, @Body() body: unknown) { return this.mail.setSectors(req.user!.id, parse(uuid, user), parse(z.object({sectors: z.array(z.enum(sectors)).min(1, 'Escolha pelo menos um setor.').max(5)}).strict(), body).sectors); }
  /** Choice of the person who is signed in, only about the messages to the team. */
  @Put('mail/mine') @RequirePermissions('portal.client.manage') setMyMail(@Req() req: User, @Body() body: unknown) { return this.mail.setPreference(req.user!.id, 'team', parse(z.object({enabled: z.boolean()}).strict(), body).enabled); }
  @Get('requests') @RequirePermissions('portal.client.manage') queue(@Query('status') status?: string) { return this.requests.queue(status ? parse(z.enum(['sent', 'review', 'information', 'approved', 'rejected', 'cancelled']), status) : undefined); }
  @Get('requests/:id/options') @RequirePermissions('portal.client.manage') options(@Param('id') id: string) { return this.requests.options(id); }
  @Post('requests/:id/decision') @RequirePermissions('portal.client.manage') decide(@Req() req: User, @Param('id') id: string, @Body() body: unknown) { return this.requests.decide(req.user!.id, id, parse(decision, body)); }
  @Get('news') @RequirePermissions('portal.client.manage') news() { return this.office.listNews(); }
  @Post('news') @RequirePermissions('portal.client.manage') addNews(@Req() req: User, @Body() body: unknown) { return this.office.createNews(req.user!.id, parse(newsSchema, body)); }
  @Delete('news/:id') @RequirePermissions('portal.client.manage') removeNews(@Param('id') id: string) { return this.office.remove('news', id); }
  @Get('events') @RequirePermissions('portal.client.manage') events() { return this.office.listEvents(); }
  @Post('events') @RequirePermissions('portal.client.manage') addEvent(@Req() req: User, @Body() body: unknown) { return this.office.createEvent(req.user!.id, parse(eventSchema, body)); }
  @Delete('events/:id') @RequirePermissions('portal.client.manage') removeEvent(@Param('id') id: string) { return this.office.remove('events', id); }
  @Get('publication-rules') @RequirePermissions('portal.client.manage') rules() { return this.office.rules(); }
  @Put('publication-rules') @RequirePermissions('portal.client.manage') setRule(@Req() req: User, @Body() body: unknown) { return this.office.setRule(req.user!.id, parse(ruleSchema, body)); }
  @Post('reports') @RequirePermissions('portal.client.manage') generate(@Req() req: User, @Body() body: unknown) { return this.office.generate(req.user!.id, parse(generateSchema, body)); }
  @Get('files') @RequirePermissions('portal.client.manage') files() { return this.office.files(); }
  @Post('companies/:company/files') @RequirePermissions('portal.client.manage') upload(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.office.upload(req.user!.id, company, parse(publishSchema, body)); }
  @Patch('files/:id') @RequirePermissions('portal.client.manage') change(@Req() req: User, @Param('id') id: string, @Body() body: unknown) { return this.office.change(req.user!.id, id, parse(fileChangeSchema, body)); }
  @Post('files/:id/import') @RequirePermissions('portal.client.manage') importNote(@Req() req: User, @Param('id') id: string) { return this.office.importNote(req.user!.id, id); }
  @Post('companies/:company/import-notes') @RequirePermissions('portal.client.manage') importNotes(@Req() req: User, @Param('company') company: string) { return this.office.importNotes(req.user!.id, company); }
  @Get('companies/:company/settings') @RequirePermissions('portal.client.manage') settings(@Param('company') company: string) { return this.office.settings(company); }
  @Put('companies/:company/settings') @RequirePermissions('portal.client.manage') setSettings(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.office.setPayrollDay(req.user!.id, company, parse(z.object({payrollDay: z.number().int().min(1).max(28)}).strict(), body).payrollDay); }
  @Post('companies/:company/benefits') @RequirePermissions('portal.client.manage') addBenefit(@Req() req: User, @Param('company') company: string, @Body() body: unknown) { return this.office.addBenefit(req.user!.id, company, parse(benefitSchema, body)); }
  @Patch('benefits/:id') @RequirePermissions('portal.client.manage') toggle(@Param('id') id: string, @Body() body: unknown) { return this.office.toggleBenefit(id, parse(z.object({active: z.boolean()}).strict(), body).active); }
}

/** Page of the candidate, without sign-in. The token comes in the body, so it is never part of an address. */
@Controller('public/admission')
@SkipTenant('public')
export class CandidateController {
  private readonly recent = new Map<string, {until: number; count: number}>();
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool, private readonly pii: PayrollPiiCryptoService) {}
  private hash(ip: string, body: unknown) {
    const now = Date.now();
    for (const [key, value] of this.recent) if (value.until <= now) this.recent.delete(key);
    const window = this.recent.get(ip) ?? {until: now + 600_000, count: 0};
    if (window.count >= 30 || this.recent.size >= 10_000) throw new HttpException('Muitas tentativas. Tente de novo em alguns minutos.', HttpStatus.TOO_MANY_REQUESTS);
    window.count++; this.recent.set(ip, window);
    const token = (body as {token?: unknown} | null)?.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new BadRequestException('Link inválido.');
    return createHash('sha256').update(token).digest('hex');
  }
  private gone(): never { throw new NotFoundException('Este link venceu ou já foi usado. Peça outro à empresa.'); }
  @Public() @Post('open')
  async open(@Ip() ip: string, @Body() body: unknown) {
    const row = (await this.pool.query<{company: string; expires_at: Date}>('SELECT * FROM core.portal_link_open($1)', [this.hash(ip, body)])).rows[0];
    return row ? {company: row.company, expiresAt: row.expires_at} : this.gone();
  }
  @Public() @Post('submit')
  async submit(@Ip() ip: string, @Body() body: unknown) {
    const hash = this.hash(ip, body), data = parse(candidateSchema, (body as {data?: unknown}).data);
    const done = (await this.pool.query<{done: boolean}>('SELECT core.portal_link_submit($1,$2) AS done', [hash, this.pii.encrypt(JSON.stringify(data))])).rows[0]?.done;
    return done ? {received: true} : this.gone();
  }
}
