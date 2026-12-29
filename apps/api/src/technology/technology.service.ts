import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { isBuiltinReportCode } from './bi-report.rules.js';

const txt=(v:unknown,min=1,max=4000)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max;
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const json=(v:unknown)=>JSON.stringify(v??{});
const hasSecretKey=(v:unknown):boolean=>{
 if(!v||typeof v!=='object')return false;
 if(Array.isArray(v))return v.some(hasSecretKey);
 return Object.entries(v as Record<string,unknown>).some(([k,x])=>/(password|passwd|secret|token|private.?key|authorization|client.?secret)/i.test(k)||hasSecretKey(x));
};
const safeLimit=(v:number)=>Math.min(Math.max(Number.isInteger(v)?v:50,1),200);

@Injectable()
export class TechnologyService {
 constructor(private readonly db:TenantDatabaseService){}
 private async platform<T>(userId:string,fn:()=>Promise<T>):Promise<T>{
  return this.db.withUserContext(userId,async()=>{
   const r=await this.db.query<{allowed:boolean}>(`SELECT core.is_platform_admin() AS allowed`);
   if(!r.rows[0]?.allowed)throw new ForbiddenException('Acesso restrito à administração tecnológica da ORBE.');
   return fn();
  });
 }
 private async audit(userId:string,action:string,type:string,id:string,details:Record<string,unknown>={}){
  await this.db.query(`INSERT INTO itsm.audit_events(actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5::jsonb)`,[userId,action,type,id,json(details)]);
 }
 async dashboard(userId:string){
  return this.platform(userId,async()=>{
   const [it,integ,bi,know,notif]=await Promise.all([
    this.db.query(`SELECT count(*) FILTER(WHERE status NOT IN ('resolved','closed','cancelled'))::int AS open_tickets,count(*) FILTER(WHERE priority='critical' AND status NOT IN ('resolved','closed','cancelled'))::int AS critical_tickets,(SELECT count(*)::int FROM itsm.assets WHERE status='in_stock') AS assets_in_stock,(SELECT count(*)::int FROM itsm.software_licenses WHERE status='expiring' OR expires_on<=current_date+30) AS licenses_expiring FROM itsm.tickets`),
    this.db.query(`SELECT count(*)::int AS total_runs,count(*) FILTER(WHERE status='queued')::int AS queued,count(*) FILTER(WHERE status='failed' OR status='dead_letter')::int AS failed FROM integration.runs`),
    this.db.query(`SELECT count(*) FILTER(WHERE status='published')::int AS published_dashboards,(SELECT count(*)::int FROM bi.report_runs WHERE status='queued') AS queued_reports FROM bi.dashboards`),
    this.db.query(`SELECT count(*) FILTER(WHERE status='published')::int AS published_articles,(SELECT count(*)::int FROM knowledge.read_assignments WHERE status IN ('assigned','overdue')) AS pending_reads FROM knowledge.articles`),
    this.db.query(`SELECT count(*) FILTER(WHERE status IN ('queued','partially_failed','failed'))::int AS queued_events,(SELECT count(*)::int FROM notifications.deliveries WHERE status IN ('failed','dead_letter')) AS failed_deliveries FROM notifications.events`)
   ]);
   return {itsm:it.rows[0],integrations:integ.rows[0],bi:bi.rows[0],knowledge:know.rows[0],notifications:notif.rows[0]};
  });
 }

 // 18. ITSM extensions only; core ITSM CRUD remains in ManagementService (module D).
 async itsmTicketHistory(userId:string,ticketId:string){
  if(!uuid(ticketId))throw new BadRequestException('ID de chamado inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`SELECT h.id,h.ticket_id AS "ticketId",h.actor_user_id AS "actorUserId",h.from_status AS "fromStatus",h.to_status AS "toStatus",h.note,h.created_at AS "createdAt" FROM itsm.ticket_history h WHERE h.ticket_id=$1 ORDER BY h.created_at`,[ticketId]);return r.rows;});
 }
 async listSlaPolicies(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,code,priority,response_minutes AS "responseMinutes",resolution_minutes AS "resolutionMinutes",active FROM itsm.sla_policies ORDER BY priority`);return r.rows;});}
 async createSlaPolicy(userId:string,b:any){
  if(!txt(b.code,2,80)||!['low','normal','high','critical'].includes(b.priority)||!Number.isInteger(b.responseMinutes)||b.responseMinutes<1||!Number.isInteger(b.resolutionMinutes)||b.resolutionMinutes<1)throw new BadRequestException('Política SLA inválida.');
  return this.platform(userId,async()=>{await this.db.query(`UPDATE itsm.sla_policies SET active=false WHERE priority=$1 AND active=true`,[b.priority]);const r=await this.db.query(`INSERT INTO itsm.sla_policies(code,priority,response_minutes,resolution_minutes) VALUES($1,$2,$3,$4) RETURNING id,code,priority,response_minutes AS "responseMinutes",resolution_minutes AS "resolutionMinutes",active`,[b.code,b.priority,b.responseMinutes,b.resolutionMinutes]);await this.audit(userId,'itsm.sla.created','itsm_sla_policy',requiredRow(r).id);return r.rows[0];});
 }
 async listMaintenanceWindows(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,system_code AS "systemCode",title,starts_at AS "startsAt",ends_at AS "endsAt",status FROM itsm.maintenance_windows ORDER BY starts_at DESC LIMIT 100`);return r.rows;});}
 async createMaintenanceWindow(userId:string,b:any){
  if(!txt(b.systemCode,2,80)||!txt(b.title,3,180)||!b.startsAt||!b.endsAt||new Date(b.endsAt)<=new Date(b.startsAt))throw new BadRequestException('Janela de manutenção inválida.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO itsm.maintenance_windows(system_code,title,starts_at,ends_at,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,system_code AS "systemCode",title,starts_at AS "startsAt",ends_at AS "endsAt",status`,[b.systemCode,b.title,b.startsAt,b.endsAt,userId]);await this.audit(userId,'itsm.maintenance.created','itsm_maintenance',requiredRow(r).id);return r.rows[0];});
 }
 // 19. Integration hub. It creates durable runs and outbox events; provider-specific workers are separate adapters.
 async providers(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT code,name,category,adapter_status AS "adapterStatus",documentation_url AS "documentationUrl" FROM integration.providers ORDER BY category,name`);return r.rows;});}
 async connections(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT c.id,c.tenant_id AS "tenantId",t.legal_name AS "tenantName",c.provider_code AS "providerCode",p.name AS provider,c.display_name AS "displayName",c.mode,c.status,c.config,c.created_at AS "createdAt" FROM integration.connections c JOIN integration.providers p ON p.code=c.provider_code LEFT JOIN core.tenants t ON t.id=c.tenant_id ORDER BY c.created_at DESC`);return r.rows;});}
 async createConnection(userId:string,b:any){
  if(!txt(b.providerCode,2,80)||!txt(b.displayName,2,160)||!['shared','dedicated'].includes(b.mode??'shared')||(b.secretReference!=null&&!/^[a-zA-Z0-9_-]{2,100}$/.test(b.secretReference)))throw new BadRequestException('Conexão inválida.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO integration.connections(tenant_id,provider_code,display_name,mode,secret_reference,config,created_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) RETURNING id,provider_code AS "providerCode",display_name AS "displayName",status`,[b.tenantId??null,b.providerCode,b.displayName,b.mode??'shared',b.secretReference??null,json(b.config),userId]);await this.audit(userId,'integration.connection.created','integration_connection',requiredRow(r).id);return r.rows[0];});
 }
 async queueIntegrationRun(userId:string,id:string,b:any){
  if(!uuid(id)||!txt(b.operationCode,2,100)||!txt(b.idempotencyKey,8,200)||!['inbound','outbound'].includes(b.direction)||hasSecretKey(b.payload))throw new BadRequestException('Execução de integração inválida ou contém segredo. Segredos devem ser referenciados no cofre.');
  return this.platform(userId,async()=>{const c=await this.db.query(`SELECT id,status,tenant_id AS "tenantId",provider_code AS "providerCode" FROM integration.connections WHERE id=$1 FOR UPDATE`,[id]);if(!c.rowCount)throw new NotFoundException('Conexão não encontrada.');if(requiredRow(c).status!=='active')throw new ConflictException('Conexão não está ativa.');
   const hash=createHash('sha256').update(json(b.payload)).digest('hex');
   const existing=await this.db.query(`SELECT id,status FROM integration.runs WHERE connection_id=$1 AND idempotency_key=$2`,[id,b.idempotencyKey]);if(existing.rowCount)return {...existing.rows[0],duplicate:true};
   const r=await this.db.query(`INSERT INTO integration.runs(tenant_id,connection_id,operation_code,idempotency_key,direction,request_hash,payload,payload_summary,created_by) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9) RETURNING id,status,created_at AS "createdAt"`,[requiredRow(c).tenantId,id,b.operationCode,b.idempotencyKey,b.direction,hash,json(b.payload),json({keys:Object.keys(b.payload??{}),payloadHash:hash}),userId]);
   await this.db.query(`INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload) VALUES('integration.run.requested','integration_run',$1,$2::jsonb)`,[requiredRow(r).id,json({runId:requiredRow(r).id,connectionId:id,providerCode:requiredRow(c).providerCode,operationCode:b.operationCode,direction:b.direction})]);
   await this.audit(userId,'integration.run.queued','integration_run',requiredRow(r).id,{connectionId:id,operationCode:b.operationCode});return r.rows[0];
  });
 }
 async integrationRuns(userId:string,limit=100){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT r.id,r.connection_id AS "connectionId",c.display_name AS connection,r.operation_code AS "operationCode",r.direction,r.status,r.attempt_count AS "attemptCount",r.error_summary AS "errorSummary",r.created_at AS "createdAt" FROM integration.runs r JOIN integration.connections c ON c.id=r.connection_id ORDER BY r.created_at DESC LIMIT $1`,[safeLimit(limit)]);return r.rows;});}
 async retryIntegrationRun(userId:string,id:string){
  if(!uuid(id))throw new BadRequestException('ID inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`UPDATE integration.runs SET status='queued',attempt_count=0,available_at=now(),next_retry_at=now(),locked_at=NULL,locked_by=NULL,finished_at=NULL,error_code=NULL,error_summary=NULL,result_summary='{}'::jsonb WHERE id=$1 AND status IN ('failed','dead_letter') RETURNING id,connection_id AS "connectionId",operation_code AS "operationCode",direction`,[id]);if(!r.rowCount)throw new ConflictException('Execução não encontrada ou não pode ser reprocessada.');
   await this.db.query(`INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload) VALUES('integration.run.retry_requested','integration_run',$1,$2::jsonb) ON CONFLICT(event_type,aggregate_type,aggregate_id) DO UPDATE SET status='pending',attempts=0,available_at=now(),locked_at=NULL,locked_by=NULL,last_error=NULL,processed_at=NULL,payload=EXCLUDED.payload`,[id,json({runId:id})]);await this.audit(userId,'integration.run.retried','integration_run',id);return {id,status:'queued'};
  });
 }
 async webhookEndpoints(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,tenant_id AS "tenantId",name,target_url AS "targetUrl",subscribed_events AS "subscribedEvents",status,created_at AS "createdAt" FROM integration.webhook_endpoints ORDER BY created_at DESC`);return r.rows;});}
 async createWebhookEndpoint(userId:string,b:any){
  let url:URL;try{url=new URL(b.targetUrl);}catch{throw new BadRequestException('URL inválida.');}
  const host=url.hostname.toLowerCase();
  const privateHost=host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host==='::1'||host==='0.0.0.0'||/^127\\./.test(host)||/^10\\./.test(host)||/^192\\.168\\./.test(host)||/^169\\.254\\./.test(host)||/^172\\.(1[6-9]|2[0-9]|3[0-1])\\./.test(host)||host==='metadata.google.internal';
  if(url.protocol!=='https:'||privateHost||!host.includes('.')||!txt(b.name,2,120)||!txt(b.secretReference,2,100)||!/^[a-zA-Z0-9_-]{2,100}$/.test(b.secretReference)||!Array.isArray(b.subscribedEvents)||!b.subscribedEvents.length)throw new BadRequestException('Webhook deve usar HTTPS, hostname público, referência de segredo e eventos.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO integration.webhook_endpoints(tenant_id,name,target_url,secret_reference,subscribed_events,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,status`,[b.tenantId??null,b.name,url.toString(),b.secretReference,b.subscribedEvents,userId]);await this.audit(userId,'integration.webhook.created','webhook_endpoint',requiredRow(r).id);return r.rows[0];});
 }

 // 20. BI: fixed, reviewed metric queries; user-supplied SQL is never executed.
 async biDashboard(userId:string){
  return this.platform(userId,async()=>{const [defs,summary]=await Promise.all([
   this.db.query(`SELECT code,name,source_domain AS "sourceDomain",active FROM bi.metric_definitions WHERE active ORDER BY source_domain,code`),
   this.db.query(`SELECT bi.platform_operational_summary() AS summary`)
  ]);return {metrics:defs.rows,...requiredRow(summary).summary,generatedAt:new Date().toISOString()};});
 }
 async listDashboards(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,code,name,description,audience,layout,status,created_at AS "createdAt" FROM bi.dashboards ORDER BY name`);return r.rows;});}
 async createDashboard(userId:string,b:any){
  if(!txt(b.code,2,80)||!txt(b.name,2,160)||!['platform','tenant','department'].includes(b.audience)||!Array.isArray(b.layout))throw new BadRequestException('Dashboard inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO bi.dashboards(code,name,description,audience,layout,created_by) VALUES($1,$2,$3,$4,$5::jsonb,$6) RETURNING id,code,name,status`,[b.code,b.name,b.description??null,b.audience,json(b.layout),userId]);await this.audit(userId,'bi.dashboard.created','bi_dashboard',requiredRow(r).id);return r.rows[0];});
 }
 async listReports(userId:string){
  return this.platform(userId,async()=>(await this.db.query(`SELECT id,code,name FROM bi.report_definitions WHERE active=true ORDER BY name,created_at DESC LIMIT 200`)).rows);
 }
 async createReport(userId:string,b:any){
  if(!txt(b.code,2,80)||!txt(b.name,2,160)||!txt(b.sourceDomain,2,80))throw new BadRequestException('Relatório inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO bi.report_definitions(code,name,description,source_domain,parameters_schema,created_by) VALUES($1,$2,$3,$4,$5::jsonb,$6) RETURNING id,code,name,active`,[b.code,b.name,b.description??null,b.sourceDomain,json(b.parametersSchema),userId]);await this.audit(userId,'bi.report.created','bi_report',requiredRow(r).id);return r.rows[0];});
 }
 async requestReport(userId:string,id:string,b:any){
  if(!uuid(id))throw new BadRequestException('ID inválido.');
  if(b.parameters && (typeof b.parameters!=='object' || Array.isArray(b.parameters) || Object.keys(b.parameters).length>0))throw new BadRequestException('Os relatórios nativos desta versão não recebem parâmetros.');
  return this.platform(userId,async()=>{const d=await this.db.query(`SELECT id,code,active FROM bi.report_definitions WHERE id=$1`,[id]);if(!d.rowCount||!requiredRow(d).active)throw new NotFoundException('Relatório indisponível.');
   if(!isBuiltinReportCode(requiredRow(d).code))throw new ConflictException('Este relatório ainda não possui um executor homologado. Utilize um dos relatórios nativos disponíveis.');
   const r=await this.db.query(`INSERT INTO bi.report_runs(report_id,requested_by,parameters) VALUES($1,$2,$3::jsonb) RETURNING id,status,created_at AS \"createdAt\"`,[id,userId,json(b.parameters)]);
   await this.db.query(`INSERT INTO jobs.queue(queue_name,job_type,payload,idempotency_key,max_attempts) VALUES('bi','bi.report.generate',$1::jsonb,$2,5) ON CONFLICT(queue_name,idempotency_key) DO NOTHING`,[json({reportRunId:requiredRow(r).id}),`bi-report:${requiredRow(r).id}`]);
   await this.db.query(`INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload) VALUES('bi.report.requested','bi_report_run',$1,$2::jsonb) ON CONFLICT(event_type,aggregate_type,aggregate_id) DO NOTHING`,[requiredRow(r).id,json({reportRunId:requiredRow(r).id,reportCode:requiredRow(d).code})]);return r.rows[0];
  });
 }
 async reportRunDetails(userId:string,id:string){
  if(!uuid(id))throw new BadRequestException('ID inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`SELECT rr.id,rd.code AS \"reportCode\",rd.name,rr.status,rr.parameters,rr.output_payload AS \"outputPayload\",rr.output_sha256 AS \"outputSha256\",rr.output_format AS \"outputFormat\",rr.row_count AS \"rowCount\",rr.error_summary AS \"errorSummary\",rr.started_at AS \"startedAt\",rr.finished_at AS \"finishedAt\",rr.generated_at AS \"generatedAt\" FROM bi.report_runs rr JOIN bi.report_definitions rd ON rd.id=rr.report_id WHERE rr.id=$1`,[id]);if(!r.rowCount)throw new NotFoundException('Execução de relatório não encontrada.');return r.rows[0];});
 }

 // 21. Knowledge: immutable versions with independent approval and acknowledgements.
 async listArticles(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT a.id,a.code,a.title,a.summary,a.audience,a.status,a.current_version_id AS "currentVersionId",v.version_number AS version,v.status AS "versionStatus",a.updated_at AS "updatedAt" FROM knowledge.articles a LEFT JOIN knowledge.article_versions v ON v.id=a.current_version_id ORDER BY a.updated_at DESC`);return r.rows;});}
 async createArticle(userId:string,b:any){
  if(!txt(b.code,2,80)||!txt(b.title,3,180)||!txt(b.bodyMarkdown,10,100000)||!['internal','partner','public'].includes(b.audience??'internal'))throw new BadRequestException('Artigo inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO knowledge.articles(code,title,summary,audience,owner_user_id) VALUES($1,$2,$3,$4,$5) RETURNING id,code,title,status`,[b.code,b.title,b.summary??null,b.audience??'internal',userId]);
   const v=await this.db.query(`INSERT INTO knowledge.article_versions(article_id,version_number,body_markdown,change_summary,created_by) VALUES($1,1,$2,$3,$4) RETURNING id,version_number AS version,status`,[requiredRow(r).id,b.bodyMarkdown,b.changeSummary??'Versão inicial',userId]);await this.db.query(`UPDATE knowledge.articles SET current_version_id=$2 WHERE id=$1`,[requiredRow(r).id,requiredRow(v).id]);await this.audit(userId,'knowledge.article.created','knowledge_article',requiredRow(r).id);return {...r.rows[0],version:v.rows[0]};
  });
 }
 async submitArticleVersion(userId:string,id:string,b:any){
  if(!uuid(id)||!txt(b.bodyMarkdown,10,100000))throw new BadRequestException('Nova versão inválida.');
  return this.platform(userId,async()=>{const a=await this.db.query(`SELECT id FROM knowledge.articles WHERE id=$1 FOR UPDATE`,[id]);if(!a.rowCount)throw new NotFoundException('Artigo não encontrado.');
   const n=await this.db.query(`SELECT COALESCE(max(version_number),0)+1 AS next FROM knowledge.article_versions WHERE article_id=$1`,[id]);
   const v=await this.db.query(`INSERT INTO knowledge.article_versions(article_id,version_number,body_markdown,change_summary,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,version_number AS version,status`,[id,requiredRow(n).next,b.bodyMarkdown,b.changeSummary??null,userId]);await this.audit(userId,'knowledge.article.version_created','knowledge_article',id,{version:requiredRow(v).version});return v.rows[0];
  });
 }
 async decideArticleVersion(userId:string,id:string,b:any){
  if(!uuid(id)||!['approved','rejected'].includes(b.decision))throw new BadRequestException('Decisão inválida.');
  return this.platform(userId,async()=>{const v=await this.db.query(`SELECT article_id,created_by,status FROM knowledge.article_versions WHERE id=$1 FOR UPDATE`,[id]);if(!v.rowCount)throw new NotFoundException('Versão não encontrada.');if(requiredRow(v).created_by===userId)throw new ForbiddenException('O autor não pode aprovar a própria versão.');if(!['draft','in_review'].includes(requiredRow(v).status))throw new ConflictException('Versão não está aguardando revisão.');
   if(b.decision==='rejected'){await this.db.query(`UPDATE knowledge.article_versions SET status='superseded' WHERE id=$1`,[id]);return {id,status:'rejected'};}
   await this.db.query(`UPDATE knowledge.article_versions SET status='approved',approved_by=$2 WHERE id=$1`,[id,userId]);await this.db.query(`UPDATE knowledge.articles SET current_version_id=$2,updated_at=now() WHERE id=$1`,[requiredRow(v).article_id,id]);return {id,status:'approved'};
  });
 }
 async publishArticle(userId:string,id:string){
  return this.platform(userId,async()=>{const v=await this.db.query(`SELECT article_id,status FROM knowledge.article_versions WHERE id=$1 FOR UPDATE`,[id]);if(!v.rowCount||requiredRow(v).status!=='approved')throw new ConflictException('Somente versão aprovada pode ser publicada.');
   await this.db.query(`UPDATE knowledge.article_versions SET status='published',published_at=now() WHERE id=$1`,[id]);await this.db.query(`UPDATE knowledge.articles SET status='published',current_version_id=$2,updated_at=now() WHERE id=$1`,[requiredRow(v).article_id,id]);return {id,status:'published'};
  });
 }
 async assignRead(userId:string,id:string,b:any){
  if(!uuid(id)||!Array.isArray(b.userIds)||!b.userIds.length)throw new BadRequestException('Atribuição de leitura inválida.');
  return this.platform(userId,async()=>{const v=await this.db.query(`SELECT id FROM knowledge.article_versions WHERE id=$1 AND status='published'`,[id]);if(!v.rowCount)throw new NotFoundException('Versão publicada não encontrada.');
   const rows=[];for(const u of b.userIds){if(!uuid(u))continue;const r=await this.db.query(`INSERT INTO knowledge.read_assignments(article_version_id,user_id,due_at,assigned_by) VALUES($1,$2,$3,$4) ON CONFLICT(article_version_id,user_id) DO NOTHING RETURNING id`,[id,u,b.dueAt??null,userId]);if(r.rowCount)rows.push(r.rows[0]);}
   return {assigned:rows.length};
  });
 }
 async acknowledgeArticle(userId:string,id:string){
  if(!uuid(id))throw new BadRequestException('Versão inválida.');
  return this.platform(userId,async()=>{const a=await this.db.query(`INSERT INTO knowledge.acknowledgements(article_version_id,user_id) SELECT $1,$2 WHERE EXISTS(SELECT 1 FROM knowledge.read_assignments WHERE article_version_id=$1 AND user_id=$2 AND status IN ('assigned','overdue')) ON CONFLICT(article_version_id,user_id) DO NOTHING RETURNING id`,[id,userId]);if(!a.rowCount)throw new ConflictException('Leitura não atribuída ou já registrada.');
   await this.db.query(`UPDATE knowledge.read_assignments SET status='acknowledged' WHERE article_version_id=$1 AND user_id=$2`,[id,userId]);return {acknowledged:true};
  });
 }

 // 22. Notifications: durable in-app inbox + channel delivery queue and outbox.
 async listTemplates(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,code,channel,subject_template AS "subjectTemplate",body_template AS "bodyTemplate",active FROM notifications.templates ORDER BY code,channel`);return r.rows;});}
 async createTemplate(userId:string,b:any){
  if(!txt(b.code,2,100)||!['in_app','email','webhook'].includes(b.channel)||!txt(b.bodyTemplate,1,10000))throw new BadRequestException('Modelo de notificação inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`INSERT INTO notifications.templates(code,channel,subject_template,body_template,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,code,channel,active`,[b.code,b.channel,b.subjectTemplate??null,b.bodyTemplate,userId]);await this.audit(userId,'notification.template.created','notification_template',requiredRow(r).id);return r.rows[0];});
 }
 async enqueueNotification(userId:string,b:any){
  if(!uuid(b.recipientUserId)||!txt(b.eventType,2,120)||!txt(b.idempotencyKey,8,200)||!['in_app','email','webhook'].includes(b.channel))throw new BadRequestException('Notificação inválida.');
  return this.platform(userId,async()=>{const pref=await this.db.query(`SELECT enabled FROM notifications.preferences WHERE user_id=$1 AND channel=$2 AND event_type IN ($3,'*') ORDER BY CASE WHEN event_type=$3 THEN 0 ELSE 1 END LIMIT 1`,[b.recipientUserId,b.channel,b.eventType]);
   if(pref.rowCount&&!requiredRow(pref).enabled)return {suppressed:true,reason:'user_preference'};
   const ev=await this.db.query(`INSERT INTO notifications.events(tenant_id,recipient_user_id,event_type,template_code,payload,idempotency_key) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT(idempotency_key) DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key RETURNING id,status`,[b.tenantId??null,b.recipientUserId,b.eventType,b.templateCode??null,json(b.payload),b.idempotencyKey]);
   await this.db.query(`INSERT INTO notifications.deliveries(event_id,channel) VALUES($1,$2) ON CONFLICT(event_id,channel) DO NOTHING`,[requiredRow(ev).id,b.channel]);
   await this.db.query(`INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload) VALUES('notification.delivery.requested','notification_event',$1,$2::jsonb) ON CONFLICT(event_type,aggregate_type,aggregate_id) DO NOTHING`,[requiredRow(ev).id,json({notificationEventId:requiredRow(ev).id,channel:b.channel})]);
   return ev.rows[0];
  });
 }
 async notificationInbox(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,tenant_id AS "tenantId",event_type AS "eventType",template_code AS "templateCode",payload,status,created_at AS "createdAt",read_at AS "readAt" FROM notifications.events WHERE recipient_user_id=$1 ORDER BY created_at DESC LIMIT 100`,[userId]);return r.rows;});}
 async markNotificationRead(userId:string,id:string){if(!uuid(id))throw new BadRequestException('ID inválido.');return this.platform(userId,async()=>{const r=await this.db.query(`UPDATE notifications.events SET status='read',read_at=now() WHERE id=$1 AND recipient_user_id=$2 RETURNING id,status,read_at AS "readAt"`,[id,userId]);if(!r.rowCount)throw new NotFoundException('Notificação não encontrada.');return r.rows[0];});}
 async setPreference(userId:string,b:any){if(!['in_app','email','webhook'].includes(b.channel)||!txt(b.eventType,1,120)||typeof b.enabled!=='boolean')throw new BadRequestException('Preferência inválida.');return this.platform(userId,async()=>{await this.db.query(`INSERT INTO notifications.preferences(user_id,channel,event_type,enabled) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,channel,event_type) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()`,[userId,b.channel,b.eventType,b.enabled]);return {channel:b.channel,eventType:b.eventType,enabled:b.enabled};});}

 async integrationRunResult(userId:string,id:string,b:any){
  if(!uuid(id)||!['succeeded','failed','dead_letter'].includes(b.status))throw new BadRequestException('Resultado de integração inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`UPDATE integration.runs SET status=$2,attempt_count=attempt_count+1,error_code=$3,error_summary=$4,result_summary=$5::jsonb,started_at=COALESCE(started_at,now()),finished_at=CASE WHEN $2 IN ('succeeded','dead_letter') THEN now() ELSE NULL END,next_retry_at=CASE WHEN $2='failed' THEN now()+LEAST(3600,30*power(2,LEAST(attempt_count,7))) * interval '1 second' ELSE NULL END WHERE id=$1 AND status IN ('queued','running','failed') RETURNING id,status,attempt_count AS "attemptCount",finished_at AS "finishedAt"`,[id,b.status,b.errorCode??null,b.errorSummary??null,json(b.resultSummary)]);if(!r.rowCount)throw new ConflictException('Execução não encontrada ou já finalizada.');await this.audit(userId,'integration.run.result','integration_run',id,{status:b.status});return r.rows[0];});
 }
 async reportRuns(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT rr.id,rd.code AS "reportCode",rd.name,rr.status,rr.parameters,rr.output_reference AS "outputReference",rr.output_format AS "outputFormat",rr.output_sha256 AS "outputSha256",rr.row_count AS "rowCount",rr.error_summary AS "errorSummary",rr.generated_at AS "generatedAt",rr.created_at AS "createdAt" FROM bi.report_runs rr JOIN bi.report_definitions rd ON rd.id=rr.report_id ORDER BY rr.created_at DESC LIMIT 100`);return r.rows;});}
 async notificationDeliveries(userId:string){return this.platform(userId,async()=>{const r=await this.db.query(`SELECT d.id,d.event_id AS "eventId",e.recipient_user_id AS "recipientUserId",e.event_type AS "eventType",d.channel,d.status,d.attempts,d.error_summary AS "errorSummary",d.sent_at AS "sentAt" FROM notifications.deliveries d JOIN notifications.events e ON e.id=d.event_id ORDER BY d.created_at DESC LIMIT 100`);return r.rows;});}
 async getArticle(userId:string,id:string){if(!uuid(id))throw new BadRequestException('ID inválido.');return this.platform(userId,async()=>{const r=await this.db.query(`SELECT a.id,a.code,a.title,a.summary,a.audience,a.status,v.id AS "versionId",v.version_number AS version,v.body_markdown AS "bodyMarkdown",v.status AS "versionStatus",v.created_at AS "versionCreatedAt" FROM knowledge.articles a LEFT JOIN knowledge.article_versions v ON v.id=a.current_version_id WHERE a.id=$1`,[id]);if(!r.rowCount)throw new NotFoundException('Artigo não encontrado.');return r.rows[0];});}



 async partnerNotificationInbox(userId:string){
  const tenantId=this.db.currentTenantId();
  const r=await this.db.query(`SELECT id,event_type AS "eventType",payload,status,created_at AS "createdAt",read_at AS "readAt" FROM notifications.events WHERE tenant_id=$1 AND recipient_user_id=$2 ORDER BY created_at DESC LIMIT 100`,[tenantId,userId]);
  return r.rows;
 }
 async markPartnerNotificationRead(userId:string,id:string){
  if(!uuid(id))throw new BadRequestException('ID inválido.');
  const r=await this.db.query(`UPDATE notifications.events SET status='read',read_at=now() WHERE id=$1 AND tenant_id=$2 AND recipient_user_id=$3 RETURNING id,status,read_at AS "readAt"`,[id,this.db.currentTenantId(),userId]);
  if(!r.rowCount)throw new NotFoundException('Notificação não encontrada.');
  return r.rows[0];
 }
 async partnerKnowledgeArticles(){
  const r=await this.db.query(`SELECT a.id,a.code,a.title,a.summary,a.audience,v.id AS "versionId",v.version_number AS version,v.published_at AS "publishedAt" FROM knowledge.articles a JOIN knowledge.article_versions v ON v.id=a.current_version_id WHERE a.status='published' AND a.audience IN ('partner','public') ORDER BY a.title`);
  return r.rows;
 }
 async partnerKnowledgeArticle(id:string){
  if(!uuid(id))throw new BadRequestException('ID inválido.');
  const r=await this.db.query(`SELECT a.id,a.code,a.title,a.summary,a.audience,v.version_number AS version,v.body_markdown AS "bodyMarkdown",v.published_at AS "publishedAt" FROM knowledge.articles a JOIN knowledge.article_versions v ON v.id=a.current_version_id WHERE a.id=$1 AND a.status='published' AND a.audience IN ('partner','public')`,[id]);
  if(!r.rowCount)throw new NotFoundException('Artigo publicado não encontrado.');
  return r.rows[0];
 }


 async setConnectionStatus(userId:string,id:string,b:any){
  if(!uuid(id)||!['active','paused','revoked'].includes(b.status))throw new BadRequestException('Status de conexão inválido.');
  return this.platform(userId,async()=>{const c=await this.db.query(`SELECT c.id,c.secret_reference AS "secretReference",p.adapter_status AS "adapterStatus" FROM integration.connections c JOIN integration.providers p ON p.code=c.provider_code WHERE c.id=$1 FOR UPDATE`,[id]);if(!c.rowCount)throw new NotFoundException('Conexão não encontrada.');
   if(b.status==='active'&&(!requiredRow(c).secretReference||requiredRow(c).adapterStatus!=='available'))throw new ConflictException('Conector sem adaptador homologado ou referência de segredo.');
   await this.db.query(`UPDATE integration.connections SET status=$2,updated_at=now() WHERE id=$1`,[id,b.status]);await this.audit(userId,'integration.connection.status','integration_connection',id,{status:b.status});return {id,status:b.status};
  });
 }
 async createMappingRule(userId:string,connectionId:string,b:any){
  if(!uuid(connectionId)||!b.mapping||typeof b.mapping!=='object'||Array.isArray(b.mapping))throw new BadRequestException('Mapeamento inválido.');
  return this.platform(userId,async()=>{const c=await this.db.query(`SELECT id FROM integration.connections WHERE id=$1`,[connectionId]);if(!c.rowCount)throw new NotFoundException('Conexão não encontrada.');
   const n=await this.db.query(`SELECT COALESCE(max(version),0)+1 AS next FROM integration.mapping_rules WHERE connection_id=$1`,[connectionId]);
   const r=await this.db.query(`INSERT INTO integration.mapping_rules(connection_id,version,mapping,created_by) VALUES($1,$2,$3::jsonb,$4) RETURNING id,version,status`,[connectionId,requiredRow(n).next,json(b.mapping),userId]);return r.rows[0];
  });
 }
 async publishMappingRule(userId:string,id:string){
  if(!uuid(id))throw new BadRequestException('ID inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`SELECT id,connection_id FROM integration.mapping_rules WHERE id=$1 FOR UPDATE`,[id]);if(!r.rowCount)throw new NotFoundException('Mapeamento não encontrado.');
   await this.db.query(`UPDATE integration.mapping_rules SET status='retired' WHERE connection_id=$1 AND status='published'`,[requiredRow(r).connection_id]);
   await this.db.query(`UPDATE integration.mapping_rules SET status='published' WHERE id=$1`,[id]);await this.audit(userId,'integration.mapping.published','integration_mapping',id);return {id,status:'published'};
  });
 }
 async setWebhookStatus(userId:string,id:string,b:any){
  if(!uuid(id)||!['active','paused','revoked'].includes(b.status))throw new BadRequestException('Status do webhook inválido.');
  return this.platform(userId,async()=>{const r=await this.db.query(`UPDATE integration.webhook_endpoints SET status=$2 WHERE id=$1 RETURNING id,status`,[id,b.status]);if(!r.rowCount)throw new NotFoundException('Webhook não encontrado.');await this.audit(userId,'integration.webhook.status','webhook_endpoint',id,{status:b.status});return r.rows[0];});
 }


 async setPartnerPreference(userId:string,b:any){
  if(!['in_app','email','webhook'].includes(b.channel)||!txt(b.eventType,1,120)||typeof b.enabled!=='boolean')throw new BadRequestException('Preferência inválida.');
  await this.db.query(`INSERT INTO notifications.preferences(user_id,channel,event_type,enabled) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,channel,event_type) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now()`,[userId,b.channel,b.eventType,b.enabled]);
  return {channel:b.channel,eventType:b.eventType,enabled:b.enabled};
 }

}
