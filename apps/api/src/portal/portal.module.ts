import { Module } from '@nestjs/common';
import { EnginesModule } from '../engines/engines.module.js';
import { OfficialIntegrationsModule } from '../official/official-integrations.module.js';
import { ProductionModule } from '../production/production.module.js';
import { CandidateController, ClientPortalController, PortalOfficeController } from './portal.controllers.js';
import { PortalOfficeService } from './portal-office.service.js';
import { PortalMailService } from './portal-mail.service.js';
import { PortalReportsService } from './portal-reports.service.js';
import { PortalRequestsService } from './portal-requests.service.js';
import { PortalService } from './portal.service.js';

@Module({
  imports: [ProductionModule, EnginesModule, OfficialIntegrationsModule],
  controllers: [ClientPortalController, PortalOfficeController, CandidateController],
  providers: [PortalService, PortalRequestsService, PortalOfficeService, PortalReportsService, PortalMailService]
})
export class ClientPortalModule {}
