import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { AiService } from '../ai/ai.service.js';
import { MemberAccess, SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { LegalService, supported } from './legal.service.js';

@SkipTenant('platform')
@Controller('platform/technology/legal')
export class LegalPlatformController {
  constructor(private readonly legal: LegalService) {}
  @Get() list(@Req() request: AuthenticatedRequest) { return this.legal.list(request.user!.id); }
  @Post('sources/:id/collect') @HttpCode(200)
  collect(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) { return this.legal.collect(request.user!.id, id); }
  @Get('versions/:id')
  version(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) { return this.legal.version(request.user!.id, id); }
  @Post('versions/:id/review') @HttpCode(200)
  review(@Req() request: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, string>) {
    return this.legal.review(request.user!.id, id, body as never);
  }
}

/** The laws are public, so any member of the office can consult them. */
@Controller('tenants/current/legal')
export class LegalSearchController {
  constructor(private readonly legal: LegalService, private readonly ai: AiService) {}
  @MemberAccess()
  @Get('search')
  async search(@Query('q') question: string, @Query('day') day: string, @Query('state') state?: string) {
    const results = await this.legal.search(question, {day, state: state || undefined, limit: 12});
    return {ai: this.ai.enabled, results: results.map(({score: _score, ...found}) => ({...found, strong: supported(found)}))};
  }
}

/**
 * The scope is the identity because the office transaction cannot stay open while the model answers.
 * AiService checks the membership and the fiscal permission in its own short transactions.
 */
@SkipTenant('identity')
@Controller('legal/ask')
export class LegalAskController {
  constructor(private readonly ai: AiService) {}
  @Post() @HttpCode(200)
  ask(@Req() request: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    const tenant = request.headers['x-tenant-id'];
    if (typeof tenant !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenant)) throw new BadRequestException('Escritório inválido.');
    const {question, day, state, regime} = body ?? {};
    if (typeof question !== 'string' || typeof day !== 'string' || (state !== undefined && typeof state !== 'string')
      || (regime !== undefined && !['SIMPLES', 'PRESUMIDO', 'REAL'].includes(String(regime)))) throw new BadRequestException('Pergunta inválida.');
    return this.ai.ask(request.user!.id, tenant, {question, day, state: state || undefined, regime: regime as string | undefined});
  }
}
