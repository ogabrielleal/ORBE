import { BadGatewayException, BadRequestException, Body, Controller, Get, Header, HttpException, NotFoundException, Post, Query, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { crc32, gunzipSync } from 'node:zlib';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { fromBufferPromise } from 'yauzl';
import { z } from 'zod';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

const id=z.string().uuid().transform(s=>s.toLowerCase());
const query=z.object({
  establishmentId:id, competence:z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
  model:z.enum(['NFE','NFSE','NFCE']), direction:z.enum(['ENTRADA','SAIDA']),
  skip:z.number().int().min(0).max(1000000).multipleOf(50)
}).strict();
type Filter=z.output<typeof query> & {cnpj:string};
const MB=1024*1024, pageSize=50;
const invalid=()=>new BadGatewayException('Resposta inválida ou acima do limite do SIEG. Confira o lote na origem.');
const digest=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');

async function unpack(payload:unknown){
  if(payload && typeof payload==='object'&&!Array.isArray(payload)){
    const p=payload as Record<string,unknown>;
    if(/erro|fail|false/i.test(String(p.Status??p.status)) || Number(p.Codigo)>=400)throw invalid();
    payload=p.Xmls??p.xmls??p.Zip??p.zip??p.Data??p.data??p.Dados??p.dados??p.Mensagens;
  }
  const parts=Array.isArray(payload)?payload:[payload];
  const files:Buffer[]=[];
  let remaining=25*MB;
  function add(bytes:Buffer){
    remaining-=bytes.length;
    if(remaining<0||bytes.length>10*MB||files.length>=pageSize)throw invalid();
    files.push(bytes);
  }
  if(parts.length>pageSize)throw invalid();
  for(const part of parts){
    if(typeof part!=='string'||!part.length||!/^[a-zA-Z0-9+/\r\n]+=*$/u.test(part))throw invalid();
    const raw=Buffer.from(part,'base64');
    if(raw[0]===31&&raw[1]===139)add(gunzipSync(raw,{maxOutputLength:Math.min(remaining,10*MB)}));
    else if(raw[0]===80&&raw[1]===75){
      const zip=await fromBufferPromise(raw,{strictFileNames:true});
      try{
        if(zip.entryCount>100)throw invalid();
        for await(const entry of zip.eachEntry()){
          if(entry.fileName.endsWith('/'))continue;
          if(entry.isEncrypted()||!entry.fileName.toLowerCase().endsWith('.xml')||
            entry.uncompressedSize>Math.min(remaining,10*MB)||files.length>=pageSize)throw invalid();
          const stream=await zip.openReadStreamPromise(entry);
          const chunks:Buffer[]=[];
          let total=0;
          for await(const chunk of stream){
            total+=chunk.length;
            if(total>entry.uncompressedSize)throw invalid();
            chunks.push(chunk);
          }
          const bytes=Buffer.concat(chunks);
          if(total!==entry.uncompressedSize||crc32(bytes)!==entry.crc32)throw invalid();
          add(bytes);
        }
      }finally{zip.close();}
    }else add(raw);
  }
  return files;
}

// Never forward another company's XML, even if upstream ignored the requested filters.
function matches(bytes:Buffer,f:Filter){
  const latin=/encoding=["'](iso-8859-1|windows-1252)["']/i.test(bytes.subarray(0,150).toString());
  const xml=new TextDecoder(latin?'windows-1252':'utf-8',{fatal:true}).decode(bytes);
  if(/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)return false;
  const tree=new XMLParser({removeNSPrefix:true,processEntities:false,parseTagValue:false}).parse(xml);
  function find(node:unknown,names:string[],depth=0):unknown[]{
    if(depth>70)throw invalid();
    if(!node||typeof node!=='object')return [];
    const found:unknown[]=[];
    for(const [key,value] of Object.entries(node)){
      if(names.includes(key))found.push(...(Array.isArray(value)?value:[value]));
      found.push(...find(value,names,depth+1));
    }
    return found;
  }
  function single(node:unknown,...names:string[]){
    const values=find(node,names);
    return values.length===1?values[0]:undefined;
  }
  if(find(tree,['infNFe','infNFSe','InfNfse']).length!==1||find(tree,['CancelamentoNfse','infEvento']).length||
    find(tree,['cStat']).some(status=>!['100','150'].includes(String(status))))return false;
  const service=f.model==='NFSE';
  const root=service?single(tree,'infNFSe','InfNfse'):single(tree,'infNFe');
  if(!root)return false;
  const ide=service?root:single(root,'ide');
  if(!service&&single(ide,'mod')!==(f.model==='NFE'?'55':'65'))return false;
  const date=single(ide,'dhEmi')??single(ide,'dEmi')??single(ide,'DataEmissao')??single(ide,'dhProc');
  const issuer=single(root,'emit')??(service?single(root,'PrestadorServico','prest','Prestador'):undefined);
  const buyer=service?single(root,'toma','TomadorServico','Tomador'):single(root,'dest');
  const party=f.direction==='SAIDA'?issuer:buyer;
  const cnpj=single(party,'CNPJ','Cnpj');
  if(typeof date!=='string'||!date.startsWith(f.competence+'-'))return false;
  const day=date.slice(0,10),parsed=new Date(day+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().startsWith(day)&&typeof cnpj==='string'&&
    cnpj.replace(/[.\/-]/g,'')===f.cnpj;
}

async function content(response:Response,limit:number){
  if(response.status===204)return [];
  const reader=response.body?.getReader();
  if(!reader)throw invalid();
  const chunks:Uint8Array[]=[];
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    limit-=value.length;
    if(limit<0){await reader.cancel();throw invalid();}
    chunks.push(value);
  }
  const raw=Buffer.concat(chunks).toString('utf8').trim();
  return /^[\[{"]/.test(raw)?JSON.parse(raw):raw;
}

export class SiegClient {
  private readonly limits=new Map<string,number[]>();
  private token?:{value:string;expires:number};
  constructor(private readonly transport:typeof fetch=fetch){}
  private async post(path:string,headers:Record<string,string>,body?:object){
    return this.transport('https://api.sieg.com/api/v1/'+path,{
      method:'POST',headers:{Accept:'application/json','Content-Type':'application/json',...headers},
      redirect:'error',signal:AbortSignal.timeout(18000),body:body?JSON.stringify(body):undefined
    });
  }
  private pending?:Promise<string>;
  private async jwt(){
    if(!this.pending)this.pending=this.authenticate().finally(()=>{this.pending=undefined;});
    return this.pending;
  }
  private async authenticate(){
    if(this.token&&this.token.expires>Date.now())return this.token.value;
    const response=await this.post('create-jwt',{'X-Access-Mode':'direct'});
    if(!response.ok){await response.body?.cancel();throw new BadGatewayException('Falha na autenticação do SIEG.');}
    const raw=await content(response,65536);
    const obj=raw?.data??raw?.Data??raw;
    const value=typeof obj==='string'?obj:obj?.token??obj?.Token??obj?.access_token??obj?.jwt??obj?.accessToken;
    if(typeof value!=='string'||!value||/\s/.test(value))throw invalid();
    this.token={value,expires:Date.now()+23*3600000};
    return value;
  }
  private throttle(seconds:number):never{
    throw new HttpException('Limite do SIEG atingido. Tente novamente em '+Math.ceil(seconds)+' s.',429);
  }
  async download(apiKey:string,f:Filter){
    const scope=digest(apiKey);
    const [year,month]=f.competence.split('-').map(Number);
    const end=new Date(Date.UTC(year!,month!,0)).toISOString().slice(0,10);
    const filters={TipoXml:{NFE:1,NFSE:3,NFCE:4}[f.model],Take:pageSize,Skip:f.skip,BaixarEventos:false,
      [f.direction==='SAIDA'?'CnpjEmit':'CnpjDest']:f.cnpj,
      DataEmissaoInicio:f.competence+'-01'+(f.model==='NFSE'?'':'T00:00:00'),
      DataEmissaoFim:end+(f.model==='NFSE'?'':'T23:59:59.999')};
    try{
      for(let attempt=0;attempt<2;attempt++){
        const jwt=await this.jwt();
        const now=Date.now(),until=(this.limits.get(scope)??[]).filter(t=>t>now);
        if(until.length>=2)this.throttle((until[0]!-now)/1000);
        this.limits.set(scope,[...until,now+60000]);
        const response=await this.post('baixar-xmls',{Authorization:'Bearer '+jwt,'X-API-Key':apiKey},filters);
        if(!response.ok){
          await response.body?.cancel();
          if(response.status===401&&!attempt){this.token=undefined;continue;}
          if(response.status===429){
            const retry=response.headers.get('retry-after');
            const seconds=Math.max(60,Number(retry)||((Date.parse(retry??'')-Date.now())/1000)||60);
            const wait=Date.now()+seconds*1000;
            this.limits.set(scope,[wait,wait]);this.throttle(seconds);
          }
          throw new BadGatewayException('SIEG recusou a consulta (HTTP '+response.status+'). Confira o acesso e os filtros.');
        }
        const raw=await unpack(await content(response,36*MB));
        const seen=new Set<string>();
        const files:{name:string;base64:string}[]=[];
        let duplicates=0;
        for(const [i,bytes] of raw.entries()){
          const hash=digest(bytes);
          if(seen.has(hash)){duplicates++;continue;}
          seen.add(hash);
          try{if(!matches(bytes,f))continue;}catch{continue;}
          files.push({name:'SIEG-'+f.model+'-'+f.competence+'-'+(i+1+f.skip)+'.xml',base64:bytes.toString('base64')});
        }
        return {files,duplicates,rejected:raw.length-files.length-duplicates,nextSkip:raw.length===pageSize?f.skip+pageSize:null};
      }
    }catch(err){if(err instanceof HttpException)throw err;}
    throw new BadGatewayException('Falha na comunicação ou leitura do lote do SIEG.');
  }
}

@RequireFeatures('department.fiscal','documents.storage')
@RequirePermissions('fiscal.documents.manage','documents.write','documents.read','documents.download')
@Controller('tenants/current/documents/sieg')
export class SiegController {
  private readonly client=new SiegClient();
  constructor(private readonly db:TenantDatabaseService){}
  private async context(establishmentId:string){
    const tenant=this.db.currentTenantId();
    const {rows}=await this.db.query('SELECT cnpj FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status=$3',[tenant,establishmentId,'active']);
    if(!rows[0])throw new NotFoundException('Empresa ativa não encontrada.');
    const cnpj=String(rows[0].cnpj).replace(/[.\/-]/g,'');
    if(!/^\d{14}$/.test(cnpj))throw new BadRequestException('O SIEG exige CNPJ numérico de 14 dígitos.');
    const file=process.env.ORBE_SIEG_CONFIG_FILE;
    if(!file)return {cnpj,apiKey:''};
    try{
      if(!isAbsolute(file))throw Error();
      const data=JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
      const key=data[tenant]?.[establishmentId]?.apiKey??'';
      if(typeof key!=='string'||(key&&!/^[!-~]{1,4096}$/.test(key)))throw Error();
      return {cnpj,apiKey:key};
    }catch{throw new ServiceUnavailableException('Revise o arquivo privado de configuração do SIEG.');}
  }
  @Get() @Header('Cache-Control','private, no-store')
  async status(@Query('establishmentId') value:string){
    const parsed=id.safeParse(value);
    if(!parsed.success)throw new BadRequestException('Selecione a empresa.');
    return {configured:!!(await this.context(parsed.data)).apiKey};
  }
  @Post('batch') @Header('Cache-Control','private, no-store')
  async batch(@Body() body:unknown){
    const parsed=query.safeParse(body);
    if(!parsed.success)throw new BadRequestException('Confira os filtros do SIEG.');
    const {cnpj,apiKey}=await this.context(parsed.data.establishmentId);
    if(!apiKey)throw new ServiceUnavailableException('Configure o SIEG para esta empresa no servidor.');
    return this.client.download(apiKey,{...parsed.data,cnpj});
  }
}
