import {BadRequestException,Body,Controller,ForbiddenException,Get,Header,HttpException,Injectable,Logger,Post,Query,ServiceUnavailableException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {env} from '../config/env.js';
import {RequireFeatures} from '../common/decorators/require-features.decorator.js';
import {RequirePermissions} from '../common/decorators/require-permissions.decorator.js';
import {TenantDatabaseService} from '../database/tenant-database.service.js';
import {EnginesService} from '../engines/engines.service.js';
import {ProductionService} from './production.service.js';
import {SiegGateway} from './sieg.js';
import {models,readSiegXml,type Channel,type Model,type Role} from './sieg-xml.js';

export const channels:Channel[]=[];
for(const events of [false,true])for(const model of Object.keys(models) as Model[]){
  if(events&&(model==='CFE'||model==='NFSE'))continue;
  const roles:Role[]=['CnpjEmit','CnpjDest'];
  if(model==='CTE')roles.push('CnpjTom','CnpjRem');
  for(const role of roles)channels.push({model,role,events});
}
type Window={from:string;until:string;skip:number};
type Job={tenant_id:string;establishment_id:string;actor:string;lease:string;step:number;cursors:Record<string,Window>};
const iso=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export function intervalFor(last:Window|undefined,today:string):Window{
  if(last?.skip)return last;
  const day=86400000;
  const from=last?iso(Date.parse(last.until)-day):iso(Date.parse(today)-29*day);
  return {from,until:iso(Math.min(Date.parse(today),Date.parse(from)+29*day)),skip:0};
}
const permissions=['fiscal.documents.manage','documents.write','documents.read','documents.download'];
const id=z.string().uuid().transform(s=>s.toLowerCase());

@Injectable()
export class SiegSync {
  private timer?:NodeJS.Timeout;
  private running=false;
  constructor(private readonly db:TenantDatabaseService,private readonly gateway:SiegGateway,
    private readonly ged:ProductionService,private readonly engine:EnginesService){}
  onModuleInit(){
    if(env.ORBE_PROCESS_ROLE==='api'||!env.ORBE_AUTOMATION_USER_ID)return;
    this.timer=setInterval(()=>void this.tick(),15000);
    this.timer.unref();void this.tick();
  }
  onModuleDestroy(){clearInterval(this.timer);}

  private async authorized(){
    const result=await this.db.query(`SELECT core.current_user_id() actor,
      EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
        WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND mr.department_code IN ('ALL','ADMIN','FISCAL')
          AND r.code IN ('orbe-manager','partner-admin')) AND
      saas.has_feature('department.fiscal') AND saas.has_feature('documents.storage') AND
      (SELECT count(DISTINCT p.code) FROM core.membership_roles mr
       JOIN core.role_permissions rp ON rp.role_id=mr.role_id JOIN core.permissions p ON p.id=rp.permission_id
       WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND mr.department_code IN ('ALL','ADMIN','FISCAL')
         AND p.code=ANY($2::text[]))=4 AS ok`,[this.db.currentTenantId(),permissions]);
    return result.rows[0]!;
  }
  async status(establishmentId:string){
    const args=[this.db.currentTenantId(),establishmentId];
    const current=(await this.db.query(`SELECT enabled,next_at AS "nextAt",last_at AS "lastAt",last_error AS error,skipped
      FROM integration.sieg_sync WHERE tenant_id=$1 AND establishment_id=$2`,args)).rows[0];
    const files=(await this.db.query(`SELECT outcome,model,document_key AS key,created_at AS "createdAt",source_id AS source
      FROM integration.sieg_files WHERE tenant_id=$1 AND establishment_id=$2
      ORDER BY created_at DESC LIMIT 12`,args)).rows;
    const totals=(await this.db.query(`SELECT count(*) FILTER(WHERE kind='document')::int documents,
      count(*) FILTER(WHERE kind='cancellation')::int cancellations,
      count(*) FILTER(WHERE outcome IN ('review','closed'))::int pending
      FROM integration.sieg_files WHERE tenant_id=$1 AND establishment_id=$2`,args)).rows[0];
    return {manage:(await this.authorized()).ok,enabled:false,...current,...totals,files};
  }
  async configure(establishmentId:string,enabled:boolean){
    const auth=await this.authorized();
    if(!auth.ok)throw new ForbiddenException('Solicite a alteração à administração do escritório.');
    if(enabled){
      if(env.ORBE_ANTIVIRUS_MODE!=='clamav')throw new ServiceUnavailableException('Ative o ClamAV antes de sincronizar.');
      await this.gateway.access(establishmentId);
    }
    await this.db.query(`INSERT INTO integration.sieg_sync(tenant_id,establishment_id,actor,enabled)
      VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,establishment_id) DO UPDATE
      SET enabled=excluded.enabled,actor=excluded.actor,next_at=now(),lease=NULL,last_error=NULL`,
      [this.db.currentTenantId(),establishmentId,auth.actor,enabled]);
    return this.status(establishmentId);
  }
  private async active(job:Job){
    const locked=await this.db.query(`SELECT 1 FROM integration.sieg_sync
      WHERE tenant_id=$1 AND establishment_id=$2 AND lease=$3 AND enabled AND actor=core.current_user_id() FOR SHARE`,
      [job.tenant_id,job.establishment_id,job.lease]);
    if(!locked.rowCount||!(await this.authorized()).ok||env.ORBE_ANTIVIRUS_MODE!=='clamav')throw new ForbiddenException();
  }
  private async accept(job:Job,channel:Channel,cnpj:string,bytes:Buffer){
    let parsed;
    try{parsed=readSiegXml(bytes,channel,cnpj);}catch{return 'skipped';}
    const {key,kind,invoice}=parsed;
    const {tenant_id:tenant,establishment_id:office,actor}=job;
    const digest=createHash('sha256').update(bytes).digest('hex');
    return this.db.withTenantContext(actor,tenant,async()=>{
      await this.active(job);
      await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[tenant+':books:'+office]);
      const company=await this.db.query("SELECT cnpj FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active' FOR SHARE",[tenant,office]);
      if(String(company.rows[0]?.cnpj).replace(/\D/g,'')!==cnpj)throw new ForbiddenException();
      const scope=[tenant,office,key];
      const known=await this.db.query(`SELECT content_hash,document_type FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2
        AND (document_key=$3 OR content_hash=$4) ORDER BY (document_key=$3) DESC LIMIT 1`,[...scope,digest]);
      if(known.rowCount&&known.rows[0]?.document_type!==channel.model)return 'skipped';
      if(kind==='cancellation'&&channel.role!=='CnpjEmit'&&!known.rowCount){
        const original=await this.db.query(`SELECT 1 FROM integration.sieg_files WHERE tenant_id=$1 AND establishment_id=$2
          AND document_key=$3 AND kind='document' AND model=$4`,[...scope,channel.model]);
        if(!original.rowCount)return 'skipped';
      }
      // An intra-office transaction shares one GED object, with independent fiscal records.
      await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[tenant+':sieg:'+digest]);
      const duplicate=await this.db.query(`SELECT 1 FROM integration.sieg_files s JOIN docs.documents d
        ON d.tenant_id=s.tenant_id AND d.id=s.source_id
        WHERE s.tenant_id=$1 AND s.establishment_id=$2 AND d.sha256=$3`,[tenant,office,digest]);
      if(duplicate.rowCount)return 'duplicate';
      const source=await this.ged.uploadDocument(actor,{fileName:'SIEG-'+channel.model+'-'+(kind==='document'?'XML':'CANCELAMENTO')+'-'+digest.slice(0,16)+'.xml',
        mediaType:'application/xml',base64:bytes.toString('base64'),departmentCode:'FISCAL'});
      const clean=await this.db.query("SELECT 1 FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND sha256=$3 AND scan_status='clean' AND status='active'",[tenant,source.id,digest]);
      if(!clean.rowCount)throw new ServiceUnavailableException('Confira a verificação do GED.');
      let outcome='review';
      if(kind==='cancellation')outcome='event';
      else if(known.rowCount)outcome=known.rows[0]?.content_hash===digest?'existing':'review';
      else if(invoice){
        const closed=await this.db.query(`SELECT 1 FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3
          UNION ALL SELECT 1 FROM accounting.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[tenant,office,invoice.competence]);
        if(closed.rowCount)outcome='closed';
        else{
          try{
            const classify=await this.engine.siegCatalog(office,invoice.competence);
            const analysis=classify(invoice.documentType,invoice.normalizedPayload,String(invoice.grossAmountCents),invoice.issuedAt,key);
            invoice.normalizedPayload={...invoice.normalizedPayload,siegAnalysis:analysis};
            await this.engine.createFiscalDocumentBatch(actor,{establishmentId:office,competence:invoice.competence,
              sourceCode:'INTEGRATION',documents:[{...invoice,contentHash:digest,sourceDocumentId:source.id}]});
            outcome='received';
          }catch(error){if(!(error instanceof BadRequestException))throw error;}
        }
      }
      await this.db.query(`INSERT INTO integration.sieg_files(tenant_id,establishment_id,document_key,model,source_id,kind,outcome)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[...scope,channel.model,source.id,kind,outcome]);
      return outcome;
    });
  }
  private async work(actor:string,job:Job){
    const channel=channels[job.step]!;
    const tag=[channel.model,channel.role,channel.events?'events':'docs'].join('.');
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
    const window=intervalFor(job.cursors[tag],today);
    const identity=[job.tenant_id,job.establishment_id,job.lease];
    try{
      const {client,credential,cnpj}=await this.db.withTenantContext(job.actor,job.tenant_id,async()=>{
        await this.active(job);return this.gateway.access(job.establishment_id);
      });
      const files=await client.page(credential,channel,cnpj,window.from,window.until,window.skip);
      let skipped=0;
      for(const bytes of files)if(await this.accept(job,channel,cnpj,bytes)==='skipped')skipped++;
      const full=files.length===50;
      const cursor={...window,skip:full?window.skip+50:0};
      const next=full||window.until<today?job.step:(job.step+1)%channels.length;
      const seconds=!full&&next===0&&window.until===today?3600:32;
      await this.db.withUserContext(actor,()=>this.db.query(`UPDATE integration.sieg_sync
        SET lease=NULL,last_at=now(),last_error=NULL,cursors=jsonb_set(cursors,ARRAY[$4::text],$5::jsonb),
          step=$6,next_at=now()+$7*interval '1 second',skipped=skipped+$8
        WHERE tenant_id=$1 AND establishment_id=$2 AND lease=$3`,
        [...identity,tag,JSON.stringify(cursor),next,seconds,skipped]));
    }catch(error){
      const status=error instanceof HttpException?error.getStatus():0;
      const rate=status===429;
      const seconds=rate?Math.max(60,Number((error as Error).message.match(/(\d+) s/)?.[1])||60):300;
      const message=rate?'Limite de consultas. Retomada automática.':status===403?'Confira permissões, assinatura e antivírus.':
        'Falha na sincronização. Confira a conexão e o GED. A consulta será repetida.';
      await this.db.withUserContext(actor,()=>this.db.query(`UPDATE integration.sieg_sync SET lease=NULL,
        last_error=$4,next_at=now()+$5*interval '1 second',step=$6 WHERE tenant_id=$1 AND establishment_id=$2 AND lease=$3`,
        [...identity,message,seconds,rate?job.step:(job.step+1)%channels.length]));
    }
  }
  async tick(){
    const actor=env.ORBE_AUTOMATION_USER_ID;
    if(this.running||!actor)return;
    this.running=true;
    try{
      const jobs=await this.db.withUserContext(actor,async()=>(await this.db.query<Job>(`UPDATE integration.sieg_sync s
        SET lease=gen_random_uuid(),next_at=now()+interval '10 minutes' WHERE (tenant_id,establishment_id) IN
          (SELECT tenant_id,establishment_id FROM integration.sieg_sync WHERE enabled AND next_at<=now() AND core.is_platform_admin()
           ORDER BY next_at LIMIT 4 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows);
      await Promise.allSettled(jobs.map(job=>this.work(actor,job))).then(results=>{
        if(results.some(r=>r.status==='rejected'))Logger.warn('Falha ao registrar a sincronização.','SiegSync');
      });
    }catch{Logger.warn('Não foi possível consultar a fila do SIEG.','SiegSync');}
    finally{this.running=false;}
  }
}

@RequireFeatures('department.fiscal','documents.storage')
@RequirePermissions(...permissions)
@Controller('tenants/current/documents/sieg/sync')
export class SiegSyncController{
  constructor(private readonly sync:SiegSync){}
  @Get() @Header('Cache-Control','private, no-store')
  status(@Query('establishmentId') value:string){
    const parsed=id.safeParse(value);
    if(!parsed.success)throw new BadRequestException('Selecione a empresa.');
    return this.sync.status(parsed.data);
  }
  @Post() @Header('Cache-Control','private, no-store')
  change(@Body() input:unknown){
    const body=z.object({establishmentId:id,enabled:z.boolean()}).strict().safeParse(input);
    if(!body.success)throw new BadRequestException('Confira a seleção da empresa.');
    return this.sync.configure(body.data.establishmentId,body.data.enabled);
  }
}
