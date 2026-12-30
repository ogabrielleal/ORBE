import { paymentStatus, paymentStep } from './mercado-pago-payment.js';
import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { env } from '../config/env.js';
import { addBillingInterval, calculateInvoiceTotals, calculateMeteredOverage, promoDiscountApplies, verifyMercadoPagoSignature } from './saas-billing.rules.js';

type Input = Record<string, unknown>;
type Interval = 'month' | 'year';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const str = (v: unknown, min=1, max=500): string => {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) throw new BadRequestException(`Texto deve ter entre ${min} e ${max} caracteres.`);
  return v.trim();
};
const int = (v: unknown, name: string, zero=false): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || (zero ? n < 0 : n <= 0)) throw new BadRequestException(`${name} deve ser um inteiro ${zero ? 'não negativo' : 'positivo'}.`);
  return n;
};
const json = (v: unknown) => JSON.stringify(v ?? {});
const limit = (n: number, fallback=100) => Math.max(1, Math.min(Number.isFinite(n) ? Math.trunc(n) : fallback, 500));
const addInterval = (date: Date, interval: Interval) => addBillingInterval(date, interval);
const addDays = (date: Date, days: number) => new Date(date.getTime()+days*86400000);

// The database runs in UTC. Without the time zone an invoice would become overdue at 21:00 of its due date.
const today="(now() AT TIME ZONE 'America/Sao_Paulo')::date";
const localDay=(date:Date)=>date.toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
interface WebhookInput{dataId:string;eventId:string;signatureValid:boolean;rawBody:Buffer;payload:Input}
interface ProviderPayment{id:string|number;status:string;external_reference:string;transaction_amount:number;transaction_amount_refunded?:number;status_detail?:string|null;payment_type_id?:string|null;refund_id?:string|number}

@Injectable()
export class SaasBillingService {
  constructor(private readonly db: TenantDatabaseService) {}
  private tenant() { return this.db.currentTenantId(); }
  private async admin<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    return this.db.withUserContext(userId, async () => {
      const r=await this.db.query<{allowed:boolean}>('SELECT core.is_platform_admin() AS allowed');
      if (!r.rows[0]?.allowed) throw new ForbiddenException('Acesso restrito à administração global do ORBE.');
      return fn();
    });
  }
  private async event(tenantId: string, subscriptionId: string, actor: string|null, code: string, details: Input={}) {
    await this.db.query(`INSERT INTO saas.subscription_events(tenant_id,subscription_id,actor_user_id,event_code,details)
      VALUES($1,$2,$3,$4,$5::jsonb)`,[tenantId,subscriptionId,actor,code,json(details)]);
  }
  private async audit(tenantId: string|null, actor: string|null, code: string, type: string, id: string, details: Input={}) {
    if (tenantId) await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[tenantId,actor,code,type,id,json(details)]);
  }
  private async applyLimits(tenantId: string, versionId: string) {
    await this.db.query('SELECT saas.apply_subscription_limits($1,$2)',[tenantId,versionId]);
  }
  private encryptProviderReference(value:string) {
    const secret=env.ORBE_BILLING_ENCRYPTION_KEY??'';
    if(!secret)throw new ServiceUnavailableException('ORBE_BILLING_ENCRYPTION_KEY não está configurada.');
    const key=Buffer.from(secret,'base64');
    if(key.length!==32)throw new ServiceUnavailableException('ORBE_BILLING_ENCRYPTION_KEY deve conter uma chave base64 de 32 bytes.');
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
    const tag=cipher.getAuthTag();
    const hash=createHmac('sha256',key).update(value).digest('hex');
    return {encrypted:`enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`,hash};
  }
  private async platformEvent(actor:string,code:string,type:string,id:string,details:Input={}) {
    await this.db.query(`INSERT INTO saas.platform_events(actor_user_id,event_code,entity_type,entity_id,details)
      VALUES($1,$2,$3,$4,$5::jsonb)`,[actor,code,type,id,json(details)]);
  }
  private async notifyTenantAdmins(tenantId:string,eventType:string,payload:Input,idempotencyKey:string) {
    const recipients=await this.db.query<any>(`SELECT DISTINCT tm.user_id FROM core.tenant_memberships tm
      JOIN core.membership_roles mr ON mr.tenant_id=tm.tenant_id AND mr.user_id=tm.user_id
      JOIN core.roles r ON r.id=mr.role_id
      WHERE tm.tenant_id=$1 AND tm.status='active' AND r.code='partner-admin'`,[tenantId]);
    for(const recipient of recipients.rows){
      const pref=await this.db.query<any>(`SELECT enabled FROM notifications.preferences WHERE user_id=$1 AND channel='in_app' AND event_type IN ($2,'*') ORDER BY CASE WHEN event_type=$2 THEN 0 ELSE 1 END LIMIT 1`,[recipient.user_id,eventType]);
      if(pref.rowCount&&!requiredRow(pref).enabled)continue;
      const event=await this.db.query<any>(`INSERT INTO notifications.events(tenant_id,recipient_user_id,event_type,payload,idempotency_key)
        VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,[tenantId,recipient.user_id,eventType,json(payload),`${idempotencyKey}:${recipient.user_id}`]);
      if(!event.rowCount)continue;
      await this.db.query(`INSERT INTO notifications.deliveries(event_id,channel) VALUES($1,'in_app') ON CONFLICT(event_id,channel) DO NOTHING`,[requiredRow(event).id]);
      await this.db.query(`INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
        VALUES('notification.delivery.requested','notification_event',$1,$2::jsonb)
        ON CONFLICT(event_type,aggregate_type,aggregate_id) DO NOTHING`,[requiredRow(event).id,json({notificationEventId:requiredRow(event).id,channel:'in_app'})]);
    }
  }

  // Platform catalog, pricing and plan governance.
  dashboard(userId: string) { return this.admin(userId,async()=>{
    const r=await this.db.query<any>(`WITH subs AS (
      SELECT s.status,pv.amount_cents,pv.billing_interval FROM saas.subscriptions s JOIN saas.plan_versions pv ON pv.id=s.plan_version_id
      WHERE s.status IN ('trialing','active','past_due')
    ), sm AS (SELECT count(*) FILTER(WHERE status='active')::int active_subscriptions,
      count(*) FILTER(WHERE status='trialing')::int trials,count(*) FILTER(WHERE status='past_due')::int past_due,
      COALESCE(sum(CASE WHEN billing_interval='year' THEN amount_cents/12.0 ELSE amount_cents END) FILTER(WHERE status IN ('active','past_due')),0)::bigint mrr_cents FROM subs),
    churn AS (SELECT count(*)::int canceled_this_month FROM saas.subscriptions WHERE status='canceled' AND canceled_at>=date_trunc('month',now())),
    im AS (SELECT COALESCE(sum(total_cents+late_fee_cents+interest_cents-paid_cents) FILTER(WHERE status IN ('open','overdue')),0)::bigint open_receivables_cents,
      COALESCE(sum(paid_cents) FILTER(WHERE paid_at>=date_trunc('month',now())),0)::bigint collected_month_cents,
      count(*) FILTER(WHERE status='overdue')::int overdue_invoices FROM saas.invoices)
    SELECT sm.*,im.*,churn.canceled_this_month,(sm.mrr_cents*12)::bigint arr_cents,
      CASE WHEN sm.active_subscriptions+sm.past_due>0 THEN (sm.mrr_cents/(sm.active_subscriptions+sm.past_due))::bigint ELSE 0 END arpu_cents,
      CASE WHEN sm.active_subscriptions+sm.past_due+churn.canceled_this_month>0 THEN round(churn.canceled_this_month*10000.0/(sm.active_subscriptions+sm.past_due+churn.canceled_this_month))::int ELSE 0 END churn_rate_bps,
      CASE WHEN churn.canceled_this_month>0 AND sm.active_subscriptions+sm.past_due>0 THEN ((sm.mrr_cents/(sm.active_subscriptions+sm.past_due))*((sm.active_subscriptions+sm.past_due+churn.canceled_this_month)::numeric/churn.canceled_this_month))::bigint ELSE 0 END ltv_estimate_cents
      FROM sm CROSS JOIN im CROSS JOIN churn`);
    return r.rows[0];
  }); }
  listFeatures(userId: string) { return this.admin(userId,async()=>(await this.db.query(`SELECT * FROM saas.features ORDER BY code`)).rows); }
  listPlans(userId: string) { return this.admin(userId,async()=>(await this.db.query(`SELECT p.*,COALESCE(jsonb_agg(jsonb_build_object('id',v.id,'version',v.version,
    'interval',v.billing_interval,'currency',v.currency,'amountCents',v.amount_cents,'trialDays',v.trial_days,'status',v.status)
    ORDER BY v.version DESC) FILTER(WHERE v.id IS NOT NULL),'[]'::jsonb) versions
    FROM saas.plans p LEFT JOIN saas.plan_versions v ON v.plan_id=p.id GROUP BY p.id ORDER BY p.created_at DESC`)).rows); }
  async createPlan(userId: string, b: Input) {
    const code=str(b.code,2,60).toLowerCase(); if(!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(code)) throw new BadRequestException('Código inválido.');
    return this.admin(userId,async()=>{const r=await this.db.query(`INSERT INTO saas.plans(code,name,description,is_public,created_by)
      VALUES($1,$2,$3,$4,$5) RETURNING *`,[code,str(b.name,2,120),typeof b.description==='string'?b.description:null,b.isPublic!==false,userId]);
      await this.platformEvent(userId,'saas.plan.created','saas_plan',requiredRow(r).id,{code}); return r.rows[0];});
  }
  async createPlanVersion(userId: string, planId: string, b: Input) {
    if(!UUID.test(planId)) throw new BadRequestException('ID de plano inválido.');
    const interval=b.interval==='year'?'year':b.interval==='month'?'month':null; if(!interval) throw new BadRequestException('Intervalo inválido.');
    const currency=typeof b.currency==='string'?b.currency.toUpperCase():'BRL'; if(!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Moeda inválida.');
    const features=Array.isArray(b.features)?b.features as Input[]:[];
    const trialDays=int(b.trialDays??0,'trialDays',true), graceDays=int(b.graceDays??7,'graceDays',true), taxRate=int(b.taxRateBps??0,'taxRateBps',true), lateFeeBps=int(b.lateFeeBps??0,'lateFeeBps',true), lateFeeFixedCents=int(b.lateFeeFixedCents??0,'lateFeeFixedCents',true), dailyInterestBps=int(b.dailyInterestBps??0,'dailyInterestBps',true);
    if(trialDays>90||graceDays>30||taxRate>10000||lateFeeBps>10000||dailyInterestBps>1000)throw new BadRequestException('Trial, carência ou taxa fora do limite permitido.');
    return this.admin(userId,async()=>{
      if(!(await this.db.query('SELECT id FROM saas.plans WHERE id=$1',[planId])).rowCount) throw new NotFoundException('Plano não encontrado.');
      const n=await this.db.query<{v:number}>(`SELECT COALESCE(max(version),0)+1 v FROM saas.plan_versions WHERE plan_id=$1`,[planId]);
      const r=await this.db.query<any>(`INSERT INTO saas.plan_versions(plan_id,version,billing_interval,currency,amount_cents,trial_days,grace_days,
        tax_rate_bps,late_fee_bps,late_fee_fixed_cents,daily_interest_bps,max_users,max_client_accounts,max_establishments,max_storage_bytes,metadata,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17) RETURNING *`,
      [planId,requiredRow(n).v,interval,currency,int(b.amountCents,'amountCents',true),trialDays,graceDays,
       taxRate,lateFeeBps,lateFeeFixedCents,dailyInterestBps,int(b.maxUsers??10,'maxUsers'),int(b.maxClientAccounts??100,'maxClientAccounts'),
       int(b.maxEstablishments??300,'maxEstablishments'),int(b.maxStorageBytes??10737418240,'maxStorageBytes'),json(b.metadata),userId]);
      for(const f of features){const q=f.includedQuantity===undefined||f.includedQuantity===null?null:Number(f.includedQuantity);if(q!==null&&(!Number.isFinite(q)||q<0))throw new BadRequestException('Quantidade incluída inválida.');
        await this.db.query(`INSERT INTO saas.plan_features(plan_version_id,feature_code,enabled,included_quantity,overage_unit_amount_cents,config)
          VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[requiredRow(r).id,str(f.code,2,100),f.enabled!==false,q,f.overageUnitAmountCents==null?null:int(f.overageUnitAmountCents,'overageUnitAmountCents',true),json(f.config)]);}
      await this.platformEvent(userId,'saas.plan_version.created','saas_plan_version',requiredRow(r).id,{planId,version:requiredRow(n).v});
      return r.rows[0];
    });
  }
  async publishPlanVersion(userId: string, versionId: string) { if(!UUID.test(versionId))throw new BadRequestException('ID inválido.'); return this.admin(userId,async()=>{
    const r=await this.db.query<any>(`UPDATE saas.plan_versions SET status='published',published_at=now(),effective_at=COALESCE(effective_at,now()),published_by=$2
      WHERE id=$1 AND status='draft' RETURNING *`,[versionId,userId]); if(!r.rowCount)throw new ConflictException('Versão não encontrada ou já publicada.');
    await this.db.query(`UPDATE saas.plans SET status='active',updated_at=now() WHERE id=$1`,[requiredRow(r).plan_id]); await this.platformEvent(userId,'saas.plan_version.published','saas_plan_version',versionId,{planId:requiredRow(r).plan_id}); return r.rows[0]; }); }
  async archivePlan(userId: string, planId: string) { if(!UUID.test(planId))throw new BadRequestException('ID inválido.'); return this.admin(userId,async()=>{
    const r=await this.db.query(`UPDATE saas.plans SET status='archived',updated_at=now() WHERE id=$1 RETURNING id,status`,[planId]);if(!r.rowCount)throw new NotFoundException('Plano não encontrado.');await this.platformEvent(userId,'saas.plan.archived','saas_plan',planId,{});return r.rows[0];}); }
  listAddons(userId:string){return this.admin(userId,async()=>(await this.db.query(`SELECT a.*,COALESCE(jsonb_agg(jsonb_build_object('id',v.id,'version',v.version,'amountCents',v.amount_cents,'currency',v.currency,'interval',v.billing_interval,'status',v.status) ORDER BY v.version DESC) FILTER(WHERE v.id IS NOT NULL),'[]'::jsonb) versions FROM saas.addons a LEFT JOIN saas.addon_versions v ON v.addon_id=a.id GROUP BY a.id ORDER BY a.name`)).rows);}
  listPromoCodes(userId:string){return this.admin(userId,async()=>(await this.db.query(`SELECT id,code,discount_type,discount_value,currency,duration_type,duration_months,starts_at,ends_at,max_redemptions,redemptions_count,status,created_at FROM saas.promo_codes ORDER BY created_at DESC`)).rows);}
  async createAddon(userId:string,b:Input){const code=str(b.code,2,60).toLowerCase();if(!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(code))throw new BadRequestException('Código inválido.');return this.admin(userId,async()=>{
    const r=await this.db.query(`INSERT INTO saas.addons(code,name,description,created_by) VALUES($1,$2,$3,$4) RETURNING *`,[code,str(b.name,2,120),b.description??null,userId]);await this.platformEvent(userId,'saas.addon.created','saas_addon',requiredRow(r).id,{code});return r.rows[0];});}
  async createAddonVersion(userId:string,addonId:string,b:Input){if(!UUID.test(addonId))throw new BadRequestException('ID inválido.');const interval=b.interval==='year'?'year':b.interval==='month'?'month':null;if(!interval)throw new BadRequestException('Intervalo inválido.');const currency=typeof b.currency==='string'?b.currency.toUpperCase():'BRL';if(!/^[A-Z]{3}$/.test(currency))throw new BadRequestException('Moeda inválida.');const amount=int(b.amountCents,'amountCents',true);return this.admin(userId,async()=>{
    if(!(await this.db.query('SELECT id FROM saas.addons WHERE id=$1',[addonId])).rowCount)throw new NotFoundException('Adicional não encontrado.');
    const n=await this.db.query<{v:number}>(`SELECT COALESCE(max(version),0)+1 v FROM saas.addon_versions WHERE addon_id=$1`,[addonId]);
    const r=await this.db.query<any>(`INSERT INTO saas.addon_versions(addon_id,version,currency,amount_cents,billing_interval,created_by)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[addonId,requiredRow(n).v,currency,amount,interval,userId]);
    for(const f of (Array.isArray(b.features)?b.features as Input[]:[])){const included=f.includedQuantity==null?null:Number(f.includedQuantity);if(included!==null&&(!Number.isFinite(included)||included<0))throw new BadRequestException('Quantidade incluída do adicional inválida.');await this.db.query(`INSERT INTO saas.addon_features(addon_version_id,feature_code,enabled,included_quantity,config) VALUES($1,$2,$3,$4,$5::jsonb)`,[requiredRow(r).id,str(f.code,2,100),f.enabled!==false,included,json(f.config)]);}await this.platformEvent(userId,'saas.addon_version.created','saas_addon_version',requiredRow(r).id,{addonId,version:requiredRow(n).v});return r.rows[0];});}
  async publishAddonVersion(userId:string,id:string){if(!UUID.test(id))throw new BadRequestException('ID inválido.');return this.admin(userId,async()=>{const r=await this.db.query<any>(`UPDATE saas.addon_versions SET status='published',published_at=now(),published_by=$2 WHERE id=$1 AND status='draft' RETURNING *`,[id,userId]);if(!r.rowCount)throw new ConflictException('Versão não encontrada ou já publicada.');await this.db.query(`UPDATE saas.addons SET status='active' WHERE id=$1`,[requiredRow(r).addon_id]);await this.platformEvent(userId,'saas.addon_version.published','saas_addon_version',id,{addonId:requiredRow(r).addon_id});return r.rows[0];});}
  async linkAddon(userId:string,planVersionId:string,addonId:string){if(!UUID.test(planVersionId)||!UUID.test(addonId))throw new BadRequestException('IDs inválidos.');return this.admin(userId,async()=>{const pv=await this.db.query<any>(`SELECT status,billing_interval FROM saas.plan_versions WHERE id=$1`,[planVersionId]);if(!pv.rowCount||requiredRow(pv).status!=='draft')throw new ConflictException('Vincule adicionais antes de publicar a versão do plano.');const av=await this.db.query<any>(`SELECT status,billing_interval FROM saas.addon_versions WHERE addon_id=$1 AND status='published' ORDER BY version DESC LIMIT 1`,[addonId]);if(!av.rowCount)throw new BadRequestException('O adicional precisa ter uma versão publicada.');if(requiredRow(pv).billing_interval!==requiredRow(av).billing_interval)throw new BadRequestException('A periodicidade do adicional deve corresponder à do plano.');await this.db.query(`INSERT INTO saas.plan_addons(plan_version_id,addon_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[planVersionId,addonId]);await this.platformEvent(userId,'saas.plan_addon.linked','saas_plan_version',planVersionId,{addonId});return{planVersionId,addonId,linked:true};});}
  async createPromoCode(userId:string,b:Input){const code=str(b.code,3,40).toUpperCase();const type=b.discountType==='percent'?'percent':b.discountType==='fixed'?'fixed':null;if(!type)throw new BadRequestException('Tipo de desconto inválido.');const value=int(b.discountValue,'discountValue');const currency=typeof b.currency==='string'?b.currency.toUpperCase():'BRL';if(!/^[A-Z]{3}$/.test(currency))throw new BadRequestException('Moeda inválida.');if(type==='percent'&&value>10000)throw new BadRequestException('Percentual deve ser informado em pontos-base até 10000.');const durationInput=b.durationType??'once';if(!['once','repeating','forever'].includes(String(durationInput)))throw new BadRequestException('Duração do cupom inválida.');const duration=durationInput as 'once'|'repeating'|'forever';const durationMonths=duration==='repeating'?int(b.durationMonths,'durationMonths'):null;if(durationMonths!==null&&durationMonths>24)throw new BadRequestException('A duração repetida do cupom não pode exceder 24 ciclos.');if(duration!=='repeating'&&b.durationMonths!==undefined&&b.durationMonths!==null)throw new BadRequestException('durationMonths só pode ser informado para cupons repeating.');if(b.startsAt&&b.endsAt&&new Date(String(b.endsAt))<=new Date(String(b.startsAt)))throw new BadRequestException('A data final do cupom deve ser posterior à data inicial.');return this.admin(userId,async()=>{
    const r=await this.db.query(`INSERT INTO saas.promo_codes(code,discount_type,discount_value,currency,duration_type,duration_months,starts_at,ends_at,max_redemptions,created_by)
      VALUES($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,now()),$8::timestamptz,$9,$10) RETURNING *`,[code,type,value,currency,duration,durationMonths,b.startsAt??null,b.endsAt??null,b.maxRedemptions==null?null:int(b.maxRedemptions,'maxRedemptions'),userId]);await this.platformEvent(userId,'saas.promo_code.created','saas_promo_code',requiredRow(r).id,{code,duration,durationMonths});return r.rows[0];});}

  async createSubscription(userId:string,tenantId:string,b:Input){if(!UUID.test(tenantId)||!UUID.test(String(b.planVersionId??'')))throw new BadRequestException('Tenant e versão devem ser UUIDs.');return this.admin(userId,async()=>{
    const tenant=await this.db.query<any>(`SELECT id,status FROM core.tenants WHERE id=$1 FOR UPDATE`,[tenantId]);if(!tenant.rowCount||requiredRow(tenant).status!=='active')throw new NotFoundException('Tenant inexistente ou inativo.');
    const v=await this.db.query<any>(`SELECT pv.*,p.status plan_status FROM saas.plan_versions pv JOIN saas.plans p ON p.id=pv.plan_id WHERE pv.id=$1 AND pv.status='published'`,[b.planVersionId]);if(!v.rowCount||requiredRow(v).plan_status!=='active')throw new BadRequestException('Plano não publicado ou inativo.');
    const current=await this.db.query(`SELECT id FROM saas.subscriptions WHERE tenant_id=$1 AND status IN ('trialing','active','past_due','paused','incomplete')`,[tenantId]);if(current.rowCount)throw new ConflictException('Tenant já possui assinatura atual.');
    const now=new Date();const trial=Number(requiredRow(v).trial_days);const end=trial?addDays(now,trial):addInterval(now,requiredRow(v).billing_interval);const provider=b.providerCode===undefined||b.providerCode==='manual'?'manual':b.providerCode==='mercado_pago'?'mercado_pago':null;if(!provider)throw new BadRequestException('Provedor de pagamento inválido.');if(provider==='mercado_pago'&&env.ORBE_BILLING_PROVIDER!=='mercado_pago')throw new BadRequestException('Mercado Pago não configurado.');
    let promoId:string|null=null;if(b.promoCode){const p=await this.db.query<any>(`SELECT * FROM saas.promo_codes WHERE code=$1 AND status='active' AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now()) AND (max_redemptions IS NULL OR redemptions_count<max_redemptions) FOR UPDATE`,[String(b.promoCode).toUpperCase()]);if(!p.rowCount)throw new BadRequestException('Cupom inválido ou expirado.');if(requiredRow(p).discount_type==='fixed'&&requiredRow(p).currency!==requiredRow(v).currency)throw new BadRequestException('Moeda do cupom incompatível com o plano.');promoId=requiredRow(p).id;}
    const r=await this.db.query<any>(`INSERT INTO saas.subscriptions(tenant_id,plan_version_id,status,provider_code,current_period_start,current_period_end,trial_started_at,trial_ends_at,promo_code_id,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[tenantId,b.planVersionId,trial?'trialing':'active',provider,now,end,trial?now:null,trial?end:null,promoId,userId]);
    if(promoId){await this.db.query(`INSERT INTO saas.promo_redemptions(promo_code_id,tenant_id,subscription_id) VALUES($1,$2,$3)`,[promoId,tenantId,requiredRow(r).id]);await this.db.query(`UPDATE saas.promo_codes SET redemptions_count=redemptions_count+1 WHERE id=$1`,[promoId]);}
    await this.applyLimits(tenantId,String(b.planVersionId));if(!trial)await this.createInvoice(tenantId,requiredRow(r).id,now,end);await this.platformEvent(userId,'saas.subscription.created','saas_subscription',requiredRow(r).id,{tenantId,planVersionId:b.planVersionId});await this.event(tenantId,requiredRow(r).id,userId,'subscription.created',{planVersionId:b.planVersionId,status:requiredRow(r).status,trialDays:trial});await this.notifyTenantAdmins(tenantId,'saas.subscription.created',{subscriptionId:requiredRow(r).id,status:requiredRow(r).status,trialDays:trial},`saas-subscription-created-${requiredRow(r).id}`);return r.rows[0];});}
  listSubscriptions(userId:string,n=100){return this.admin(userId,async()=>(await this.db.query(`SELECT s.*,t.slug,t.legal_name tenant_name,p.code plan_code,p.name plan_name,pv.version plan_version,pv.amount_cents,pv.billing_interval
    FROM saas.subscriptions s JOIN core.tenants t ON t.id=s.tenant_id JOIN saas.plan_versions pv ON pv.id=s.plan_version_id JOIN saas.plans p ON p.id=pv.plan_id ORDER BY s.created_at DESC LIMIT $1`,[limit(n)])).rows);}
  async changeSubscriptionPlan(userId:string,id:string,versionId:string){if(!UUID.test(id)||!UUID.test(versionId))throw new BadRequestException('IDs inválidos.');return this.admin(userId,async()=>{if(!(await this.db.query(`SELECT v.id FROM saas.plan_versions v JOIN saas.plans p ON p.id=v.plan_id WHERE v.id=$1 AND v.status='published' AND p.status='active' AND p.is_public=true AND v.version=(SELECT max(v2.version) FROM saas.plan_versions v2 WHERE v2.plan_id=p.id AND v2.status='published')`,[versionId])).rowCount)throw new BadRequestException('Nova versão não publicada.');const current=await this.db.query<any>(`SELECT tenant_id FROM saas.subscriptions WHERE id=$1`,[id]);if(!current.rowCount)throw new NotFoundException('Assinatura não encontrada.');const target=await this.db.query<any>(`SELECT billing_interval FROM saas.plan_versions WHERE id=$1`,[versionId]);const mismatch=await this.db.query(`SELECT 1 FROM saas.subscription_addons sa JOIN saas.addon_versions av ON av.id=sa.addon_version_id WHERE sa.tenant_id=$1 AND sa.subscription_id=$2 AND sa.status='active' AND av.billing_interval<>$3 LIMIT 1`,[requiredRow(current).tenant_id,id,requiredRow(target).billing_interval]);if(mismatch.rowCount)throw new ConflictException('Remova os adicionais com periodicidade incompatível antes de alterar o plano.');const r=await this.db.query<any>(`UPDATE saas.subscriptions SET scheduled_plan_version_id=$2,scheduled_change_at=current_period_end,updated_at=now() WHERE id=$1 AND status IN ('trialing','active','past_due') RETURNING *`,[id,versionId]);if(!r.rowCount)throw new NotFoundException('Assinatura não encontrada.');await this.event(requiredRow(r).tenant_id,id,userId,'subscription.plan_change_scheduled',{versionId});return r.rows[0];});}
  async cancelSubscription(userId:string,id:string,atPeriodEnd=true){if(!UUID.test(id))throw new BadRequestException('ID inválido.');return this.admin(userId,async()=>{const r=await this.db.query<any>(`UPDATE saas.subscriptions SET cancel_at_period_end=$2,status=CASE WHEN $2 THEN status ELSE 'canceled' END,canceled_at=CASE WHEN $2 THEN NULL ELSE now() END,updated_at=now() WHERE id=$1 AND status IN ('trialing','active','past_due','paused') RETURNING *`,[id,atPeriodEnd]);if(!r.rowCount)throw new NotFoundException('Assinatura não encontrada.');await this.event(requiredRow(r).tenant_id,id,userId,atPeriodEnd?'subscription.cancel_scheduled':'subscription.canceled',{atPeriodEnd});return r.rows[0];});}
  async setSubscriptionStatus(userId:string,id:string,status:'active'|'paused'){if(!UUID.test(id))throw new BadRequestException('ID inválido.');return this.admin(userId,async()=>{const r=await this.db.query<any>(`UPDATE saas.subscriptions SET status=$2,grace_until=NULL,updated_at=now() WHERE id=$1 AND status IN ('active','past_due','paused') RETURNING *`,[id,status]);if(!r.rowCount)throw new NotFoundException('Assinatura não encontrada.');await this.event(requiredRow(r).tenant_id,id,userId,`subscription.${status}`,{});return r.rows[0];});}
  async addSubscriptionAddon(userId:string,id:string,addonVersionId:string,quantity=1){if(!UUID.test(id)||!UUID.test(addonVersionId))throw new BadRequestException('IDs inválidos.');const qty=int(quantity,'quantity');return this.admin(userId,async()=>{const s=await this.db.query<any>(`SELECT tenant_id,plan_version_id FROM saas.subscriptions WHERE id=$1 AND status IN ('trialing','active') FOR UPDATE`,[id]);if(!s.rowCount)throw new NotFoundException('Assinatura não encontrada.');const a=await this.db.query<any>(`SELECT av.addon_id,av.billing_interval,(SELECT code FROM saas.addons WHERE id=av.addon_id) code FROM saas.addon_versions av WHERE av.id=$1 AND av.status='published' AND av.version=(SELECT max(v2.version) FROM saas.addon_versions v2 WHERE v2.addon_id=av.addon_id AND v2.status='published')`,[addonVersionId]);if(!a.rowCount)throw new BadRequestException('Adicional não publicado.');const pv=await this.db.query<any>(`SELECT billing_interval FROM saas.plan_versions WHERE id=$1`,[requiredRow(s).plan_version_id]);if(pv.rows[0]?.billing_interval!==requiredRow(a).billing_interval)throw new BadRequestException('A periodicidade do adicional deve ser igual à periodicidade do plano.');if(!(await this.db.query(`SELECT 1 FROM saas.plan_addons WHERE plan_version_id=$1 AND addon_id=$2`,[requiredRow(s).plan_version_id,requiredRow(a).addon_id])).rowCount)throw new BadRequestException('Adicional não permitido no plano.');const existing=await this.db.query<any>(`SELECT id,quantity FROM saas.subscription_addons WHERE tenant_id=$1 AND subscription_id=$2 AND addon_version_id=$3 AND status='active' FOR UPDATE`,[requiredRow(s).tenant_id,id,addonVersionId]);if(requiredRow(a).code==='sieg-hub'&&(qty!==1||existing.rowCount))throw new ConflictException('O conector SIEG é contratado uma vez por escritório.');const r=existing.rowCount?await this.db.query<any>(`UPDATE saas.subscription_addons SET quantity=quantity+$4 WHERE tenant_id=$1 AND id=$2 AND subscription_id=$3 RETURNING *`,[requiredRow(s).tenant_id,requiredRow(existing).id,id,qty]):await this.db.query<any>(`INSERT INTO saas.subscription_addons(tenant_id,subscription_id,addon_version_id,quantity) VALUES($1,$2,$3,$4) RETURNING *`,[requiredRow(s).tenant_id,id,addonVersionId,qty]);await this.event(requiredRow(s).tenant_id,id,userId,'subscription.addon_added',{addonVersionId,quantity:qty});return r.rows[0];});}
  async removeSubscriptionAddon(userId:string,addonId:string){if(!UUID.test(addonId))throw new BadRequestException('ID inválido.');return this.admin(userId,async()=>{const r=await this.db.query<any>(`UPDATE saas.subscription_addons SET status='removed' WHERE id=$1 AND status<>'removed' RETURNING *`,[addonId]);if(!r.rowCount)throw new NotFoundException('Adicional não encontrado.');await this.event(requiredRow(r).tenant_id,requiredRow(r).subscription_id,userId,'subscription.addon_removed',{addonId});return r.rows[0];});}

  private async createInvoice(tenantId:string,subscriptionId:string,start:Date,end:Date){
    const existing=await this.db.query<any>(`SELECT * FROM saas.invoices WHERE tenant_id=$1 AND subscription_id=$2 AND period_start=$3`,[tenantId,subscriptionId,start]);if(existing.rowCount)return existing.rows[0];
    const sr=await this.db.query<any>(`SELECT s.*,pv.id version_id,pv.metadata AS offer,
      (SELECT count(*)::int FROM saas.invoices prev WHERE prev.tenant_id=s.tenant_id AND prev.subscription_id=s.id) AS prior_count,
      EXISTS(SELECT 1 FROM saas.pix_orders orig WHERE orig.tenant_id=s.tenant_id AND orig.plan_version_id=s.plan_version_id AND orig.status='active') AS pix_origin,
      pv.amount_cents,pv.currency,pv.tax_rate_bps,pv.grace_days,pv.late_fee_bps,pv.late_fee_fixed_cents,pv.daily_interest_bps,p.name plan_name,pc.id promo_id,pc.discount_type,pc.discount_value,pc.duration_type,pc.duration_months,COALESCE(pr.invoices_discounted,0) invoices_discounted
      FROM saas.subscriptions s JOIN saas.plan_versions pv ON pv.id=s.plan_version_id JOIN saas.plans p ON p.id=pv.plan_id
      LEFT JOIN saas.promo_codes pc ON pc.id=s.promo_code_id
      LEFT JOIN saas.promo_redemptions pr ON pr.promo_code_id=pc.id AND pr.tenant_id=s.tenant_id AND pr.subscription_id=s.id
      WHERE s.tenant_id=$1 AND s.id=$2`,[tenantId,subscriptionId]);if(!sr.rowCount)throw new NotFoundException('Assinatura não encontrada.');const s=sr.rows[0];
    const lines:Array<{type:string;description:string;metric:string|null;quantity:number;unit:number;amount:number;meta:Input}>=[{type:'plan',description:`Plano ${s.plan_name}`,metric:null,quantity:1,unit:Number(s.amount_cents),amount:Number(s.amount_cents),meta:{planVersionId:s.version_id}}];
    const addons=await this.db.query<any>(`SELECT a.name,av.id,av.amount_cents,sa.quantity FROM saas.subscription_addons sa JOIN saas.addon_versions av ON av.id=sa.addon_version_id JOIN saas.addons a ON a.id=av.addon_id WHERE sa.tenant_id=$1 AND sa.subscription_id=$2 AND sa.status='active'`,[tenantId,subscriptionId]);
    for(const a of addons.rows){const amount=Number(a.amount_cents)*Number(a.quantity);lines.push({type:'addon',description:`Adicional ${a.name}`,metric:null,quantity:Number(a.quantity),unit:Number(a.amount_cents),amount,meta:{addonVersionId:a.id}});}
    const meters=await this.db.query<any>(`SELECT pf.feature_code,pf.included_quantity,pf.overage_unit_amount_cents,f.name FROM saas.plan_features pf JOIN saas.features f ON f.code=pf.feature_code WHERE pf.plan_version_id=$1 AND pf.enabled AND f.is_metered`,[s.version_id]);
    for(const f of meters.rows){if(f.included_quantity===null)continue;const usage=await this.db.query<any>(`SELECT COALESCE(sum(quantity),0) quantity FROM saas.usage_events WHERE tenant_id=$1 AND subscription_id=$2 AND feature_code=$3 AND occurred_at >= $4 AND occurred_at < $5 AND billed_invoice_id IS NULL`,[tenantId,subscriptionId,f.feature_code,start,end]);
      const allowance=await this.db.query<any>(`SELECT COALESCE(sum(af.included_quantity*sa.quantity),0) quantity,COALESCE(bool_or(af.included_quantity IS NULL),false) unlimited FROM saas.subscription_addons sa JOIN saas.addon_features af ON af.addon_version_id=sa.addon_version_id WHERE sa.tenant_id=$1 AND sa.subscription_id=$2 AND sa.status='active' AND af.feature_code=$3 AND af.enabled`,[tenantId,subscriptionId,f.feature_code]);
      if(allowance.rows[0]?.unlimited)continue;
      const used=Number(requiredRow(usage).quantity),included=Number(f.included_quantity??0)+Number(requiredRow(allowance).quantity??0),unit=Number(f.overage_unit_amount_cents??0),overage=calculateMeteredOverage(used,included,unit);
      if(overage.quantity>0&&overage.amountCents>0)lines.push({type:'usage',description:`Excedente: ${f.name}`,metric:f.feature_code,quantity:overage.quantity,unit,amount:overage.amountCents,meta:{used,included}});
    }
    const promoApplies=Boolean(s.promo_id&&s.discount_type&&promoDiscountApplies(s.duration_type, s.duration_months===null?null:Number(s.duration_months), Number(s.invoices_discounted)));
    const launch=s.provider_code==='inter_pix'&&s.pix_origin&&s.offer?.campaign==='launch-v1'&&s.prior_count<s.offer.launchMonths;
    const totals=calculateInvoiceTotals(lines.map(l=>l.amount),launch?{type:'fixed',value:Number(s.amount_cents)-s.offer.launchCents}:promoApplies?{type:s.discount_type,value:Number(s.discount_value)}:null,Number(s.tax_rate_bps));const subtotal=totals.subtotalCents,discount=totals.discountCents,tax=totals.taxCents,total=totals.totalCents;
    const seq=await this.db.query<{n:string}>(`SELECT nextval('saas.invoice_number_seq')::text n`);const number=`ORBE-${start.toISOString().slice(0,7).replace('-','')}-${requiredRow(seq).n.padStart(7,'0')}`;const due=localDay(new Date(Date.now()+7*86400000));
    const inv=await this.db.query<any>(`INSERT INTO saas.invoices(tenant_id,subscription_id,invoice_number,period_start,period_end,status,currency,subtotal_cents,discount_cents,tax_cents,total_cents,paid_cents,due_date,paid_at,late_fee_bps,late_fee_fixed_cents,daily_interest_bps,grace_days)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,[tenantId,subscriptionId,number,start,end,total===0?'paid':'open',s.currency,subtotal,discount,tax,total,total===0?total:0,due,total===0?new Date():null,s.late_fee_bps,s.late_fee_fixed_cents,s.daily_interest_bps,s.grace_days]);
    for(const l of lines)await this.db.query(`INSERT INTO saas.invoice_lines(tenant_id,invoice_id,line_type,description,metric_code,quantity,unit_amount_cents,amount_cents,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,[tenantId,requiredRow(inv).id,l.type,l.description,l.metric,l.quantity,l.unit,l.amount,json(l.meta)]);
    if(discount&&!launch&&promoApplies&&s.promo_id)await this.db.query(`UPDATE saas.promo_redemptions SET invoices_discounted=invoices_discounted+1 WHERE promo_code_id=$1 AND tenant_id=$2 AND subscription_id=$3`,[s.promo_id,tenantId,subscriptionId]);
    if(discount)await this.db.query(`INSERT INTO saas.invoice_lines(tenant_id,invoice_id,line_type,description,quantity,unit_amount_cents,amount_cents) VALUES($1,$2,'discount','Desconto promocional',1,$3,$4)`,[tenantId,requiredRow(inv).id,-discount,-discount]);
    if(tax)await this.db.query(`INSERT INTO saas.invoice_lines(tenant_id,invoice_id,line_type,description,quantity,unit_amount_cents,amount_cents) VALUES($1,$2,'tax','Tributos',1,$3,$4)`,[tenantId,requiredRow(inv).id,tax,tax]);
    await this.db.query(`UPDATE saas.usage_events SET billed_invoice_id=$2 WHERE tenant_id=$1 AND subscription_id=$3 AND occurred_at >= $4 AND occurred_at < $5 AND billed_invoice_id IS NULL`,[tenantId,requiredRow(inv).id,subscriptionId,start,end]);
    await this.event(tenantId,subscriptionId,null,'invoice.created',{invoiceId:requiredRow(inv).id,invoiceNumber:number,totalCents:total});await this.notifyTenantAdmins(tenantId,'saas.invoice.created',{invoiceId:requiredRow(inv).id,invoiceNumber:number,totalCents:total,currency:s.currency,dueDate:due},`saas-invoice-created-${requiredRow(inv).id}`);return inv.rows[0];
  }
  async generateInvoice(userId:string,id:string,b:Input){if(!UUID.test(id))throw new BadRequestException('ID inválido.');const start=new Date(String(b.periodStart??'')),end=new Date(String(b.periodEnd??''));if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw new BadRequestException('Período inválido.');return this.admin(userId,async()=>{const s=await this.db.query<any>(`SELECT tenant_id FROM saas.subscriptions WHERE id=$1 FOR UPDATE`,[id]);if(!s.rowCount)throw new NotFoundException('Assinatura não encontrada.');return this.createInvoice(requiredRow(s).tenant_id,id,start,end);});}
  async runBillingCycle(userId:string){try{return await this.admin(userId,async()=>{
    const run=await this.db.query<any>(`INSERT INTO saas.billing_cycle_runs(triggered_by) VALUES($1) RETURNING id`,[userId]);
    const rows=await this.db.query<any>(`SELECT s.*,pv.billing_interval FROM saas.subscriptions s JOIN saas.plan_versions pv ON pv.id=s.plan_version_id WHERE s.status IN ('trialing','active') AND s.current_period_end<=now() ORDER BY s.current_period_end LIMIT 100 FOR UPDATE OF s SKIP LOCKED`);let created=0,canceled=0,changes=0;
    for(const s of rows.rows){if(s.cancel_at_period_end){await this.db.query(`UPDATE saas.subscriptions SET status='canceled',canceled_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2`,[s.tenant_id,s.id]);await this.event(s.tenant_id,s.id,null,'subscription.canceled',{reason:'period_end'});canceled++;continue;}
      let versionId=s.plan_version_id;if(s.scheduled_plan_version_id&&s.scheduled_change_at&&new Date(s.scheduled_change_at)<=new Date()){versionId=s.scheduled_plan_version_id;await this.db.query(`UPDATE saas.subscriptions SET plan_version_id=$3,scheduled_plan_version_id=NULL,scheduled_change_at=NULL WHERE tenant_id=$1 AND id=$2`,[s.tenant_id,s.id,versionId]);await this.applyLimits(s.tenant_id,versionId);changes++;}
      const v=await this.db.query<any>(`SELECT billing_interval FROM saas.plan_versions WHERE id=$1`,[versionId]);const periodStart=new Date(s.current_period_end),periodEnd=addInterval(periodStart,requiredRow(v).billing_interval);const invoice=await this.createInvoice(s.tenant_id,s.id,periodStart,periodEnd);created++;
      if(s.provider_code==='inter_pix'&&invoice?.id){
        await this.db.query(`INSERT INTO saas.pix_renewals(contract,tenant_id,invoice_id,due_date,amount_cents,cycle)
          SELECT m.contract,m.tenant_id,i.id,i.due_date,i.total_cents,
            months.n - CASE WHEN i.due_date < (m.first_due+make_interval(months=>months.n))::date THEN 1 ELSE 0 END
          FROM saas.pix_mandates m
          JOIN saas.pix_orders o ON o.txid=m.contract JOIN saas.plan_versions v ON v.id=o.plan_version_id JOIN saas.invoices i ON i.subscription_id=m.subscription_id AND i.tenant_id=m.tenant_id
          CROSS JOIN LATERAL (SELECT ((extract(year from i.due_date)-extract(year from m.first_due))*12+
            extract(month from i.due_date)-extract(month from m.first_due))::int n) months
          WHERE i.id=$1 AND m.state IN ('pending','approved') AND i.status='open' AND i.total_cents=CASE
            WHEN (SELECT count(*) FROM saas.invoices prev WHERE prev.subscription_id=i.subscription_id AND prev.tenant_id=i.tenant_id)
              <=coalesce((v.metadata->>'launchMonths')::int,0) THEN o.amount_cents ELSE v.amount_cents END
            AND i.paid_cents=0 AND i.total_cents>0 AND i.subtotal_cents=v.amount_cents
            AND i.currency='BRL' AND o.plan_version_id=$2 AND i.due_date>=m.first_due
          ON CONFLICT DO NOTHING`,[invoice.id,versionId]);
        await this.db.query('UPDATE saas.pix_mandates SET next_sync=now() WHERE subscription_id=$1 AND tenant_id=$2',[s.id,s.tenant_id]);
      }
      await this.db.query(`UPDATE saas.subscriptions SET status='active',current_period_start=$3,current_period_end=$4,trial_started_at=NULL,trial_ends_at=NULL,grace_until=NULL,updated_at=now() WHERE tenant_id=$1 AND id=$2`,[s.tenant_id,s.id,periodStart,periodEnd]);}
    const overdue=await this.db.query<any>(`UPDATE saas.invoices i SET status='overdue',
      late_fee_cents=CASE WHEN i.late_fee_applied_at IS NULL THEN floor(i.total_cents*i.late_fee_bps/10000)::bigint+i.late_fee_fixed_cents ELSE i.late_fee_cents END,
      late_fee_applied_at=COALESCE(i.late_fee_applied_at,now()),
      interest_cents=i.interest_cents+floor(GREATEST(0,i.total_cents+i.late_fee_cents+i.interest_cents-i.paid_cents)*i.daily_interest_bps*GREATEST(0,${today}-COALESCE(i.interest_calculated_through,i.due_date))/10000)::bigint,
      interest_calculated_through=${today},updated_at=now()
      WHERE i.status IN ('open','overdue') AND i.due_date<${today}
      RETURNING i.tenant_id,i.subscription_id,i.grace_days`);
    for(const i of overdue.rows)await this.db.query(`UPDATE saas.subscriptions SET status='past_due',grace_until=COALESCE(grace_until,now()+make_interval(days=>$3)),updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status IN ('active','past_due')`,[i.tenant_id,i.subscription_id,Number(i.grace_days??7)]);
    const paused=await this.db.query<any>(`UPDATE saas.subscriptions SET status='paused',updated_at=now() WHERE status='past_due' AND grace_until<now() RETURNING id,tenant_id`);for(const item of paused.rows)await this.notifyTenantAdmins(item.tenant_id,'saas.subscription.paused',{subscriptionId:item.id,reason:'payment_grace_expired'},`saas-subscription-paused-${item.id}`);
    const result={subscriptionsProcessed:rows.rowCount??0,invoicesCreated:created,canceled,planChangesApplied:changes,invoicesMarkedOverdue:overdue.rowCount??0,subscriptionsPaused:paused.rowCount??0};
    await this.db.query(`UPDATE saas.billing_cycle_runs SET finished_at=now(),status='succeeded',subscriptions_processed=$2,invoices_created=$3,subscriptions_canceled=$4,plan_changes_applied=$5,invoices_overdue=$6,subscriptions_paused=$7 WHERE id=$1`,[requiredRow(run).id,result.subscriptionsProcessed,result.invoicesCreated,result.canceled,result.planChangesApplied,result.invoicesMarkedOverdue,result.subscriptionsPaused]);
    return {...result,runId:requiredRow(run).id};});}catch(error){try{await this.admin(userId,async()=>{await this.db.query(`INSERT INTO saas.billing_cycle_runs(started_at,finished_at,status,error_summary,triggered_by) VALUES(now(),now(),'failed',$1,$2)`,[error instanceof Error?`${error.name}: billing cycle failed`:'Billing cycle failed',userId]);});}catch{}throw error;}}
  listBillingCycleRuns(userId:string,n=30){return this.admin(userId,async()=>(await this.db.query(`SELECT * FROM saas.billing_cycle_runs ORDER BY started_at DESC LIMIT $1`,[limit(n)])).rows);}
  listInvoices(userId:string,n=100){return this.admin(userId,async()=>(await this.db.query(`SELECT i.*,i.total_cents+i.late_fee_cents+i.interest_cents total_due_cents,i.total_cents+i.late_fee_cents+i.interest_cents-i.paid_cents balance_due_cents,t.slug,t.legal_name tenant_name FROM saas.invoices i JOIN core.tenants t ON t.id=i.tenant_id ORDER BY i.created_at DESC LIMIT $1`,[limit(n)])).rows);}
  listPaymentAttempts(userId:string,n=100){return this.admin(userId,async()=>(await this.db.query(`SELECT a.*,i.invoice_number,t.slug,t.legal_name tenant_name FROM saas.payment_attempts a JOIN saas.invoices i ON i.tenant_id=a.tenant_id AND i.id=a.invoice_id JOIN core.tenants t ON t.id=a.tenant_id ORDER BY a.created_at DESC LIMIT $1`,[limit(n)])).rows);}
  listPaymentRefunds(userId:string,n=100){return this.admin(userId,async()=>(await this.db.query(`SELECT r.*,t.slug,t.legal_name tenant_name,a.provider_payment_id,i.invoice_number FROM saas.payment_refunds r JOIN saas.payment_attempts a ON a.tenant_id=r.tenant_id AND a.id=r.payment_attempt_id JOIN saas.invoices i ON i.tenant_id=a.tenant_id AND i.id=a.invoice_id JOIN core.tenants t ON t.id=r.tenant_id ORDER BY r.created_at DESC LIMIT $1`,[limit(n)])).rows);}
  async registerTaxDocument(userId:string,invoiceId:string,b:Input){if(!UUID.test(invoiceId))throw new BadRequestException('ID da fatura inválido.');const status=['pending','submitted','issued','rejected','canceled'].includes(String(b.status))?String(b.status):'pending';if(status==='issued'&&(!b.documentNumber||!b.issuedAt))throw new BadRequestException('NFS-e emitida exige número e data de emissão.');for(const key of [b.xmlStorageKey,b.pdfStorageKey])if(key!==undefined&&key!==null&&(typeof key!=='string'||key.length>500||/^https?:\/\//i.test(key)||key.includes('..')))throw new BadRequestException('Chave de documento deve ser uma referência GED, não uma URL.');return this.admin(userId,async()=>{const inv=await this.db.query<any>(`SELECT tenant_id FROM saas.invoices WHERE id=$1`,[invoiceId]);if(!inv.rowCount)throw new NotFoundException('Fatura não encontrada.');const r=await this.db.query<any>(`INSERT INTO saas.invoice_tax_documents(tenant_id,invoice_id,provider_code,status,document_number,verification_code,external_reference,issued_at,xml_storage_key,pdf_storage_key,rejection_reason,metadata)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11,$12::jsonb)
    ON CONFLICT(tenant_id,invoice_id) DO UPDATE SET provider_code=EXCLUDED.provider_code,status=EXCLUDED.status,document_number=EXCLUDED.document_number,
      verification_code=EXCLUDED.verification_code,external_reference=EXCLUDED.external_reference,issued_at=EXCLUDED.issued_at,xml_storage_key=EXCLUDED.xml_storage_key,
      pdf_storage_key=EXCLUDED.pdf_storage_key,rejection_reason=EXCLUDED.rejection_reason,metadata=EXCLUDED.metadata,updated_at=now() RETURNING *`,
    [requiredRow(inv).tenant_id,invoiceId,str(b.providerCode??'manual',2,60),status,b.documentNumber??null,b.verificationCode??null,b.externalReference??null,b.issuedAt??null,b.xmlStorageKey??null,b.pdfStorageKey??null,b.rejectionReason??null,json(b.metadata)]);
    await this.platformEvent(userId,'saas.invoice.tax_document_updated','saas_invoice_tax_document',requiredRow(r).id,{invoiceId,status});return r.rows[0];});}
  async voidInvoice(userId:string,id:string,reason:string){if(!UUID.test(id))throw new BadRequestException('ID inválido.');const why=str(reason,5,500);return this.admin(userId,async()=>{const r=await this.db.query<any>(`UPDATE saas.invoices SET status='void',voided_at=now(),updated_at=now() WHERE id=$1 AND status IN ('draft','open','overdue') RETURNING *`,[id]);if(!r.rowCount)throw new ConflictException('Fatura não pode ser cancelada.');await this.event(requiredRow(r).tenant_id,requiredRow(r).subscription_id,userId,'invoice.voided',{reason:why});return r.rows[0];});}
  async settleManualPayment(userId:string,id:string,reason:string){if(!UUID.test(id))throw new BadRequestException('ID inválido.');const why=str(reason,8,500);return this.admin(userId,async()=>{const a=await this.db.query<any>(`SELECT * FROM saas.payment_attempts WHERE id=$1 AND provider_code='manual' AND status='pending' FOR UPDATE`,[id]);if(!a.rowCount)throw new NotFoundException('Pagamento manual pendente não encontrado.');const inv=await this.db.query<any>(`UPDATE saas.invoices SET paid_cents=total_cents+late_fee_cents+interest_cents,status='paid',paid_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[requiredRow(a).tenant_id,requiredRow(a).invoice_id]);await this.db.query(`UPDATE saas.payment_attempts SET status='approved',safe_metadata=safe_metadata||$3::jsonb,updated_at=now() WHERE tenant_id=$1 AND id=$2`,[requiredRow(a).tenant_id,id,json({settledBy:userId,reason:why})]);await this.confirmPaidInvoice(requiredRow(a).tenant_id,requiredRow(inv));return{attemptId:id,status:'approved',invoice:inv.rows[0]};});}
  async listUsage(userId:string,tenantId?:string){return this.admin(userId,async()=>{if(tenantId&&!UUID.test(tenantId))throw new BadRequestException('tenantId inválido.');return(await this.db.query(`SELECT u.tenant_id,t.slug,u.feature_code,f.name,date_trunc('month',u.occurred_at) AS "month",sum(u.quantity) quantity,count(*)::int events,count(*) FILTER(WHERE billed_invoice_id IS NOT NULL)::int billed_events FROM saas.usage_events u JOIN core.tenants t ON t.id=u.tenant_id JOIN saas.features f ON f.code=u.feature_code WHERE ($1::uuid IS NULL OR u.tenant_id=$1) GROUP BY u.tenant_id,t.slug,u.feature_code,f.name,date_trunc('month',u.occurred_at) ORDER BY "month" DESC,t.slug,f.name`,[tenantId??null])).rows;});}

  // Partner self-service portal.
  async currentSubscription(){const r=await this.db.query<any>(`SELECT s.id,s.status,s.provider_code,
    (SELECT state FROM saas.pix_mandates WHERE subscription_id=s.id AND tenant_id=s.tenant_id) AS pix_state,
    (SELECT r.state FROM saas.pix_renewals r JOIN saas.pix_mandates m USING(contract)
      WHERE m.subscription_id=s.id AND m.tenant_id=s.tenant_id ORDER BY r.due_date DESC LIMIT 1) AS pix_last,
    CASE WHEN pv.metadata->>'campaign'='launch-v1' AND s.provider_code='inter_pix'
      THEN (pv.metadata->>'launchCents')::int END AS launch_cents,
    (SELECT count(*)::int FROM saas.invoices i WHERE i.tenant_id=s.tenant_id AND i.subscription_id=s.id) AS billed_months,
    s.current_period_start,s.current_period_end,s.trial_ends_at,s.cancel_at_period_end,s.scheduled_change_at,p.code plan_code,p.name plan_name,pv.version,pv.billing_interval,pv.currency,pv.amount_cents,pv.max_users,pv.max_client_accounts,pv.max_establishments,pv.max_storage_bytes FROM saas.subscriptions s JOIN saas.plan_versions pv ON pv.id=s.plan_version_id JOIN saas.plans p ON p.id=pv.plan_id WHERE s.tenant_id=$1 AND s.status IN ('trialing','active','past_due','paused','incomplete') ORDER BY s.created_at DESC LIMIT 1`,[this.tenant()]);return r.rows[0]??null;}
  async partnerPlans(){return(await this.db.query(`SELECT DISTINCT ON(p.id) p.id plan_id,p.code,p.name,p.description,v.id version_id,v.version,v.billing_interval,v.currency,v.amount_cents,v.trial_days,v.max_users,v.max_client_accounts,v.max_establishments,v.max_storage_bytes FROM saas.plans p JOIN saas.plan_versions v ON v.plan_id=p.id WHERE p.status='active' AND p.is_public AND v.status='published' ORDER BY p.id,v.version DESC`)).rows;}
  async partnerActiveAddons(){return(await this.db.query(`SELECT sa.id subscription_addon_id,a.name,av.amount_cents,av.currency,av.billing_interval,sa.quantity,sa.status FROM saas.subscriptions s JOIN saas.subscription_addons sa ON sa.tenant_id=s.tenant_id AND sa.subscription_id=s.id JOIN saas.addon_versions av ON av.id=sa.addon_version_id JOIN saas.addons a ON a.id=av.addon_id WHERE s.tenant_id=$1 AND s.status IN ('trialing','active','past_due') AND sa.status='active' ORDER BY a.name`,[this.tenant()])).rows;}
  async partnerRemoveAddon(userId:string,addonId:string){if(!UUID.test(addonId))throw new BadRequestException('ID inválido.');const r=await this.db.query<any>(`UPDATE saas.subscription_addons SET status='removed' WHERE tenant_id=$1 AND id=$2 AND status='active' RETURNING *`,[this.tenant(),addonId]);if(!r.rowCount)throw new NotFoundException('Adicional ativo não encontrado.');await this.event(this.tenant(),requiredRow(r).subscription_id,userId,'subscription.addon_removed',{addonId});return r.rows[0];}
  async partnerAvailableAddons(){return(await this.db.query(`SELECT DISTINCT ON(a.id) a.id addon_id,a.code,a.name,a.description,av.id version_id,av.version,av.currency,av.amount_cents,av.billing_interval
    FROM saas.subscriptions s JOIN saas.plan_addons pa ON pa.plan_version_id=s.plan_version_id
    JOIN saas.addons a ON a.id=pa.addon_id AND a.status='active'
    JOIN saas.addon_versions av ON av.addon_id=a.id AND av.status='published' AND av.billing_interval=(SELECT billing_interval FROM saas.plan_versions WHERE id=s.plan_version_id)
    WHERE s.tenant_id=$1 AND s.status IN ('trialing','active') ORDER BY a.id,av.version DESC`,[this.tenant()])).rows;}
  async partnerAddAddon(userId:string,versionId:string,quantity=1){if(!UUID.test(versionId))throw new BadRequestException('ID inválido.');const qty=int(quantity,'quantity');const s=await this.db.query<any>(`SELECT id,plan_version_id FROM saas.subscriptions WHERE tenant_id=$1 AND status IN ('trialing','active') LIMIT 1 FOR UPDATE`,[this.tenant()]);if(!s.rowCount)throw new ConflictException('Assinatura ativa não encontrada.');const a=await this.db.query<any>(`SELECT av.addon_id,av.billing_interval,(SELECT code FROM saas.addons WHERE id=av.addon_id) code FROM saas.addon_versions av WHERE av.id=$1 AND av.status='published' AND av.version=(SELECT max(v2.version) FROM saas.addon_versions v2 WHERE v2.addon_id=av.addon_id AND v2.status='published')`,[versionId]);if(!a.rowCount)throw new BadRequestException('Adicional não publicado.');const pv=await this.db.query<any>(`SELECT billing_interval FROM saas.plan_versions WHERE id=$1`,[requiredRow(s).plan_version_id]);if(pv.rows[0]?.billing_interval!==requiredRow(a).billing_interval)throw new BadRequestException('Periodicidade do adicional incompatível.');if(!(await this.db.query(`SELECT 1 FROM saas.plan_addons WHERE plan_version_id=$1 AND addon_id=$2`,[requiredRow(s).plan_version_id,requiredRow(a).addon_id])).rowCount)throw new BadRequestException('Adicional não disponível no plano.');const existing=await this.db.query<any>(`SELECT id,quantity FROM saas.subscription_addons WHERE tenant_id=$1 AND subscription_id=$2 AND addon_version_id=$3 AND status='active' FOR UPDATE`,[this.tenant(),requiredRow(s).id,versionId]);if(requiredRow(a).code==='sieg-hub'&&(qty!==1||existing.rowCount))throw new ConflictException('O conector SIEG é contratado uma vez por escritório.');const r=existing.rowCount?await this.db.query<any>(`UPDATE saas.subscription_addons SET quantity=quantity+$4 WHERE tenant_id=$1 AND id=$2 AND subscription_id=$3 RETURNING *`,[this.tenant(),requiredRow(existing).id,requiredRow(s).id,qty]):await this.db.query<any>(`INSERT INTO saas.subscription_addons(tenant_id,subscription_id,addon_version_id,quantity) VALUES($1,$2,$3,$4) RETURNING *`,[this.tenant(),requiredRow(s).id,versionId,qty]);await this.event(this.tenant(),requiredRow(s).id,userId,'subscription.addon_requested',{versionId,quantity:qty});return r.rows[0];}
  async partnerInvoices(n=100){return(await this.db.query(`SELECT id,invoice_number,period_start,period_end,status,currency,subtotal_cents,discount_cents,tax_cents,total_cents,late_fee_cents,interest_cents,total_cents+late_fee_cents+interest_cents total_due_cents,total_cents+late_fee_cents+interest_cents-paid_cents balance_due_cents,paid_cents,issue_date,due_date,paid_at,
    (SELECT state FROM saas.pix_renewals r WHERE r.invoice_id=i.id AND r.tenant_id=i.tenant_id) AS pix_state FROM saas.invoices i WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT $2`,[this.tenant(),limit(n)])).rows;}
  async partnerInvoice(id:string){if(!UUID.test(id))throw new BadRequestException('ID inválido.');const i=await this.db.query<any>(`SELECT * FROM saas.invoices WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id]);if(!i.rowCount)throw new NotFoundException('Fatura não encontrada.');const lines=await this.db.query(`SELECT line_type,description,metric_code,quantity,unit_amount_cents,amount_cents,metadata FROM saas.invoice_lines WHERE tenant_id=$1 AND invoice_id=$2 ORDER BY created_at`,[this.tenant(),id]);const attempts=await this.db.query(`SELECT id,provider_code,payment_method_type,status,amount_cents,checkout_url,created_at FROM saas.payment_attempts WHERE tenant_id=$1 AND invoice_id=$2 ORDER BY created_at DESC`,[this.tenant(),id]);const taxDocument=await this.db.query(`SELECT document_type,provider_code,status,document_number,verification_code,external_reference,issued_at,xml_storage_key,pdf_storage_key,rejection_reason FROM saas.invoice_tax_documents WHERE tenant_id=$1 AND invoice_id=$2`,[this.tenant(),id]);return{...i.rows[0],lines:lines.rows,paymentAttempts:attempts.rows,taxDocument:taxDocument.rows[0]??null};}
  async partnerEntitlements(){return(await this.db.query(`SELECT f.code,f.name,f.description,f.is_metered,pf.enabled,pf.included_quantity,pf.overage_unit_amount_cents FROM saas.subscriptions s JOIN saas.plan_features pf ON pf.plan_version_id=s.plan_version_id JOIN saas.features f ON f.code=pf.feature_code WHERE s.tenant_id=$1 AND pf.enabled AND saas.has_feature(f.code) UNION ALL SELECT f.code,f.name,f.description,f.is_metered,af.enabled,af.included_quantity,NULL::bigint FROM saas.subscriptions s JOIN saas.subscription_addons sa ON sa.tenant_id=s.tenant_id AND sa.subscription_id=s.id AND sa.status='active' JOIN saas.addon_features af ON af.addon_version_id=sa.addon_version_id JOIN saas.features f ON f.code=af.feature_code WHERE s.tenant_id=$1 AND af.enabled AND saas.has_feature(f.code)`,[this.tenant()])).rows;}
  async partnerUsage(from?:string,to?:string){return(await this.db.query(`SELECT feature_code,date_trunc('month',occurred_at) AS "month",sum(quantity) quantity,count(*)::int events,count(*) FILTER(WHERE billed_invoice_id IS NOT NULL)::int billed_events FROM saas.usage_events WHERE tenant_id=$1 AND ($2::timestamptz IS NULL OR occurred_at >= $2) AND ($3::timestamptz IS NULL OR occurred_at < $3) GROUP BY feature_code,date_trunc('month',occurred_at) ORDER BY "month" DESC,feature_code`,[this.tenant(),from??null,to??null])).rows;}
  async recordUsage(userId:string,b:Input,key:string){
    const feature=str(b.featureCode,2,100),quantity=Number(b.quantity);
    if(!Number.isFinite(quantity)||quantity<=0||quantity>1e12)throw new BadRequestException('quantity inválida.');
    const idem=str(key,8,120),tenantId=this.tenant();
    const duplicate=await this.db.query(`SELECT id FROM saas.usage_events WHERE tenant_id=$1 AND idempotency_key=$2`,[tenantId,idem]);
    if(duplicate.rowCount)return{accepted:true,duplicate:true};
    const s=await this.db.query<any>(`SELECT id,plan_version_id,current_period_start,current_period_end FROM saas.subscriptions WHERE tenant_id=$1 AND status IN ('trialing','active','past_due') LIMIT 1 FOR UPDATE`,[tenantId]);
    if(!s.rowCount)throw new ConflictException('Assinatura ativa não encontrada.');if(new Date(requiredRow(s).current_period_end)<=new Date())throw new ConflictException('A competência de consumo já foi encerrada.');
    const f=await this.db.query<any>(`SELECT is_metered FROM saas.features WHERE code=$1`,[feature]);
    if(!f.rowCount||!requiredRow(f).is_metered)throw new BadRequestException('Métrica inexistente ou não faturável.');
    const entitlement=await this.db.query<any>(`SELECT saas.has_feature($1) allowed`,[feature]);
    if(!entitlement.rows[0]?.allowed)throw new ForbiddenException('O plano atual não inclui esta funcionalidade.');
    const planFeature=await this.db.query<any>(`SELECT included_quantity,overage_unit_amount_cents FROM saas.plan_features WHERE plan_version_id=$1 AND feature_code=$2 AND enabled=true`,[requiredRow(s).plan_version_id,feature]);
    const addonAllowance=await this.db.query<any>(`SELECT COALESCE(sum(af.included_quantity*sa.quantity),0) quantity,COALESCE(bool_or(af.included_quantity IS NULL),false) unlimited FROM saas.subscription_addons sa JOIN saas.addon_features af ON af.addon_version_id=sa.addon_version_id WHERE sa.tenant_id=$1 AND sa.subscription_id=$2 AND sa.status='active' AND af.feature_code=$3 AND af.enabled`,[tenantId,requiredRow(s).id,feature]);
    const hasUnlimitedAllowance=(Boolean(planFeature.rowCount) && requiredRow(planFeature).included_quantity===null)||Boolean(addonAllowance.rows[0]?.unlimited);
    const hasOveragePrice=Boolean(planFeature.rowCount) && requiredRow(planFeature).overage_unit_amount_cents!==null;
    if(!hasUnlimitedAllowance && !hasOveragePrice){
      const current=await this.db.query<any>(`SELECT COALESCE(sum(quantity),0) quantity FROM saas.usage_events WHERE tenant_id=$1 AND subscription_id=$2 AND feature_code=$3 AND occurred_at >= $4 AND occurred_at < $5`,[tenantId,requiredRow(s).id,feature,requiredRow(s).current_period_start,requiredRow(s).current_period_end]);
      const allowed=Number(planFeature.rows[0]?.included_quantity??0)+Number(addonAllowance.rows[0]?.quantity??0);
      if(Number(requiredRow(current).quantity)+quantity>allowed)throw new ConflictException('Limite contratado desta métrica excedido. Solicite upgrade ou adicional.');
    }
    const r=await this.db.query<any>(`INSERT INTO saas.usage_events(tenant_id,subscription_id,feature_code,quantity,source_code,idempotency_key,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT(tenant_id,idempotency_key) DO NOTHING RETURNING *`,[tenantId,requiredRow(s).id,feature,quantity,str(b.sourceCode??'api',2,40),idem,json(b.metadata)]);
    if(!r.rowCount)return{accepted:true,duplicate:true};
    await this.audit(tenantId,userId,'saas.usage.recorded','saas_usage_event',requiredRow(r).id,{feature,quantity});
    return{accepted:true,duplicate:false,event:r.rows[0]};
  }
  async requestPlanChange(userId:string,versionId:string){if(!UUID.test(versionId))throw new BadRequestException('ID inválido.');if(!(await this.db.query(`SELECT v.id FROM saas.plan_versions v JOIN saas.plans p ON p.id=v.plan_id WHERE v.id=$1 AND v.status='published' AND p.status='active' AND p.is_public=true`,[versionId])).rowCount)throw new BadRequestException('Plano não publicado ou indisponível para contratação.');const sub=await this.db.query<any>(`SELECT id FROM saas.subscriptions WHERE tenant_id=$1 AND status IN ('trialing','active','past_due') LIMIT 1`,[this.tenant()]);if(!sub.rowCount)throw new ConflictException('Assinatura atual não encontrada.');const target=await this.db.query<any>(`SELECT billing_interval FROM saas.plan_versions WHERE id=$1`,[versionId]);const mismatch=await this.db.query(`SELECT 1 FROM saas.subscription_addons sa JOIN saas.addon_versions av ON av.id=sa.addon_version_id WHERE sa.tenant_id=$1 AND sa.subscription_id=$2 AND sa.status='active' AND av.billing_interval<>$3 LIMIT 1`,[this.tenant(),requiredRow(sub).id,requiredRow(target).billing_interval]);if(mismatch.rowCount)throw new ConflictException('Remova os adicionais com periodicidade incompatível antes de alterar o plano.');const r=await this.db.query<any>(`UPDATE saas.subscriptions SET scheduled_plan_version_id=$2,scheduled_change_at=current_period_end,updated_at=now() WHERE tenant_id=$1 AND status IN ('trialing','active','past_due') RETURNING *`,[this.tenant(),versionId]);if(!r.rowCount)throw new ConflictException('Assinatura atual não encontrada.');await this.event(this.tenant(),requiredRow(r).id,userId,'subscription.plan_change_requested',{versionId});return{requested:true,effectiveAt:requiredRow(r).scheduled_change_at};}
  async stopPix(){
    const result=await this.db.query(`UPDATE saas.pix_mandates SET state='canceling',cancel_requested_at=now(),next_sync=now()
      WHERE tenant_id=$1 AND state IN ('pending','approved','review') RETURNING state`,[this.tenant()]);
    if(!result.rowCount)throw new ConflictException('Nenhuma autorização disponível para cancelamento.');
    return {status:'canceling'};
  }
  async partnerCancel(userId:string,atPeriodEnd=true){const r=await this.db.query<any>(`UPDATE saas.subscriptions SET cancel_at_period_end=$2,status=CASE WHEN $2 THEN status ELSE 'canceled' END,canceled_at=CASE WHEN $2 THEN NULL ELSE now() END,updated_at=now() WHERE tenant_id=$1 AND status IN ('trialing','active','past_due','paused') RETURNING *`,[this.tenant(),atPeriodEnd]);if(!r.rowCount)throw new NotFoundException('Assinatura atual não encontrada.');await this.event(this.tenant(),requiredRow(r).id,userId,atPeriodEnd?'subscription.cancel_scheduled':'subscription.canceled',{atPeriodEnd});return r.rows[0];}
  async createCheckout(userId:string,invoiceId:string,key:string){if(!UUID.test(invoiceId))throw new BadRequestException('ID inválido.');const idem=str(key,8,120);const inv=await this.db.query<any>(`SELECT i.*,s.provider_code,t.legal_name FROM saas.invoices i JOIN saas.subscriptions s ON s.tenant_id=i.tenant_id AND s.id=i.subscription_id JOIN core.tenants t ON t.id=i.tenant_id WHERE i.tenant_id=$1 AND i.id=$2`,[this.tenant(),invoiceId]);if(!inv.rowCount)throw new NotFoundException('Fatura não encontrada.');if(!['open','overdue'].includes(requiredRow(inv).status))throw new ConflictException('Fatura não disponível para pagamento.');const amount=Number(requiredRow(inv).total_cents)+Number(requiredRow(inv).late_fee_cents)+Number(requiredRow(inv).interest_cents)-Number(requiredRow(inv).paid_cents);if(amount<=0)throw new ConflictException('Fatura sem saldo.');const old=await this.db.query<any>(`SELECT * FROM saas.payment_attempts WHERE tenant_id=$1 AND idempotency_key=$2`,[this.tenant(),idem]);if(old.rowCount)return old.rows[0];const provider=requiredRow(inv).provider_code;
    if(provider==='inter_pix'&&(await this.db.query("SELECT FROM saas.pix_renewals WHERE tenant_id=$1 AND invoice_id=$2 AND state NOT IN ('canceled','paid')",[this.tenant(),invoiceId])).rowCount)throw new ConflictException('Consulte a cobrança Pix do escritório antes de realizar outro pagamento.');
    if(provider==='mercado_pago'&&(env.ORBE_BILLING_PROVIDER!=='mercado_pago'||!env.ORBE_MERCADO_PAGO_ACCESS_TOKEN||!env.ORBE_BILLING_WEBHOOK_URL))throw new ServiceUnavailableException('Gateway Mercado Pago não está completamente configurado.');const attemptId=randomUUID();const a=await this.db.query<any>(`INSERT INTO saas.payment_attempts(tenant_id,id,invoice_id,provider_code,payment_method_type,amount_cents,currency,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[this.tenant(),attemptId,invoiceId,provider==='inter_pix'?'manual':provider,['manual','inter_pix'].includes(provider)?'manual':'checkout',amount,requiredRow(inv).currency,idem]);if(provider==='manual'||provider==='inter_pix')return a.rows[0];const webhook=env.ORBE_BILLING_WEBHOOK_URL;const body={items:[{id:invoiceId,title:`ORBE ${requiredRow(inv).invoice_number}`,description:`Assinatura ORBE - ${requiredRow(inv).legal_name}`,quantity:1,unit_price:amount/100,currency_id:requiredRow(inv).currency}],external_reference:attemptId,notification_url:webhook,back_urls:{success:`${env.ORBE_BILLING_RETURN_URL}?status=success`,pending:`${env.ORBE_BILLING_RETURN_URL}?status=pending`,failure:`${env.ORBE_BILLING_RETURN_URL}?status=failure`},auto_return:'approved',statement_descriptor:'ORBE ERP'};try{const response=await fetch('https://api.mercadopago.com/checkout/preferences',{method:'POST',headers:{Authorization:`Bearer ${env.ORBE_MERCADO_PAGO_ACCESS_TOKEN}`,'Content-Type':'application/json','X-Idempotency-Key':attemptId},body:JSON.stringify(body),signal:AbortSignal.timeout(12_000)});const data=await response.json() as any;if(!response.ok||typeof data.init_point!=='string')throw new Error(`Mercado Pago respondeu ${response.status}.`);const updated=await this.db.query<any>(`UPDATE saas.payment_attempts SET provider_preference_id=$3,checkout_url=$4,safe_metadata=$5::jsonb,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),attemptId,String(data.id),data.init_point,json({sandboxInitPoint:data.sandbox_init_point??null})]);await this.audit(this.tenant(),userId,'saas.payment.checkout_created','saas_payment_attempt',attemptId,{invoiceId});return updated.rows[0];}catch(e){await this.db.query(`UPDATE saas.payment_attempts SET status='rejected',failure_code='provider_unavailable',updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),attemptId]);throw new ServiceUnavailableException(e instanceof Error?e.message:'Falha ao criar checkout.');}}
  async listPaymentMethods(){return(await this.db.query(`SELECT id,provider_code,method_type,brand,last4,expires_month,expires_year,is_default,status,created_at FROM saas.payment_methods WHERE tenant_id=$1 ORDER BY is_default DESC,created_at DESC`,[this.tenant()])).rows;}
  async savePaymentMethod(b:Input){const provider=b.providerCode===undefined||b.providerCode==='manual'?'manual':b.providerCode==='mercado_pago'?'mercado_pago':null;if(!provider)throw new BadRequestException('Provedor de pagamento inválido.');if(provider==='mercado_pago'&&env.ORBE_BILLING_PROVIDER!=='mercado_pago')throw new ServiceUnavailableException('Mercado Pago não está configurado.');const ref=str(b.providerMethodRef,4,240);if(/^\d{12,19}$/.test(ref)||/\b(cvv|cvc|security.?code)\b/i.test(ref))throw new BadRequestException('Não envie PAN ou código de segurança; informe somente a referência tokenizada do provedor.');const type=['pix','boleto','card','account'].includes(String(b.methodType))?String(b.methodType):null;if(!type)throw new BadRequestException('Tipo de pagamento inválido.');const protectedRef=this.encryptProviderReference(ref),last4=typeof b.last4==='string'&&/^\d{4}$/.test(b.last4)?b.last4:null;const expiresMonth=b.expiresMonth==null?null:int(b.expiresMonth,'expiresMonth');const expiresYear=b.expiresYear==null?null:int(b.expiresYear,'expiresYear');if(expiresMonth!==null&&expiresMonth>12)throw new BadRequestException('Mês de validade inválido.');if(expiresYear!==null&&(expiresYear<new Date().getUTCFullYear()||expiresYear>new Date().getUTCFullYear()+30))throw new BadRequestException('Ano de validade inválido.');if(b.isDefault===true)await this.db.query(`UPDATE saas.payment_methods SET is_default=false WHERE tenant_id=$1 AND status='active'`,[this.tenant()]);return(await this.db.query<any>(`INSERT INTO saas.payment_methods(tenant_id,provider_code,provider_method_ref,provider_method_ref_hash,method_type,brand,last4,expires_month,expires_year,is_default,safe_metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) RETURNING id,provider_code,method_type,brand,last4,expires_month,expires_year,is_default,status`,[this.tenant(),provider,protectedRef.encrypted,protectedRef.hash,type,typeof b.brand==='string'?b.brand.slice(0,40):null,last4,expiresMonth,expiresYear,b.isDefault===true,json(b.safeMetadata)])).rows[0];}
  async revokePaymentMethod(id:string){if(!UUID.test(id))throw new BadRequestException('ID inválido.');const r=await this.db.query(`UPDATE saas.payment_methods SET status='revoked',is_default=false WHERE tenant_id=$1 AND id=$2 AND status='active' RETURNING id,status`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Forma de pagamento não encontrada.');return r.rows[0];}

  verifyMercadoPagoSignature(dataId:string,signature:string,requestId:string){return verifyMercadoPagoSignature(dataId,signature,requestId,env.ORBE_MERCADO_PAGO_WEBHOOK_SECRET??'');}
  /** Two short transactions with the provider lookup between them. A failure is recorded in its own transaction, so it survives the rollback. */
  async handleMercadoPagoWebhook(input:WebhookInput){
    if(!input.signatureValid)throw new ForbiddenException('Assinatura inválida.');
    const system=env.ORBE_AUTOMATION_USER_ID;
    if(!system)throw new ServiceUnavailableException('ORBE_AUTOMATION_USER_ID não configurado.');
    if(!env.ORBE_MERCADO_PAGO_ACCESS_TOKEN)throw new ServiceUnavailableException('Token do provedor ausente.');
    const eventId=await this.admin(system,()=>this.registerWebhookEvent(input));
    if(!eventId)return{received:true,duplicate:true};
    try{
      const payment=await this.findProviderPayment(input.dataId);
      return await this.admin(system,()=>this.applyProviderPayment(eventId,payment));
    }catch(error){
      const reason=error instanceof HttpException?error.message:'Falha ao processar o evento.';
      await this.admin(system,()=>this.db.query(`UPDATE saas.webhook_events SET status='failed',processing_error=$2,processed_at=now() WHERE id=$1`,[eventId,reason]))
        .catch(()=>console.error('[ORBE SaaS billing] Falha ao registrar o erro do evento.',eventId));
      throw error;
    }
  }
  /** Returns null when the event was already handled. */
  private async registerWebhookEvent(input:WebhookInput):Promise<string|null>{
    const hash=createHash('sha256').update(input.rawBody).digest('hex'),providerId=str(input.eventId||input.dataId,1,240);
    const payload=json({type:input.payload.type,action:input.payload.action,data:{id:input.dataId}});
    const added=await this.db.query<{id:string}>(`INSERT INTO saas.webhook_events(provider_code,provider_event_id,payload_hash,signature_valid,sanitized_payload)
      VALUES('mercado_pago',$1,$2,true,$3::jsonb) ON CONFLICT(provider_code,provider_event_id) DO NOTHING RETURNING id`,[providerId,hash,payload]);
    if(added.rows[0])return added.rows[0].id;
    const previous=requiredRow(await this.db.query<{id:string;status:string;payload_hash:string}>(`SELECT id,status,payload_hash FROM saas.webhook_events
      WHERE provider_code='mercado_pago' AND provider_event_id=$1 FOR UPDATE`,[providerId]));
    if(previous.payload_hash!==hash)throw new ConflictException('Provider event ID was reused with a different payload.');
    if(['processed','ignored'].includes(previous.status))return null;
    await this.db.query(`UPDATE saas.webhook_events SET status='received',signature_valid=true,sanitized_payload=$2::jsonb,processing_error=NULL,processed_at=NULL,received_at=now() WHERE id=$1`,[previous.id,payload]);
    return previous.id;
  }
  private async findProviderPayment(id:string):Promise<ProviderPayment>{
    const response=await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`,
      {headers:{Authorization:`Bearer ${env.ORBE_MERCADO_PAGO_ACCESS_TOKEN}`},signal:AbortSignal.timeout(12_000)}).catch(()=>null);
    const payment=response?.ok?await response.json().catch(()=>null) as ProviderPayment|null:null;
    if(typeof payment?.external_reference!=='string')throw new ServiceUnavailableException(`Não foi possível confirmar pagamento no provedor (${response?.status??'sem resposta'}).`);
    return payment;
  }
  private async applyProviderPayment(eventId:string,payment:ProviderPayment){
    const finish=(state:'processed'|'ignored')=>this.db.query('UPDATE saas.webhook_events SET status=$2,processed_at=now() WHERE id=$1',[eventId,state]);
    const attempt=UUID.test(payment.external_reference)?(await this.db.query<any>(`SELECT * FROM saas.payment_attempts WHERE id=$1 AND provider_code='mercado_pago' FOR UPDATE`,[payment.external_reference])).rows[0]:undefined;
    if(!attempt){await finish('ignored');return{received:true,ignored:true};}
    const amount=Math.round(Number(payment.transaction_amount)*100);
    if(!Number.isSafeInteger(amount)||amount!==Number(attempt.amount_cents))throw new ConflictException('Valor do pagamento diverge da tentativa.');
    const paymentId=String(payment.id),status=paymentStatus(String(payment.status)),step=paymentStep(attempt,{id:paymentId,status:String(payment.status)});
    if(step==='review')throw new ConflictException(`Pagamento ${paymentId} (${payment.status}) exige conferência: a tentativa já está ${attempt.status}.`);
    if(step==='ignore'){await finish('ignored');return{received:true,ignored:true};}
    if(step==='done'){await finish('processed');return{received:true,duplicate:true};}
    const metadata=json({paymentType:payment.payment_type_id??null});
    if(step==='note')await this.db.query('UPDATE saas.payment_attempts SET failure_code=$3,safe_metadata=safe_metadata||$4::jsonb,updated_at=now() WHERE tenant_id=$1 AND id=$2',
      [attempt.tenant_id,attempt.id,payment.status_detail??null,metadata]);
    else{
      await this.db.query('UPDATE saas.payment_attempts SET status=$3,provider_payment_id=$4,failure_code=$5,safe_metadata=safe_metadata||$6::jsonb,updated_at=now() WHERE tenant_id=$1 AND id=$2',
        [attempt.tenant_id,attempt.id,status,paymentId,payment.status_detail??null,metadata]);
      if(step==='approve')await this.creditInvoice(attempt,amount);else await this.recordRefund(attempt,payment);
    }
    await finish('processed');
    return{received:true,duplicate:false,paymentStatus:status};
  }
  private async creditInvoice(attempt:{tenant_id:string;invoice_id:string},amount:number){
    const invoice=(await this.db.query<any>(`UPDATE saas.invoices SET paid_cents=LEAST(total_cents+late_fee_cents+interest_cents,paid_cents+$3),
        status=CASE WHEN paid_cents+$3>=total_cents+late_fee_cents+interest_cents THEN 'paid' ELSE status END,
        paid_at=CASE WHEN paid_cents+$3>=total_cents+late_fee_cents+interest_cents THEN now() ELSE paid_at END,updated_at=now()
      WHERE tenant_id=$1 AND id=$2 RETURNING *`,[attempt.tenant_id,attempt.invoice_id,amount])).rows[0];
    if(invoice?.status==='paid')await this.confirmPaidInvoice(attempt.tenant_id,invoice);
  }
  /** A canceled subscription stays canceled: the payment settles the invoice only. */
  private async confirmPaidInvoice(tenantId:string,invoice:{id:string;subscription_id:string;invoice_number:string;paid_cents:unknown;currency:string}){
    await this.db.query(`UPDATE saas.subscriptions SET status='active',grace_until=NULL,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status<>'canceled'`,[tenantId,invoice.subscription_id]);
    await this.notifyTenantAdmins(tenantId,'saas.invoice.paid',{invoiceId:invoice.id,invoiceNumber:invoice.invoice_number,paidCents:invoice.paid_cents,currency:invoice.currency},`saas-invoice-paid-${invoice.id}`);
  }
  private async recordRefund(attempt:{tenant_id:string;id:string;invoice_id:string;amount_cents:unknown;currency:string},payment:ProviderPayment){
    const refunded=Math.round(Number(payment.transaction_amount_refunded??payment.transaction_amount)*100);
    if(!Number.isSafeInteger(refunded)||refunded<=0)return;
    await this.db.query(`INSERT INTO saas.payment_refunds(tenant_id,payment_attempt_id,provider_code,provider_refund_id,amount_cents,currency,status,reason,metadata)
      VALUES($1,$2,'mercado_pago',$3,$4,$5,'recorded',$6,$7::jsonb) ON CONFLICT(provider_code,provider_refund_id) WHERE provider_refund_id IS NOT NULL
      DO UPDATE SET amount_cents=EXCLUDED.amount_cents,status='recorded',metadata=EXCLUDED.metadata`,[attempt.tenant_id,attempt.id,String(payment.refund_id??payment.id),refunded,attempt.currency,
      String(payment.status_detail??'Refund confirmed by provider'),json({providerPaymentId:String(payment.id)})]);
    if(refunded>=Number(attempt.amount_cents))await this.db.query(`UPDATE saas.subscriptions SET status='past_due',grace_until=now(),updated_at=now()
      WHERE tenant_id=$1 AND id=(SELECT subscription_id FROM saas.invoices WHERE tenant_id=$1 AND id=$2) AND status<>'canceled'`,[attempt.tenant_id,attempt.invoice_id]);
  }
}
