import {BadGatewayException,BadRequestException,Controller,Get,HttpException,NotFoundException,Param,ServiceUnavailableException} from '@nestjs/common';
import {z} from 'zod';
import {isValidCnpj,normalizeCnpj} from '../common/cnpj.js';
import {cityState} from '../common/municipality.js';
import {RequirePermissions} from '../common/decorators/require-permissions.decorator.js';
import {env} from '../config/env.js';
import {TenantDatabaseService} from '../database/tenant-database.service.js';

// Only these fields leave the parser. Partners, phones, e-mails and addresses are dropped before anything is stored or returned.
const answer=z.object({
  razao_social:z.string(),nome_fantasia:z.string().nullish(),uf:z.string().nullish(),
  codigo_municipio_ibge:z.number().int().nullish(),descricao_situacao_cadastral:z.string().nullish(),
  cnae_fiscal:z.number().int().nullish(),cnaes_secundarios:z.array(z.object({codigo:z.number().int()})).nullish(),
  opcao_pelo_simples:z.boolean().nullish(),opcao_pelo_mei:z.boolean().nullish()
});
export type Company={legalName:string;tradeName:string;state:string;municipalityCode:string;taxRegimeCode:string;cnaes:string[];situation:string};

export function readCompany(data:unknown):Company{
  const r=answer.parse(data);
  const city=String(r.codigo_municipio_ibge??''),state=cityState(city);
  const cnaes=[r.cnae_fiscal,...(r.cnaes_secundarios??[]).map(c=>c.codigo)].filter((n):n is number=>!!n).map(n=>String(n).padStart(7,'0'));
  // The registered name of a sole trader may end with the owner's CPF.
  const legalName=r.razao_social.replace(/\s*\d{3}\.?\d{3}\.?\d{3}-?\d{2}\s*$/,'').trim();
  return {legalName:legalName.slice(0,180),tradeName:(r.nome_fantasia??'').trim().slice(0,180),state:state??(/^[A-Z]{2}$/.test(r.uf??'')?r.uf!:''),
    municipalityCode:state?city:'',taxRegimeCode:r.opcao_pelo_mei?'MEI':r.opcao_pelo_simples?'SIMPLES':'',
    cnaes:[...new Set(cnaes)].slice(0,100),situation:(r.descricao_situacao_cadastral??'').slice(0,40)};
}

export async function lookupCompany(cnpj:string,request:typeof fetch=fetch):Promise<Company>{
  let response:Response;
  try{response=await request('https://brasilapi.com.br/api/cnpj/v1/'+cnpj,{redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(8000)});}
  catch{throw new BadGatewayException('A consulta pública não respondeu. Preencha os dados manualmente.');}
  if(response.status===404||response.status===400)throw new NotFoundException('CNPJ não encontrado na consulta pública.');
  if(response.status===429)throw new HttpException('Limite da consulta pública atingido. Aguarde alguns minutos.',429);
  if(!response.ok)throw new BadGatewayException('A consulta pública está indisponível. Preencha os dados manualmente.');
  try{
    const text=await response.text();
    if(text.length>1_000_000)throw Error('size');
    return readCompany(JSON.parse(text));
  }catch{throw new BadGatewayException('A consulta pública respondeu em formato inesperado. Preencha os dados manualmente.');}
}

// Off by default: each query tells a third party which company the office is registering.
@Controller('tenants/current/company-lookup')
@RequirePermissions('portfolio.write')
export class CompanyLookupController{
  private readonly recent=new Map<string,number[]>();
  constructor(private readonly db:TenantDatabaseService){}

  @Get()
  status(){return {enabled:env.ORBE_CNPJ_LOOKUP==='brasilapi'};}

  @Get(':cnpj')
  async find(@Param('cnpj') raw:string){
    if(env.ORBE_CNPJ_LOOKUP!=='brasilapi')throw new ServiceUnavailableException('A consulta pública de CNPJ está desativada.');
    if(!isValidCnpj(raw))throw new BadRequestException('Confira os dígitos do CNPJ.');
    const cnpj=normalizeCnpj(raw),tenant=this.db.currentTenantId(),now=Date.now();
    const calls=(this.recent.get(tenant)??[]).filter(time=>now-time<60_000);
    if(calls.length>=5)throw new HttpException('Aguarde um minuto para consultar outro CNPJ.',429);
    this.recent.set(tenant,[...calls,now]);
    const company=await lookupCompany(cnpj);
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,core.current_user_id(),'portfolio.cnpj.lookup','company',$2,'{"provider":"brasilapi"}')`,[tenant,cnpj]);
    return company;
  }
}
