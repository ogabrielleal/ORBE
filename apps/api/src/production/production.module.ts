import { CompanySetupController } from './company-setup.js';
import { SiegOAuth } from './sieg-oauth.js';
import { EnginesModule } from '../engines/engines.module.js';
import { SiegSync,SiegSyncController } from './sieg-sync.js';
import { SiegController,SiegGateway } from './sieg.js';
import { Module } from '@nestjs/common';
import { PortalController } from './portal.controller.js';
import { DocumentsController } from './documents.controller.js';
import { WorkflowController } from './workflow.controller.js';
import { ProductionService } from './production.service.js';
import { DOCUMENT_STORAGE, documentStorageProvider } from './storage/document-storage.factory.js';
import { SlaMonitorService } from './sla-monitor.service.js';
import { ClamAvScannerService } from './antivirus/clamav-scanner.service.js';

@Module({
  imports: [EnginesModule],
  controllers: [CompanySetupController, SiegSyncController, SiegController, PortalController, DocumentsController, WorkflowController],
  providers: [SiegGateway, SiegSync, SiegOAuth, ProductionService, documentStorageProvider, SlaMonitorService, ClamAvScannerService],
  exports: [ProductionService, DOCUMENT_STORAGE]
})
export class ProductionModule {}
