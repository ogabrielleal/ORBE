import { Module } from '@nestjs/common';
import { ClientAccountsController } from './client-accounts.controller.js';
import { ClientAccountsService } from './client-accounts.service.js';
import { EstablishmentsController } from './establishments.controller.js';
import { EstablishmentsService } from './establishments.service.js';
import { ProfilesController } from './profiles.controller.js';
import { CompanyLookupController } from './company-lookup.js';
import { PortfolioAdminService } from './portfolio-admin.service.js';

@Module({
  controllers: [ClientAccountsController, EstablishmentsController, ProfilesController, CompanyLookupController],
  providers: [ClientAccountsService, EstablishmentsService, PortfolioAdminService]
})
export class PortfolioModule {}
