import { InterPix } from './inter-pix.js';
import { PixCheckoutService } from './pix-checkout.service.js';
import { PixCheckoutController } from './pix-checkout.controller.js';
import { Module } from '@nestjs/common';
import { SaasAdminController, SaasPartnerController, SaasWebhookController } from './saas-billing.controller.js';
import { SaasBillingService } from './saas-billing.service.js';
import { SaasBillingWorkerService } from './saas-billing-worker.service.js';

@Module({
  controllers: [PixCheckoutController,SaasAdminController,SaasPartnerController,SaasWebhookController],
  providers: [InterPix,PixCheckoutService,SaasBillingService,SaasBillingWorkerService],
  exports: [SaasBillingService]
})
export class SaasBillingModule {}
