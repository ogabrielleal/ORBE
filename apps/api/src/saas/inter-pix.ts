import { dynamicCode, validCode } from './pix-code.js';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { env } from '../config/env.js';

export type Order = {
  automatic?:boolean; regular_cents?:number;
  txid:string; owner_id:string; legal_name:string; cnpj:string; amount_cents:number;
  plan_version_id:string; environment:'production'|'sandbox'; created_at:Date; expires_at:Date;
  status:'pending'|'active'|'review'|'expired'|'simulated'; tenant_id:string|null; pix_code:string|null;
};
type Receipt = { chave?:string; txid?:string; valor?:string; endToEndId?:string; horario?:string; devolucoes?:unknown[] };
export type Charge = {
  txid?:string; chave?:string; status?:string; valor?:{original?:string}; pix?:Receipt[];
  location?:string; loc?:{location?:string}; pixCopiaECola?:string; calendario?:{criacao?:string;expiracao?:number};
};
export const decimal = (cents:number) => Math.floor(cents/100)+'.'+String(cents%100).padStart(2,'0');
export function description(o:Order) {
  const date = o.created_at.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
  return o.legal_name+' · CNPJ '+o.cnpj+' · '+date;
}
export function inspectCharge(o:Order,c:Charge,key:string) {
  if(!key || c.txid!==o.txid || c.chave!==key || c.valor?.original!==decimal(o.amount_cents))
    return {state:'review'} as const;
  const expires = Date.parse(c.calendario?.criacao??'') + Number(c.calendario?.expiracao)*1000;
  if(!Number.isFinite(expires))return {state:'review'} as const;
  if(c.status==='ATIVA' && !c.pix?.length){
    if(expires<=Date.now())return {state:'expired'} as const;
    if(!c.pixCopiaECola||!validCode(c.pixCopiaECola))return {state:'review'} as const;
    return {state:'pending',code:c.pixCopiaECola,expires:new Date(expires)} as const;
  }
  if(c.status?.startsWith('REMOVIDA_')&&!c.pix?.length)return {state:'expired'} as const;
  const p=c.pix?.[0],paid=Date.parse(p?.horario??'');
  if(c.status!=='CONCLUIDA'||c.pix?.length!==1||p?.txid!==o.txid||(p.chave!==undefined&&p.chave!==key)||p.valor!==decimal(o.amount_cents)||
     !p.endToEndId||!/^E[A-Za-z0-9]{31}$/.test(p.endToEndId)||p.devolucoes?.length||
     !Number.isFinite(paid)||paid<o.created_at.getTime()-60000||paid>expires||paid>Date.now()+60000)
    return {state:'review'} as const;
  return {state:'paid',receipt:p.endToEndId,paidAt:new Date(paid)} as const;
}

@Injectable()
export class InterPix {
  private cached?:{token:string;until:number};
  private refreshing?:Promise<string>;
  get mode(){return env.ORBE_INTER_MODE;}
  get key(){return (this.mode==='sandbox'?env.ORBE_INTER_SANDBOX_KEY:env.ORBE_INTER_PIX_KEY)?.trim()??'';}
  get ready(){
    return !!(this.mode!=='off' && (this.mode!=='production'||env.NODE_ENV==='production') &&
      env.ORBE_INTER_CLIENT_ID&&env.ORBE_INTER_CLIENT_SECRET&&env.ORBE_INTER_KEY_FILE&&env.ORBE_INTER_CERT_FILE&&
      dynamicCode('pix.example.com/test',env.ORBE_INTER_MERCHANT_NAME??'',env.ORBE_INTER_MERCHANT_CITY??'')&&
      env.ORBE_AUTOMATION_USER_ID&&this.key&&env.ORBE_DEPLOYMENT_MODE==='shared');
  }

  protected async call<T>(path:string,method:string,body?:string,token?:string):Promise<T>{
    if(!this.ready)throw new ServiceUnavailableException('Pix Inter ainda não configurado.');
    const [cert,key]=await Promise.all([readFile(env.ORBE_INTER_CERT_FILE!),readFile(env.ORBE_INTER_KEY_FILE!)]);
    const hostname=this.mode==='sandbox'?'cdpj-sandbox.partners.uatinter.co':'cdpj.partners.bancointer.com.br';
    return new Promise<T>((resolve,reject)=>{
      const req=request({hostname,path,method,cert,key,agent:false,minVersion:'TLSv1.2',rejectUnauthorized:true,
        signal:AbortSignal.timeout(12000),headers:{
          Accept:'application/json',
          ...(body?{'Content-Type':token?'application/json':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)}:{}),
          ...(token?{Authorization:'Bearer '+token}:{}),
          ...(token&&env.ORBE_INTER_ACCOUNT?{'x-conta-corrente':env.ORBE_INTER_ACCOUNT}:{})
        }},res=>{
          const chunks:Buffer[]=[];
          let size=0;
          res.on('error',reject);
          res.on('data',(part:Buffer)=>{
            size+=part.length;
            if(size>262144)res.destroy(new Error('Resposta excedeu o limite.'));
            else chunks.push(part);
          });
          res.on('end',()=>{
            if(res.statusCode===401)this.cached=undefined;
            if(!res.statusCode||res.statusCode<200||res.statusCode>=300)
              return reject(new Error('Inter HTTP '+res.statusCode));
            if(!size&&method==='PATCH')return resolve(undefined as T);
            try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);}
            catch{reject(new Error('Resposta inválida do Inter.'));}
          });
        });
      req.on('error',reject);
      req.end(body);
    });
  }
  protected get scope(){return 'cob.read cob.write pix.read';}
  private async authorize(){
    const body=new URLSearchParams({client_id:env.ORBE_INTER_CLIENT_ID!,client_secret:env.ORBE_INTER_CLIENT_SECRET!,
      grant_type:'client_credentials',scope:this.scope});
    const auth=await this.call<{access_token:string;expires_in:number}>('/oauth/v2/token','POST',body.toString());
    if(!auth.access_token)throw new Error('Autenticação indisponível.');
    this.cached={token:auth.access_token,until:Date.now()+(Number(auth.expires_in)-60)*1000};
    return auth.access_token;
  }
  protected async token(){
    return this.cached&&this.cached.until>Date.now()?this.cached.token:
      await (this.refreshing??=this.authorize().finally(()=>{this.refreshing=undefined;}));
  }
  async charge(o:Order,create=false){
    if(!this.ready||o.environment!==this.mode||!/^[a-zA-Z0-9]{32}$/.test(o.txid))throw new Error('Ambiente de pagamento indisponível.');
    const token=await this.token();
    const body=create?JSON.stringify({calendario:{expiracao:1800},chave:this.key,
      valor:{original:decimal(o.amount_cents),modalidadeAlteracao:0},
      solicitacaoPagador:description(o),infoAdicionais:[
        {nome:'Empresa',valor:o.legal_name},{nome:'CNPJ',valor:o.cnpj},
        {nome:'Data',valor:o.created_at.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})}
      ]}):undefined;
    const charge=await this.call<Charge>('/pix/v2/cob/'+o.txid,create?'PUT':'GET',body,token);
    if(charge.status==='ATIVA'&&!charge.pixCopiaECola){
      charge.pixCopiaECola=dynamicCode(charge.loc?.location??charge.location??'',
        env.ORBE_INTER_MERCHANT_NAME??'',env.ORBE_INTER_MERCHANT_CITY??'');
    }
    if(!create&&charge.status==='CONCLUIDA'&&!charge.pix?.length){
      const query=new URLSearchParams({txId:o.txid,inicio:new Date(o.created_at.getTime()-60000).toISOString(),fim:new Date().toISOString()});
      const result=await this.call<{pix?:Receipt[]}>('/pix/v2/pix?'+query,'GET',undefined,token);
      charge.pix=result.pix?.filter(p=>p.txid===o.txid);
      if(!charge.pix?.length)throw new Error('Aguardando conciliação do recebimento.');
    }
    return charge;
  }
}
