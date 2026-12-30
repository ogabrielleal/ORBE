import { Module } from '@nestjs/common';
import { AiService } from '../ai/ai.service.js';
import { LegalAskController, LegalPlatformController, LegalSearchController } from '../legal/legal.controller.js';
import { LegalService } from '../legal/legal.service.js';
import { MonitorService } from './monitor.service.js';
import { MonitoringController, WebTimesController } from './monitoring.controller.js';

/** Performance of the system, laws in force and the controlled use of AI over them. */
@Module({
  controllers: [MonitoringController, WebTimesController, LegalPlatformController, LegalSearchController, LegalAskController],
  providers: [MonitorService, LegalService, AiService]
})
export class MonitoringModule {}
