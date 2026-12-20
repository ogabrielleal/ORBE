import { Module } from '@nestjs/common';
import { SupportController, QualityController, CompanyFinanceController, InternalHrController, InternalItsmController } from './management.controller.js';
import { ManagementService } from './management.service.js';
import { ProductionModule } from '../production/production.module.js';
import { ManagementAutomationService } from './management-automation.service.js';
@Module({imports:[ProductionModule],controllers:[SupportController,QualityController,CompanyFinanceController,InternalHrController,InternalItsmController],providers:[ManagementService,ManagementAutomationService],exports:[ManagementService]})
export class ManagementModule {}
