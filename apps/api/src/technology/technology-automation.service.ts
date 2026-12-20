import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { env } from '../config/env.js';

@Injectable()
export class TechnologyAutomationService implements OnModuleInit,OnModuleDestroy {
 private timer:NodeJS.Timeout|undefined;
 private running=false;
 constructor(private readonly db:TenantDatabaseService){}
 onModuleInit(){
  const userId=env.ORBE_AUTOMATION_USER_ID;
  if(!['worker','all'].includes(env.ORBE_PROCESS_ROLE)||!userId)return; // fail closed: no scheduler identity configured.
  this.timer=setInterval(()=>void this.tick(userId).catch(e=>console.error('[ORBE technology automation]',e)),60_000);
  this.timer.unref?.();
  void this.tick(userId).catch(e=>console.error('[ORBE technology automation]',e));
 }
 onModuleDestroy(){if(this.timer)clearInterval(this.timer);}
 private async tick(userId:string){
  if(this.running)return;this.running=true;
  try{
   await this.db.withUserContext(userId,async()=>{
    const admin=await this.db.query(`SELECT core.is_platform_admin() AS allowed`);
    if(!admin.rows[0]?.allowed)return;
    // Turn overdue mandatory reading assignments into idempotent in-app notifications.
    await this.db.query(`UPDATE knowledge.read_assignments SET status='overdue' WHERE status='assigned' AND due_at<now()`);
    await this.db.query(`
      INSERT INTO notifications.events(recipient_user_id,event_type,template_code,payload,idempotency_key)
      SELECT ra.user_id,'knowledge.reading.overdue',NULL,
             jsonb_build_object('assignmentId',ra.id,'articleVersionId',ra.article_version_id,'dueAt',ra.due_at),
             'knowledge-reading-overdue:'||ra.id::text
        FROM knowledge.read_assignments ra
       WHERE ra.status='overdue'
      ON CONFLICT(idempotency_key) DO NOTHING`);
    await this.db.query(`
      INSERT INTO notifications.deliveries(event_id,channel)
      SELECT e.id,'in_app' FROM notifications.events e
       WHERE e.event_type='knowledge.reading.overdue'
      ON CONFLICT(event_id,channel) DO NOTHING`);
    // Expiring software licenses are surfaced to platform administrators once per license/date.
    await this.db.query(`
      INSERT INTO notifications.events(recipient_user_id,event_type,payload,idempotency_key)
      SELECT pa.user_id,'itsm.license.expiring',
             jsonb_build_object('licenseId',l.id,'productName',l.product_name,'expiresOn',l.expires_on),
             'itsm-license-expiring:'||l.id::text||':'||l.expires_on::text||':'||pa.user_id::text
        FROM itsm.software_licenses l CROSS JOIN core.platform_admins pa
       WHERE pa.status='active' AND l.expires_on BETWEEN current_date AND current_date+30
      ON CONFLICT(idempotency_key) DO NOTHING`);
    await this.db.query(`
      INSERT INTO notifications.deliveries(event_id,channel)
      SELECT e.id,'in_app' FROM notifications.events e
       WHERE e.event_type='itsm.license.expiring'
      ON CONFLICT(event_id,channel) DO NOTHING`);
    // In-app is delivered inside the ERP; external channels remain queued until adapters are configured.
    const claimed=await this.db.query(`
      WITH picked AS (
        SELECT d.id,d.event_id FROM notifications.deliveries d
         WHERE d.channel='in_app' AND d.status='queued'
         ORDER BY d.created_at LIMIT 100 FOR UPDATE SKIP LOCKED
      )
      UPDATE notifications.deliveries d SET status='sent',attempts=attempts+1,sent_at=now()
        FROM picked p WHERE d.id=p.id RETURNING d.event_id`);
    if(claimed.rowCount){
      await this.db.query(`UPDATE notifications.events e SET status='sent' WHERE e.id=ANY($1::uuid[]) AND e.status='queued'`,[claimed.rows.map(x=>x.event_id)]);
    }
   });
  }finally{this.running=false;}
 }
}
