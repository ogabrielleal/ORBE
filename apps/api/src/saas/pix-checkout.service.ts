import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';
import { description, inspectCharge, InterPix, type Order } from './inter-pix.js';
import { RecurringInter, type Contract } from './pix-recurring.js';
import { syncMandates } from './pix-scheduler.js';
import { addBillingInterval } from './saas-billing.rules.js';

const unavailable=()=>new ServiceUnavailableException('Pix indisponível no momento. Nenhum pagamento é necessário para solicitar uma proposta.');
const offers=['pix-essencial','pix-profissional','pix-escritorio','pix-enterprise'];
const selectPlans=`SELECT p.code,p.name,v.id,(v.metadata->>'launchCents')::int AS cents,v.amount_cents::int AS "regularCents",
  (v.metadata->>'launchMonths')::int AS months,v.max_users AS users,
  v.max_establishments AS companies,(v.max_storage_bytes/1073741824)::int AS gb
  FROM saas.plan_versions v JOIN saas.plans p ON p.id=v.plan_id
  WHERE p.code=ANY($1) AND p.status='active' AND v.metadata->>'campaign'='launch-v1' AND v.status='published'
    AND v.currency='BRL' AND v.billing_interval='month' AND v.tax_rate_bps=0 AND v.trial_days=0
  ORDER BY v.amount_cents`;
type Plan={id:string;code:string;name:string;cents:number;regularCents:number;months:number;users:number;companies:number;gb:number};
type Input={automatic?:unknown;legalName?:unknown;cnpj?:unknown;plan?:unknown;cents?:unknown};
const conflict=()=>new ConflictException('Já existe um cadastro ou pedido para este CNPJ. Confira o escritório ou procure o atendimento.');

@Injectable()
export class PixCheckoutService {
  private readonly recurring=new RecurringInter();
  constructor(private readonly db:TenantDatabaseService,private readonly bank:InterPix){}
  private admin<T>(fn:()=>Promise<T>){
    if(!env.ORBE_AUTOMATION_USER_ID)throw unavailable();
    return this.db.withUserContext(env.ORBE_AUTOMATION_USER_ID,async()=>{
      const check=await this.db.query<{ok:boolean}>('SELECT core.is_platform_admin() AS ok');
      if(!check.rows[0]?.ok)throw unavailable();
      return fn();
    });
  }
  async catalog(){
    const plans=await this.admin(async()=>(await this.db.query<Plan>(selectPlans,[offers])).rows);
    return {plans,automatic:this.recurring.enabled,mode:this.bank.ready?this.bank.mode:'off'};
  }
  private view(o:Order){
    return {automatic:!!o.automatic,txid:o.txid,status:o.status,description:description(o),cents:o.amount_cents,expiresAt:o.expires_at,
      pix:o.status==='pending'&&o.expires_at.getTime()>Date.now()?o.pix_code:null,
      tenantId:o.status==='active'?o.tenant_id:null,environment:o.environment};
  }
  private async find(txid:string,owner:string){
    const o=(await this.db.query<Order>('SELECT *,EXISTS(SELECT FROM saas.pix_mandates WHERE contract=txid) automatic FROM saas.pix_orders WHERE txid=$1 AND owner_id=$2 AND environment=$3',
      [txid,owner,this.bank.mode])).rows[0];
    if(!o)throw new NotFoundException('Pedido não encontrado.');
    return o;
  }
  async start(owner:string,input:Input){
    if(!this.bank.ready)throw unavailable();
    const auto=input?.automatic===true;
    if(input?.automatic!==undefined&&typeof input.automatic!=='boolean')throw new BadRequestException('Escolha uma modalidade de Pix válida.');
    if(auto&&!this.recurring.enabled)throw unavailable();
    const name=typeof input?.legalName==='string'?input.legalName.trim().replace(/\s+/g,' '):'';
    const cnpj=typeof input?.cnpj==='string'?normalizeCnpj(input.cnpj):'';
    if(name.length<2||name.length>100||/[\u0000-\u001f<>]/.test(name)||!isValidCnpj(cnpj))
      throw new BadRequestException('Confira a razão social e o CNPJ.');
    const {order,create}=await this.admin(async()=>{
      const plan=(await this.db.query<Plan>(selectPlans,[offers])).rows.find(p=>p.code===input.plan);
      if(!plan||plan.cents!==input.cents)throw new ConflictException('O preço mudou. Atualize a página antes de continuar.');
      await this.db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[owner]);
      await this.db.query('SELECT pg_advisory_xact_lock(22,hashtext($1))',[cnpj]);
      const old=(await this.db.query<Order>(`SELECT *,EXISTS(SELECT FROM saas.pix_mandates WHERE contract=txid) automatic FROM saas.pix_orders WHERE cnpj=$1 AND environment=$2
        AND status IN ('pending','review')`,[cnpj,this.bank.mode])).rows[0];
      if(old){
        if(old.automatic!==auto||old.owner_id!==owner||old.plan_version_id!==plan.id||old.legal_name!==name)throw conflict();
        return {order:old,create:false};
      }
      if((await this.db.query('SELECT 1 FROM core.tenants WHERE cnpj=$1',[cnpj])).rowCount)throw conflict();
      if((await this.db.query(`SELECT 1 FROM saas.pix_orders WHERE owner_id=$1 AND created_at>now()-interval '1 hour' OFFSET 4`,[owner])).rowCount)
        throw new ConflictException('Limite de pedidos atingido. Tente novamente mais tarde.');
      const result=await this.db.query<Order>(`INSERT INTO saas.pix_orders
        (txid,environment,owner_id,legal_name,cnpj,plan_version_id,amount_cents)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [randomBytes(16).toString('hex'),this.bank.mode,owner,name,cnpj,plan.id,plan.cents]);
      if(auto)await this.db.query(`INSERT INTO saas.pix_mandates(contract,first_due)
        VALUES($1,((now() AT TIME ZONE 'America/Sao_Paulo')::date+interval '1 month')::date)`,[result.rows[0]!.txid]);
      return {order:{...result.rows[0]!,regular_cents:plan.regularCents},create:true};
    });
    if(create)await this.sync(order,true);
    return this.view(await this.admin(()=>this.find(order.txid,owner)));
  }
  async check(owner:string,txid:string){
    if(!this.bank.ready)throw unavailable();
    const order=await this.admin(async()=>{
      const o=await this.find(txid,owner);
      if(o.status!=='pending')return;
      return (await this.db.query<Order>(`UPDATE saas.pix_orders SET next_check=now()+interval '15 seconds'
        WHERE txid=$1 AND status='pending' AND next_check<=now() RETURNING *`,[txid])).rows[0];
    });
    if(order)await this.sync(order);
    return this.view(await this.admin(()=>this.find(txid,owner)));
  }
  async reconcile(){
    if(!this.bank.ready)return;
    const due=await this.admin(async()=>(await this.db.query<Order>(`UPDATE saas.pix_orders
      SET next_check=now()+interval '1 minute' WHERE txid IN (SELECT txid FROM saas.pix_orders
      WHERE environment=$1 AND status='pending' AND next_check<=now() ORDER BY next_check LIMIT 12
      FOR UPDATE SKIP LOCKED) RETURNING *`,[this.bank.mode])).rows);
    for(const order of due)await this.sync(order).catch(()=>Logger.warn('Pix pendente de conciliação.','InterPix'));
  }
  async renewals(){
    if(this.bank.ready)await syncMandates(this.db,this.recurring,fn=>this.admin(fn));
  }
  private async sync(order:Order,create=false){
    let result:ReturnType<typeof inspectCharge>;
    try{
      const response=await this.bank.charge(order,create);
      // Only a fresh authenticated GET can release access, even if PUT reports payment.
      result=inspectCharge(order,response,this.bank.key);
      if(result.state==='pending'){
        const mandate=await this.admin(async()=> (await this.db.query<Contract>(
          'SELECT *,first_due::text first_due FROM saas.pix_mandates WHERE contract=$1',[order.txid])).rows[0]);
        if(mandate){
          if(create){
            const rec=await this.recurring.create(order,mandate.first_due);
            await this.admin(()=>this.db.query("UPDATE saas.pix_mandates SET rec_id=$2,state='pending' WHERE contract=$1 AND state='creating'",[order.txid,rec]));
            mandate.rec_id=rec;
          }
          if(!mandate.rec_id)return;
          if(!order.regular_cents)order.regular_cents=await this.admin(async()=>Number((await this.db.query('SELECT amount_cents FROM saas.plan_versions WHERE id=$1',[order.plan_version_id])).rows[0]?.amount_cents));
          result={...result,code:await this.recurring.read({...order,...mandate},true)};
        }
      }
      if(create&&result.state==='paid')return;
    }catch(error){
      const status=error instanceof Error?error.message:'';
      if(create&&['Inter HTTP 400','Inter HTTP 403','Inter HTTP 422'].includes(status)){
        await this.admin(()=>this.db.query("UPDATE saas.pix_orders SET status='expired' WHERE txid=$1 AND status='pending' AND pix_code IS NULL",[order.txid]));
        throw new ServiceUnavailableException('O Inter recusou a cobrança. Confira o cadastro e a integração antes de tentar novamente.');
      }
      Logger.warn('Inter indisponível. O pedido segue pendente para nova consulta.','InterPix');
      if(!create&&error instanceof Error&&error.message==='Inter HTTP 404'&&!order.pix_code&&order.expires_at.getTime()<Date.now()){
        await this.admin(()=>this.db.query("UPDATE saas.pix_orders SET status='expired' WHERE txid=$1 AND status='pending' AND pix_code IS NULL",[order.txid]));
      }
      return;
    }
    await this.admin(async()=>{
      const o=(await this.db.query<Order>(`SELECT * FROM saas.pix_orders WHERE txid=$1 AND status='pending' FOR UPDATE`,[order.txid])).rows[0];
      if(!o)return;
      if(result.state!=='paid'){
        await this.db.query(`UPDATE saas.pix_orders SET status=$2,pix_code=$3,expires_at=coalesce($4,expires_at) WHERE txid=$1`,
          [o.txid,result.state,result.state==='pending'?result.code:null,result.state==='pending'?result.expires:null]);
        return;
      }
      if(o.environment==='sandbox'){
        await this.db.query("UPDATE saas.pix_orders SET status='simulated',pix_code=NULL,end_to_end=$2,paid_at=$3 WHERE txid=$1",
          [o.txid,result.receipt,result.paidAt]);
        return;
      }
      await this.db.query('SELECT pg_advisory_xact_lock(22,hashtext($1))',[o.cnpj]);
      // Reconcile the immutable offer captured by the order, including outstanding legacy QR codes.
      const plan=(await this.db.query(`SELECT v.amount_cents::int regular,
        coalesce((v.metadata->>'launchCents')::int,v.amount_cents)::int quoted
        FROM saas.plan_versions v JOIN saas.plans p ON p.id=v.plan_id
        WHERE v.id=$1 AND p.code=ANY($2) AND v.billing_interval='month' AND v.currency='BRL'`,
        [o.plan_version_id,[...offers,'pix-equipe']])).rows[0];
      if(!plan||plan.quoted!==o.amount_cents||
        (await this.db.query('SELECT 1 FROM core.tenants WHERE cnpj=$1',[o.cnpj])).rowCount){
        await this.db.query("UPDATE saas.pix_orders SET status='review',pix_code=NULL WHERE txid=$1",[o.txid]);
        return;
      }
      await this.activate({...o,regular_cents:plan.regular},result.receipt,result.paidAt);
    });
  }

  private async activate(o:Order,receipt:string,paid:Date){
    const tenant=(await this.db.query<{id:string}>(`SELECT core.admin_create_tenant($1,$2,$2,$3,'shared',NULL,$4,'partner-admin') AS id`,
      ['orbe-'+o.txid,o.legal_name,o.cnpj,o.owner_id])).rows[0]!.id;
    const end=addBillingInterval(paid,'month');
    const sub=(await this.db.query<{id:string}>(`INSERT INTO saas.subscriptions
      (tenant_id,plan_version_id,status,provider_code,current_period_start,current_period_end,created_by)
      VALUES ($1,$2,'active','inter_pix',$3,$4,$5) RETURNING id`,[tenant,o.plan_version_id,paid,end,env.ORBE_AUTOMATION_USER_ID])).rows[0]!.id;
    await this.db.query('SELECT saas.apply_subscription_limits($1,$2)',[tenant,o.plan_version_id]);
    const invoice=(await this.db.query<{id:string}>(`INSERT INTO saas.invoices (tenant_id,subscription_id,invoice_number,
      period_start,period_end,status,currency,subtotal_cents,discount_cents,total_cents,paid_cents,due_date,paid_at)
      VALUES ($1,$2,'ORBE-PIX-'||nextval('saas.invoice_number_seq'),$3,$4,'paid','BRL',$6,$7,$5,$5,current_date,$3) RETURNING id`,
      [tenant,sub,paid,end,o.amount_cents,o.regular_cents,o.regular_cents!-o.amount_cents])).rows[0]!.id;
    await this.db.query(`INSERT INTO saas.invoice_lines(tenant_id,invoice_id,line_type,description,quantity,unit_amount_cents,amount_cents)
      VALUES ($1,$2,'plan','Primeira mensalidade ORBE',1,$3,$3)`,[tenant,invoice,o.regular_cents]);
    if(o.regular_cents!>o.amount_cents)await this.db.query(`INSERT INTO saas.invoice_lines
      (tenant_id,invoice_id,line_type,description,quantity,unit_amount_cents,amount_cents)
      VALUES($1,$2,'discount','Lançamento · mensalidade 1 de 6',1,$3,$3)`,[tenant,invoice,o.amount_cents-o.regular_cents!]);
    await this.db.query(`INSERT INTO saas.payment_attempts(tenant_id,invoice_id,provider_code,payment_method_type,
      status,amount_cents,currency,provider_payment_id,idempotency_key)
      VALUES ($1,$2,'inter_pix','pix','approved',$3,'BRL',$4,$5)`,[tenant,invoice,o.amount_cents,receipt,o.txid]);
    await this.db.query(`INSERT INTO saas.subscription_events(tenant_id,subscription_id,actor_user_id,event_code,details)
      VALUES ($1,$2,$3,'subscription.pix_activated',$4::jsonb)`,[tenant,sub,env.ORBE_AUTOMATION_USER_ID,JSON.stringify({invoice,txid:o.txid})]);
    await this.db.query(`UPDATE saas.pix_mandates SET tenant_id=$2,subscription_id=$3,next_sync=now()
      WHERE contract=$1`,[o.txid,tenant,sub]);
    await this.db.query(`UPDATE saas.pix_orders SET status='active',tenant_id=$2,end_to_end=$3,paid_at=$4,pix_code=NULL
      WHERE txid=$1`,[o.txid,tenant,receipt,paid]);
  }
}
