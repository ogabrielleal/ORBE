import { ServiceInquiriesController } from './service-inquiries.controller.js';
import { Module } from '@nestjs/common';
import { PlatformAdminController } from './platform-admin.controller.js';
import { PlatformAdminService } from './platform-admin.service.js';
import { FoundationController } from './foundation.controller.js';
import { FoundationService } from './foundation.service.js';
import { InvitationAcceptanceController } from './invitation-acceptance.controller.js';
import { InvitationAcceptanceService } from './invitation-acceptance.service.js';
@Module({ controllers: [ServiceInquiriesController, PlatformAdminController, FoundationController, InvitationAcceptanceController], providers: [PlatformAdminService, FoundationService, InvitationAcceptanceService] })
export class AdminModule {}
