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
import { SKIP_TENANT_KEY } from '../decorators/skip-tenant.decorator.js';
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
    const skipTenant = this.reflector.getAllAndOverride<boolean>(SKIP_TENANT_KEY, [
      context.getHandler(),
      context.getClass()
    ]);
    if (skipTenant) return next.handle();

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException('Authentication is required before tenant selection.');

    const rawTenantId = request.headers['x-tenant-id'];
    if (typeof rawTenantId !== 'string' || !UUID_PATTERN.test(rawTenantId)) {
      throw new BadRequestException('Send a valid tenant UUID in the X-Tenant-Id header.');
    }

    if (env.ORBE_DEPLOYMENT_MODE === 'dedicated' && rawTenantId !== env.ORBE_ALLOWED_TENANT_ID) {
      throw new ForbiddenException('This dedicated ORBE instance is not assigned to the requested tenant.');
    }

    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass()
    ]) ?? [];
    const requiredFeatures = this.reflector.getAllAndOverride<string[]>(REQUIRED_FEATURES_KEY, [
      context.getHandler(),
      context.getClass()
    ]) ?? [];

    return from(
      this.tenantDatabase.withTenantContext(request.user.id, rawTenantId, async () => {
        if (requiredPermissions.length > 0) {
          const result = await this.tenantDatabase.query<{ permission_count: number }>(
            `SELECT count(DISTINCT p.code)::int AS permission_count
               FROM core.membership_roles mr
               JOIN core.roles r ON r.id = mr.role_id
               JOIN core.role_permissions rp ON rp.role_id = r.id
               JOIN core.permissions p ON p.id = rp.permission_id
              WHERE mr.tenant_id = $1
                AND mr.user_id = $2
                AND p.code = ANY($3::text[])
                AND (mr.department_code IN ('ALL','ADMIN')
                  OR ((p.code LIKE 'fiscal.%' OR p.code LIKE 'tax.%') AND mr.department_code='FISCAL')
                  OR (p.code LIKE 'accounting.%' AND mr.department_code='ACCOUNTING')
                  OR (p.code LIKE 'payroll.%' AND mr.department_code='PAYROLL')
                  OR (p.code LIKE 'corporate.%' AND mr.department_code='CORPORATE')
                  OR (p.code='engine.rules.read' AND mr.department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE'))
                  OR (p.code LIKE 'support.%' AND mr.department_code IN ('SUPPORT','ALL','ADMIN'))
                  OR (p.code LIKE 'quality.%' AND mr.department_code IN ('QUALITY','FISCAL','ACCOUNTING','PAYROLL','CORPORATE','ALL','ADMIN'))
                  OR (p.code LIKE 'expansion.%' AND mr.department_code IN ('EXPANSION','FINANCE','ACCOUNTING','ALL','ADMIN'))
                  OR (p.code LIKE 'portfolio.%' AND mr.department_code IN ('EXPANSION','FINANCE','ACCOUNTING','ALL','ADMIN'))
                  OR ((p.code LIKE 'workflow.%' OR p.code IN ('documents.read','documents.write','documents.download')) AND mr.department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE')))`,
            [rawTenantId, request.user!.id, requiredPermissions]
          );
          const granted = result.rows[0]?.permission_count ?? 0;
          if (granted !== new Set(requiredPermissions).size) {
            throw new ForbiddenException('The user does not have the required permission for this operation.');
          }
        }
        if (requiredFeatures.length > 0) {
          const featureResult = await this.tenantDatabase.query<{ allowed_count: number }>(
            `SELECT count(*)::int AS allowed_count
               FROM unnest($1::text[]) AS required(code)
              WHERE saas.has_feature(required.code)`,
            [requiredFeatures]
          );
          if ((featureResult.rows[0]?.allowed_count ?? 0) !== new Set(requiredFeatures).size) {
            throw new ForbiddenException('The current subscription does not include the required feature.');
          }
        }
        return lastValueFrom(next.handle());
      })
    );
  }
}
