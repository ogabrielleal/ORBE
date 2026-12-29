import { Logger } from '@nestjs/common';
import type { TenantDatabaseService } from '../database/tenant-database.service.js';
import type { Contract, RecurringInter, Renewal } from './pix-recurring.js';

type Admin=<T>(work:()=>Promise<T>)=>Promise<T>;
export async function syncMandates(db:TenantDatabaseService,bank:RecurringInter,admin:Admin){
  const contracts=await admin(async()=>(await db.query<{contract:string}>(`
    UPDATE saas.pix_mandates SET next_sync=now()+interval '3 minutes' WHERE contract IN (
      SELECT m.contract FROM saas.pix_mandates m JOIN saas.pix_orders o ON o.txid=m.contract
      WHERE o.environment=$1 AND m.next_sync<=now() AND m.state<>'canceled'
      AND (o.status<>'pending' OR o.expires_at<now())
      ORDER BY (m.state='canceling') DESC,m.next_sync LIMIT 6 FOR UPDATE OF m SKIP LOCKED
    ) RETURNING contract`,[bank.mode])).rows);
  for(const {contract} of contracts){
    try{
      await admin(async()=>{
        const o=(await db.query<Contract>(`SELECT o.*,v.amount_cents::int regular_cents,m.contract,m.rec_id,m.subscription_id,m.state,m.first_due::text,
          (m.cancel_requested_at IS NOT NULL OR m.state='canceling' OR o.status IN ('expired','review')
            OR s.status IN ('paused','canceled') OR s.cancel_at_period_end OR s.plan_version_id<>o.plan_version_id) stop,
          (s.status='active' AND s.provider_code='inter_pix') AS active
          FROM saas.pix_mandates m JOIN saas.pix_orders o ON o.txid=m.contract
          JOIN saas.plan_versions v ON v.id=o.plan_version_id LEFT JOIN saas.subscriptions s ON s.id=m.subscription_id AND s.tenant_id=m.tenant_id
          WHERE m.contract=$1 AND m.state<>'canceled' FOR UPDATE OF m SKIP LOCKED`,[contract])).rows[0];
        if(!o)return;
        const state=async(value:string)=>db.query(`UPDATE saas.pix_mandates SET state=$2,
          approved_at=CASE WHEN $2='approved' THEN coalesce(approved_at,now()) ELSE approved_at END,
          canceled_at=CASE WHEN $2='canceled' THEN now() ELSE canceled_at END,
          next_sync=now()+CASE WHEN $2='review' THEN interval '1 hour' ELSE interval '3 minutes' END WHERE contract=$1`,[contract,value]);
        if(!o.rec_id){await state('review');return;}
        const status=await bank.read(o);
        const ended=['CANCELADA','REJEITADA','EXPIRADA'].includes(status);
        if(status==='review'){await state('review');return;}
        const stop=ended||o.stop||o.state==='canceling';
        const approved=status==='APROVADA';
        await state(stop?'canceling':approved?'approved':status==='CRIADA'?'pending':'review');
        const rows=await db.query<Renewal>(`SELECT r.*,r.due_date::text AS due,
          (i.status='open' AND i.paid_cents=0 AND i.total_cents=r.amount_cents AND i.currency='BRL'
            AND i.due_date=r.due_date AND i.subscription_id=$2 AND i.late_fee_cents+i.interest_cents=0) eligible,
          r.due_date-(now() AT TIME ZONE 'America/Sao_Paulo')::date AS days
          FROM saas.pix_renewals r JOIN saas.invoices i ON i.tenant_id=r.tenant_id AND i.id=r.invoice_id
          WHERE r.contract=$1 AND r.tenant_id=$3 AND r.state IN ('queued','sending','scheduled')
          ORDER BY r.due_date FOR UPDATE OF r,i`,[contract,o.subscription_id,o.tenant_id]);
        if(approved&&!stop&&!rows.rowCount)
          await db.query("UPDATE saas.pix_mandates SET next_sync=now()+interval '6 hours' WHERE contract=$1",[contract]);
        let outstanding=false;
        for(const r of rows.rows){
          const set=(value:string)=>db.query('UPDATE saas.pix_renewals SET state=$2,updated_at=now() WHERE txid=$1',[r.txid,value]);
          if(r.state==='queued'){
            if(stop){await set('canceled');continue;}
            if(!r.eligible||r.days<2){await set('review');continue;}
            if(!approved||!o.active||!bank.enabled||r.days>10)continue;
            // The invoice and stable txid are committed by the billing cycle before the network call.
            await set('sending');
            try{await bank.issue(o,r);await set('scheduled');}
            catch{Logger.warn('Emissão Pix pendente de consulta por txid.','PixAutomatic');}
            continue;
          }
          let result:string;
          try{result=await bank.bill(o,r);}
          catch(error){
            if(error instanceof Error&&error.message==='Inter HTTP 404'&&r.state==='sending'){
              await set('review');continue;
            }
            throw error;
          }
          if(['CANCELADA','REJEITADA','EXPIRADA'].includes(result)){await set('canceled');continue;}
          if(result==='CONCLUIDA'){
            const p=await bank.receipt(r);
            if(!p||!r.eligible||o.environment!=='production'){await set('review');continue;}
            const payment=await db.query(`INSERT INTO saas.payment_attempts(tenant_id,invoice_id,provider_code,payment_method_type,
              status,amount_cents,currency,provider_payment_id,idempotency_key)
              VALUES ($1,$2,'inter_pix','pix','approved',$3,'BRL',$4,$5) ON CONFLICT DO NOTHING`,
              [o.tenant_id,r.invoice_id,r.amount_cents,p.endToEndId,r.txid]);
            if(!payment.rowCount){await set('review');continue;}
            await db.query("UPDATE saas.invoices SET status='paid',paid_cents=total_cents,paid_at=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2",
              [o.tenant_id,r.invoice_id,p.horario]);
            await set('paid');
            continue;
          }
          if(!['ATIVA','CRIADA'].includes(result)){await set('review');continue;}
          await set('scheduled');
          if(stop||!r.eligible){
            outstanding=true;
            try{await bank.cancelBill(r);}
            catch{Logger.warn('Cancelamento de mensalidade pendente.','PixAutomatic');}
          }
        }
        if(stop){
          if(!ended){
            try{await bank.cancel(o);}
            catch{Logger.warn('Cancelamento da autorização pendente.','PixAutomatic');}
          }
          else if(!outstanding)await state('canceled');
        }
      });
    }catch{Logger.warn('Recorrência pendente de conferência no Inter.','PixAutomatic');}
  }
}
