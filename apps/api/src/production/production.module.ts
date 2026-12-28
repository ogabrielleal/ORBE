import { SiegController } from './sieg.js';
import { Module } from '@nestjs/common';
import { PortalController } from './portal.controller.js';
import { DocumentsController } from './documents.controller.js';
import { WorkflowController } from './workflow.controller.js';
import { ProductionService } from './production.service.js';
import { DOCUMENT_STORAGE, documentStorageProvider } from './storage/document-storage.factory.js';
import { SlaMonitorService } from './sla-monitor.service.js';
import { ClamAvScannerService } from './antivirus/clamav-scanner.service.js';

@Module({
  controllers: [SiegController, PortalController, DocumentsController, WorkflowController],
  providers: [ProductionService, documentStorageProvider, SlaMonitorService, ClamAvScannerService],
  exports: [ProductionService, DOCUMENT_STORAGE]
})
export class ProductionModule {}
