import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { SaasBillingService } from './saas-billing.service.js';

@Controller('platform/saas')
@SkipTenant('platform')
export class SaasAdminController {
  constructor(private readonly s: SaasBillingService) {}
  @Get('dashboard') dashboard(@Req() r:AuthenticatedRequest){return this.s.dashboard(r.user!.id);}
  @Get('features') features(@Req() r:AuthenticatedRequest){return this.s.listFeatures(r.user!.id);}
  @Get('plans') plans(@Req() r:AuthenticatedRequest){return this.s.listPlans(r.user!.id);}
  @Post('plans') createPlan(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createPlan(r.user!.id,b);}
  @Post('plans/:id/versions') createPlanVersion(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.createPlanVersion(r.user!.id,id,b);}
  @Post('plan-versions/:id/publish') publishPlanVersion(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.publishPlanVersion(r.user!.id,id);}
  @Post('plans/:id/archive') archivePlan(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.archivePlan(r.user!.id,id);}
  @Get('addons') addons(@Req() r:AuthenticatedRequest){return this.s.listAddons(r.user!.id);}
  @Get('promo-codes') promoCodes(@Req() r:AuthenticatedRequest){return this.s.listPromoCodes(r.user!.id);}
  @Post('addons') createAddon(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createAddon(r.user!.id,b);}
  @Post('addons/:id/versions') createAddonVersion(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.createAddonVersion(r.user!.id,id,b);}
  @Post('addon-versions/:id/publish') publishAddonVersion(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.publishAddonVersion(r.user!.id,id);}
  @Post('plan-versions/:planVersionId/addons/:addonId') linkAddon(@Req() r:AuthenticatedRequest,@Param('planVersionId') planVersionId:string,@Param('addonId') addonId:string){return this.s.linkAddon(r.user!.id,planVersionId,addonId);}
  @Post('promo-codes') createPromo(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.createPromoCode(r.user!.id,b);}
  @Get('subscriptions') subscriptions(@Req() r:AuthenticatedRequest,@Query('limit') n?:string){return this.s.listSubscriptions(r.user!.id,Number(n??100));}
  @Post('tenants/:tenantId/subscription') createSubscription(@Req() r:AuthenticatedRequest,@Param('tenantId') tenantId:string,@Body() b:any){return this.s.createSubscription(r.user!.id,tenantId,b);}
  @Post('subscriptions/:id/change-plan') changePlan(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.changeSubscriptionPlan(r.user!.id,id,b.planVersionId);}
  @Post('subscriptions/:id/cancel') cancel(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.cancelSubscription(r.user!.id,id,b.atPeriodEnd!==false);}
  @Post('subscriptions/:id/pause') pause(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.setSubscriptionStatus(r.user!.id,id,'paused');}
  @Post('subscriptions/:id/resume') resume(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.setSubscriptionStatus(r.user!.id,id,'active');}
  @Post('subscriptions/:id/addons') addAddon(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.addSubscriptionAddon(r.user!.id,id,b.addonVersionId,Number(b.quantity??1));}
  @Post('subscription-addons/:id/remove') removeAddon(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.removeSubscriptionAddon(r.user!.id,id);}
  @Post('subscriptions/:id/invoices') generateInvoice(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.generateInvoice(r.user!.id,id,b);}
  @Post('billing-cycle/run') runCycle(@Req() r:AuthenticatedRequest){return this.s.runBillingCycle(r.user!.id);}
  @Get('billing-cycle/runs') cycleRuns(@Req() r:AuthenticatedRequest,@Query('limit') n?:string){return this.s.listBillingCycleRuns(r.user!.id,Number(n??30));}
  @Get('invoices') invoices(@Req() r:AuthenticatedRequest,@Query('limit') n?:string){return this.s.listInvoices(r.user!.id,Number(n??100));}
  @Get('payment-attempts') paymentAttempts(@Req() r:AuthenticatedRequest,@Query('limit') n?:string){return this.s.listPaymentAttempts(r.user!.id,Number(n??100));}
  @Get('payment-refunds') paymentRefunds(@Req() r:AuthenticatedRequest,@Query('limit') n?:string){return this.s.listPaymentRefunds(r.user!.id,Number(n??100));}
  @Post('invoices/:id/tax-document') taxDocument(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.registerTaxDocument(r.user!.id,id,b);}
  @Post('invoices/:id/void') voidInvoice(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.voidInvoice(r.user!.id,id,b.reason);}
  @Post('payment-attempts/:id/settle') settle(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:any){return this.s.settleManualPayment(r.user!.id,id,b.reason);}
  @Get('usage') usage(@Req() r:AuthenticatedRequest,@Query('tenantId') tenantId?:string){return this.s.listUsage(r.user!.id,tenantId);}
}

@Controller('tenants/current/billing')
export class SaasPartnerController {
  constructor(private readonly s:SaasBillingService){}
  @Get('plans') @RequirePermissions('billing.read') plans(){return this.s.partnerPlans();}
  @Get('subscription') @RequirePermissions('billing.read') subscription(){return this.s.currentSubscription();}
  @Get('addons') @RequirePermissions('billing.read') addons(){return this.s.partnerAvailableAddons();}
  @Get('addons/active') @RequirePermissions('billing.read') activeAddons(){return this.s.partnerActiveAddons();}
  @Post('addons/:id/remove') @RequirePermissions('billing.manage') removeAddon(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.s.partnerRemoveAddon(r.user!.id,id);}
  @Post('addons') @RequirePermissions('billing.manage') addAddon(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.partnerAddAddon(r.user!.id,b.addonVersionId,Number(b.quantity??1));}
  @Get('invoices') @RequirePermissions('billing.read') invoices(@Query('limit') n?:string){return this.s.partnerInvoices(Number(n??100));}
  @Get('invoices/:id') @RequirePermissions('billing.read') invoice(@Param('id') id:string){return this.s.partnerInvoice(id);}
  @Get('entitlements') @RequirePermissions('billing.read') entitlements(){return this.s.partnerEntitlements();}
  @Get('usage') @RequirePermissions('billing.read') usage(@Query('from') from?:string,@Query('to') to?:string){return this.s.partnerUsage(from,to);}
  @Post('usage') @RequirePermissions('billing.usage.write') usageEvent(@Req() r:AuthenticatedRequest,@Headers('idempotency-key') key:string,@Body() b:any){return this.s.recordUsage(r.user!.id,b,key);}
  @Post('change-plan') @RequirePermissions('billing.manage') changePlan(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.requestPlanChange(r.user!.id,b.planVersionId);}
  @Post('pix/cancel') @RequirePermissions('billing.manage') stopPix(){return this.s.stopPix();}
  @Post('cancel') @RequirePermissions('billing.manage') cancel(@Req() r:AuthenticatedRequest,@Body() b:any){return this.s.partnerCancel(r.user!.id,b.atPeriodEnd!==false);}
  @Post('invoices/:id/checkout') @RequirePermissions('billing.manage') checkout(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Headers('idempotency-key') key:string){return this.s.createCheckout(r.user!.id,id,key);}
  @Get('payment-methods') @RequirePermissions('billing.read') paymentMethods(){return this.s.listPaymentMethods();}
  @Post('payment-methods') @RequirePermissions('billing.manage') savePaymentMethod(@Body() b:any){return this.s.savePaymentMethod(b);}
  @Post('payment-methods/:id/revoke') @RequirePermissions('billing.manage') revokePaymentMethod(@Param('id') id:string){return this.s.revokePaymentMethod(id);}
}

@Controller('public/saas/webhooks')
@SkipTenant('public')
export class SaasWebhookController {
  constructor(private readonly s:SaasBillingService){}
  @Post('mercado-pago') @Public()
  mercadoPago(@Req() req:AuthenticatedRequest & {rawBody?:Buffer},@Headers('x-signature') signature:string,@Headers('x-request-id') requestId:string,@Body() body:any){
    const dataId=String(body?.data?.id??req.query['data.id']??'');
    const eventId=String(body?.id??`${body?.type??'payment'}:${dataId}`);
    const valid=this.s.verifyMercadoPagoSignature(dataId,signature??'',requestId??'');
    return this.s.handleMercadoPagoWebhook({dataId,eventId,signatureValid:valid,rawBody:req.rawBody??Buffer.from(JSON.stringify(body??{})),payload:body??{}});
  }
}
