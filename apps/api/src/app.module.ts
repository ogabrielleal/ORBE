import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { DatabaseModule } from './database/database.module.js';
import { IdentityModule } from './identity/identity.module.js';
import { TenantsModule } from './tenants/tenants.module.js';
import { PortfolioModule } from './portfolio/portfolio.module.js';
import { ModulesModule } from './modules/modules.module.js';
import { AdminModule } from './admin/admin.module.js';
import { ProductionModule } from './production/production.module.js';
import { EnginesModule } from './engines/engines.module.js';
import { ManagementModule } from './management/management.module.js';
import { TechnologyModule } from './technology/technology.module.js';
import { ExpansionModule } from './expansion/expansion.module.js';
import { SaasBillingModule } from './saas/saas-billing.module.js';
import { MonitoringModule } from './monitoring/monitoring.module.js';
import { ClientPortalModule } from './portal/portal.module.js';
import { HealthController } from './health/health.controller.js';
import { OfficialIntegrationsModule } from './official/official-integrations.module.js';
import { OidcAuthGuard } from './common/guards/oidc-auth.guard.js';
import { TenantContextInterceptor } from './common/interceptors/tenant-context.interceptor.js';

@Module({
  imports: [DatabaseModule, IdentityModule, TenantsModule, PortfolioModule, ModulesModule, AdminModule, ProductionModule, EnginesModule, ManagementModule, TechnologyModule, ExpansionModule, SaasBillingModule, OfficialIntegrationsModule, MonitoringModule, ClientPortalModule],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: OidcAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor }
  ]
})
export class AppModule {}
