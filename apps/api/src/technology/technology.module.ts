import { Module } from '@nestjs/common';
import { TechnologyController, PartnerTechnologyController } from './technology.controller.js';
import { TechnologyService } from './technology.service.js';
import { TechnologyAutomationService } from './technology-automation.service.js';
import { NotificationWorkerService } from './notification-worker.service.js';
import { BiReportWorkerService } from './bi-report-worker.service.js';
import { IntegrationOutboxWorkerService } from './integration-outbox-worker.service.js';
@Module({controllers:[TechnologyController,PartnerTechnologyController],providers:[TechnologyService,TechnologyAutomationService,NotificationWorkerService,BiReportWorkerService,IntegrationOutboxWorkerService],exports:[TechnologyService]})
export class TechnologyModule {}
