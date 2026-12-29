import {BadGatewayException,BadRequestException,ConflictException,ForbiddenException,Injectable,Logger,ServiceUnavailableException} from '@nestjs/common';
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {z} from 'zod';
import {TenantDatabaseService} from '../database/tenant-database.service.js';
import {env} from '../config/env.js';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const token=z.string().regex(/^[!-~]{1,8192}$/);
const config=z.object({clientId:token,secretKey:token,redirectUri:z.string().url(),encryptionKey:z.string()});
type Partner=z.infer<typeof config>;
type Connection={tenant_id:string;establishment_id:string;encrypted_token:string;client_hash:string;expires_at:Date};
const failed=()=>new BadGatewayException('A SIEG não confirmou a autorização. Confira o cadastro e tente novamente.');
const unavailable=()=>new ServiceUnavailableException('Revise as credenciais de parceiro SIEG no servidor.');
export const headersFor=(p:Partner)=>({'X-Client-Id':p.clientId,'X-Secret-Key':p.secretKey});
export async function partnerConfig(){
  const path=process.env.ORBE_SIEG_PARTNER_FILE;
  if(!path)return;
  try{
    if(!isAbsolute(path))throw Error();
    const p=config.parse(JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,'')));
    const url=new URL(p.redirectUri);
    if(url.username||url.password||url.pathname!=='/sieg-callback.html'||url.search||url.hash||
       (url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw Error();
    const key=Buffer.from(p.encryptionKey,'base64');
    if(key.length!==32||key.toString('base64')!==p.encryptionKey)throw Error();
    return p;
  }catch{throw unavailable();}
}
function seal(p:Partner,scope:string,value:string){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(p.encryptionKey,'base64'),iv);
  cipher.setAAD(Buffer.from(scope));
  return Buffer.concat([iv,cipher.update(value,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
function open(p:Partner,row:Connection){
  try{
    if(hash(p.clientId)!==row.client_hash)throw Error();
    const bytes=Buffer.from(row.encrypted_token,'base64');
    const cipher=createDecipheriv('aes-256-gcm',Buffer.from(p.encryptionKey,'base64'),bytes.subarray(0,12));
    cipher.setAAD(Buffer.from(row.tenant_id+'/'+row.establishment_id));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString('utf8');
  }catch{throw unavailable();}
}

export async function exchange(p:Partner,path:'generate-token'|'refresh'|'revoke',body:object,transport:typeof fetch=fetch){
  try{
    const response=await transport('https://api.sieg.com/api/v1/oauth/'+path,{
      method:'POST',headers:{...headersFor(p),'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if(!response.ok){await response.body?.cancel();throw failed();}
    const reader=response.body?.getReader();
    const chunks:Uint8Array[]=[];
    let size=0;
    while(reader){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>65536){await reader.cancel();throw failed();}
      chunks.push(value);
    }
    const text=Buffer.concat(chunks).toString('utf8').trim();
    const raw=/^[\[{"]/.test(text)?JSON.parse(text):text;
    if(raw===false||raw?.IsFailure||raw?.isFailure||raw?.IsSuccess===false||raw?.isSuccess===false||Number(raw?.StatusCode??raw?.statusCode)>=400)throw failed();
    if(path==='revoke')return '';
    const data=raw?.Data??raw?.data??raw;
    return token.parse(typeof data==='string'?data:data?.Token??data?.token??data?.AccessToken??data?.accessToken??data?.access_token);
  }catch{throw failed();}
}

@Injectable()
export class SiegOAuth {
  private timer?:NodeJS.Timeout;
  constructor(private readonly db:TenantDatabaseService){}
  private async manager(){
    const {rows}=await this.db.query("SELECT core.has_tenant_permission($1,'billing.manage') AS allowed",[this.db.currentTenantId()]);
    return rows[0]?.allowed===true;
  }
  private async settings(){
    if(!await this.manager())throw new ForbiddenException('Apenas a administração do escritório pode alterar a conexão.');
    const p=await partnerConfig();
    if(!p)throw unavailable();
    return p;
  }
  private async row(id:string,lock=false){
    return (await this.db.query<Connection>('SELECT * FROM integration.sieg_connections WHERE tenant_id=$1 AND establishment_id=$2'+
      (lock?' FOR UPDATE':''),[this.db.currentTenantId(),id])).rows[0];
  }
  async status(id:string){
    const p=await partnerConfig();
    if(!p)return;
    const row=await this.row(id);
    const connected=!!row?.encrypted_token;
    const valid=connected&&row.client_hash===hash(p.clientId)&&row.expires_at.getTime()>Date.now();
    return {connected,valid,manage:await this.manager(),expires:row?.expires_at??null};
  }
  async begin(id:string){
    const p=await this.settings(),state=randomBytes(32).toString('hex');
    const result=await this.db.query(`INSERT INTO integration.sieg_connections
      (tenant_id,establishment_id,state_hash,initiated_by,state_until)
      VALUES($1,$2,$3,core.current_user_id(),now()+interval '10 minutes')
      ON CONFLICT(tenant_id,establishment_id) DO UPDATE SET state_hash=excluded.state_hash,
        initiated_by=excluded.initiated_by,state_until=excluded.state_until
      WHERE sieg_connections.encrypted_token IS NULL OR sieg_connections.expires_at<=now()`,
      [this.db.currentTenantId(),id,hash(state)]);
    if(!result.rowCount)throw new ConflictException('Desconecte a conta atual antes de autorizar outra.');
    const url=new URL('https://app.sieg.com/AuthorizeAccess.aspx');
    url.search=new URLSearchParams({clientId:p.clientId,state,accessLevel:'read'}).toString();
    return {url:url.toString(),origin:new URL(p.redirectUri).origin};
  }
  private async save(p:Partner,tenant:string,id:string,value:string,initial:boolean){
    await this.db.query(`UPDATE integration.sieg_connections SET encrypted_token=$3,client_hash=$4,
      state_hash=NULL,initiated_by=NULL,state_until=NULL,expires_at=now()+interval '30 days',refresh_at=now()+interval '27 days',
      connected_by=CASE WHEN $5 THEN core.current_user_id() ELSE connected_by END WHERE tenant_id=$1 AND establishment_id=$2`,
      [tenant,id,seal(p,tenant+'/'+id,value),hash(p.clientId),initial]);
  }
  async complete(id:string,state:string,temporary:string){
    const p=await this.settings(),tenant=this.db.currentTenantId();
    if(!/^[a-f0-9]{64}$/.test(state)||!token.safeParse(temporary).success)throw new BadRequestException('Retorno SIEG inválido.');
    const valid=await this.db.query(`SELECT 1 FROM integration.sieg_connections WHERE tenant_id=$1 AND establishment_id=$2
      AND state_hash=$3 AND initiated_by=core.current_user_id() AND state_until>clock_timestamp() FOR UPDATE`,[tenant,id,hash(state)]);
    if(!valid.rowCount)throw new ConflictException('Autorização expirada ou já utilizada. Inicie uma nova conexão.');
    const value=await exchange(p,'generate-token',{AccessToken:temporary,State:state,RedirectUri:p.redirectUri});
    await this.save(p,tenant,id,value,true);
    return {connected:true};
  }
  async disconnect(id:string){
    const p=await this.settings(),row=await this.row(id,true);
    if(row?.encrypted_token&&row.expires_at.getTime()>Date.now())await exchange(p,'revoke',{Token:open(p,row)});
    await this.db.query('UPDATE integration.sieg_sync SET enabled=false,lease=NULL WHERE tenant_id=$1 AND establishment_id=$2',[this.db.currentTenantId(),id]);
    await this.db.query('DELETE FROM integration.sieg_connections WHERE tenant_id=$1 AND establishment_id=$2',[this.db.currentTenantId(),id]);
    return {connected:false};
  }
  async credentials(id:string){
    const p=await partnerConfig();
    if(!p)return;
    const row=await this.row(id);
    if(!row?.encrypted_token)return;
    if(row.expires_at.getTime()<=Date.now())throw new ConflictException('Reconecte a conta SIEG para continuar.');
    return {headers:headersFor(p),value:open(p,row)};
  }
  onModuleInit(){
    if(!process.env.ORBE_SIEG_PARTNER_FILE||!env.ORBE_AUTOMATION_USER_ID||env.ORBE_PROCESS_ROLE==='api')return;
    const run=()=>void this.refresh().catch(()=>Logger.warn('Confira a configuração do parceiro SIEG.','SiegOAuth'));
    this.timer=setInterval(run,15*60000);this.timer.unref();run();
  }
  onModuleDestroy(){clearInterval(this.timer);}
  async refresh(){
    const p=await partnerConfig(),actor=env.ORBE_AUTOMATION_USER_ID;
    if(!p||!actor)return;
    const due=await this.db.withUserContext(actor,async()=>(await this.db.query(`
      SELECT tenant_id,establishment_id,connected_by FROM integration.sieg_connections
      WHERE core.is_platform_admin() AND refresh_at<=now() AND expires_at>now()
      ORDER BY refresh_at LIMIT 20`)).rows);
    for(const item of due){
      try{
        await this.db.withTenantContext(item.connected_by,item.tenant_id,async()=>{
        const row=(await this.db.query<Connection>(`SELECT c.* FROM integration.sieg_connections c
          JOIN core.establishments e ON (c.tenant_id,c.establishment_id)=(e.tenant_id,e.id)
          WHERE c.tenant_id=$1 AND c.establishment_id=$2 AND c.connected_by=core.current_user_id() AND e.status='active'
            AND refresh_at<=now() AND expires_at>now() FOR UPDATE OF c SKIP LOCKED`,[item.tenant_id,item.establishment_id])).rows[0];
        if(!row||!await this.manager())return;
        let value:string;
        try{value=await exchange(p,'refresh',{Token:open(p,row)});}
        catch{
          await this.db.query("UPDATE integration.sieg_connections SET refresh_at=now()+interval '1 hour' WHERE tenant_id=$1 AND establishment_id=$2",[row.tenant_id,row.establishment_id]);
          Logger.warn('Renovação pendente. Verifique as permissões SIEG.','SiegOAuth');
          return;
        }
        await this.save(p,row.tenant_id,row.establishment_id,value,false);
        });
      }catch{Logger.warn('Não foi possível confirmar o acesso para renovar a autorização SIEG.','SiegOAuth');}
    }
  }
}
