import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
  UnauthorizedException
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { env } from '../../config/env.js';
import { TenantDatabaseService } from '../../database/tenant-database.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { MEMBER_ACCESS_KEY, SKIP_TENANT_KEY, type GlobalScope } from '../decorators/skip-tenant.decorator.js';
import { REQUIRED_PERMISSIONS_KEY } from '../decorators/require-permissions.decorator.js';
import { REQUIRED_FEATURES_KEY } from '../decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantDatabase: TenantDatabaseService
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const targets = [context.getHandler(), context.getClass()];
    const scopes = this.reflector.getAll<GlobalScope[]>(SKIP_TENANT_KEY, targets).filter(Boolean);
    const scope = scopes[0];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets) === true;
    const member = this.reflector.getAllAndOverride<boolean>(MEMBER_ACCESS_KEY, targets) === true;
    const permissions = this.reflector.getAllAndMerge<string[]>(REQUIRED_PERMISSIONS_KEY, targets);
    const features = this.reflector.getAllAndMerge<string[]>(REQUIRED_FEATURES_KEY, targets);
    if (scopes.length > 1 || isPublic !== (scope === 'public') ||
        (scope && (permissions.length || features.length || member)) ||
        (!scope && !member && !permissions.length)) {
      throw new ForbiddenException('Política de acesso ausente ou incompatível.');
    }

    if (scope === 'public') return next.handle();
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException('Autenticação necessária.');
    if (scope === 'identity') return next.handle();
    if (scope === 'platform') {
      const userId = request.user.id;
      return from(this.tenantDatabase.assertPlatformAdmin(userId).then(() => lastValueFrom(next.handle())));
    }
    if (scope) throw new ForbiddenException('Escopo de acesso inválido.');

    const rawTenantId = request.headers['x-tenant-id'];
    if (typeof rawTenantId !== 'string' || !UUID_PATTERN.test(rawTenantId)) {
      throw new BadRequestException('Send a valid tenant UUID in the X-Tenant-Id header.');
    }

    if (env.ORBE_DEPLOYMENT_MODE === 'dedicated' && rawTenantId !== env.ORBE_ALLOWED_TENANT_ID) {
      throw new ForbiddenException('This dedicated ORBE instance is not assigned to the requested tenant.');
    }

    return from(this.tenantDatabase.withTenantContext(
      request.user.id, rawTenantId, () => lastValueFrom(next.handle()), { permissions, features }
    ));
  }
}
