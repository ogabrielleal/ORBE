import { Module } from '@nestjs/common';
import { SaasAdminController, SaasPartnerController, SaasWebhookController } from './saas-billing.controller.js';
import { SaasBillingService } from './saas-billing.service.js';
import { SaasBillingWorkerService } from './saas-billing-worker.service.js';

@Module({
  controllers: [SaasAdminController,SaasPartnerController,SaasWebhookController],
  providers: [SaasBillingService,SaasBillingWorkerService],
  exports: [SaasBillingService]
})
export class SaasBillingModule {}
