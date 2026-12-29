import {Controller,Get,Inject,NotFoundException,Param,ParseUUIDPipe} from '@nestjs/common';
import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {normalizeCnpj} from '../common/cnpj.js';
import {cityState} from '../common/municipality.js';
import {RequirePermissions} from '../common/decorators/require-permissions.decorator.js';
import {RequireFeatures} from '../common/decorators/require-features.decorator.js';
import {TenantDatabaseService} from '../database/tenant-database.service.js';
import {DOCUMENT_STORAGE} from './storage/document-storage.factory.js';
import type {DocumentStoragePort} from './storage/document-storage.port.js';

export type Facts={city?:string;state?:string;stateRegistration?:string;municipalRegistration?:string;regime?:string;incidence?:string};
export type Found={value:string;source:string;count:number};
const limit=2_000_000;

function field(node:unknown,key:string,depth=0):string{
  if(!node||typeof node!=='object'||depth>32)return '';
  const own=(node as Record<string,unknown>)[key];
  if(typeof own==='string')return own.trim();
  for(const value of Object.values(node)){
    const found=field(value,key,depth+1);
    if(found)return found;
  }
  return '';
}
const clean=(value:string,max:number)=>{const text=value.replace(/[.\/\s-]/g,'').toUpperCase();return /^[A-Z0-9]+$/.test(text)&&text.length<=max?text:undefined;};

/** Registration data of the company as issuer of its own note. Undefined when the XML belongs to someone else or cannot be read. */
export function issuerFacts(bytes:Buffer,cnpj:string):Facts|undefined{
  if(bytes.length>limit)return undefined;
  try{
    const latin=/encoding=["'](iso-8859-1|windows-1252)["']/i.test(bytes.subarray(0,150).toString());
    const xml=new TextDecoder(latin?'windows-1252':'utf-8',{fatal:true}).decode(bytes);
    if(/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)return undefined;
    const tree=new XMLParser({removeNSPrefix:true,ignoreAttributes:true,processEntities:false,parseTagValue:false}).parse(xml);
    const goods=(tree.nfeProc?.NFe??tree.NFe)?.infNFe;
    const service=tree.NFSe?.infNFSe??tree.CompNfse?.Nfse?.InfNfse??tree.Nfse?.InfNfse;
    const root=goods??service;
    if(!root)return undefined;
    const issuer=goods?root.emit:root.emit??root.PrestadorServico??root.Prestador??root.DPS?.infDPS?.prest;
    if(normalizeCnpj(field(issuer,'CNPJ')||field(issuer,'Cnpj'))!==normalizeCnpj(cnpj))return undefined;
    const city=field(issuer,'cMun')||field(issuer,'CodigoMunicipio');
    const incidence=goods?'':field(root,'cLocIncid')||field(root,'MunicipioIncidencia');
    const facts:Facts={
      city:cityState(city)?city:undefined,
      state:cityState(city)??(/^[A-Z]{2}$/.test(field(issuer,'UF')||field(issuer,'Uf'))?field(issuer,'UF')||field(issuer,'Uf'):undefined),
      stateRegistration:clean(field(issuer,'IE'),14),
      municipalRegistration:clean(field(issuer,'IM')||field(issuer,'InscricaoMunicipal'),20),
      incidence:cityState(incidence)?incidence:undefined
    };
    if(goods){
      const crt=field(issuer,'CRT');
      facts.regime=({1:'SIMPLES',2:'SIMPLES',3:'NORMAL',4:'MEI'} as Record<string,string>)[crt]??(field(root,'CSOSN')?'SIMPLES':undefined);
    }else{
      facts.regime=({1:'NORMAL',2:'MEI',3:'SIMPLES'} as Record<string,string>)[field(root,'opSimpNac')]??
        ({1:'SIMPLES',2:'NORMAL'} as Record<string,string>)[field(root,'OptanteSimplesNacional')];
    }
    return facts;
  }catch{return undefined;}
}

/** Distinct values per field. The most frequent comes first and names the most recent note that carries it. */
export function gather(notes:{label:string;facts:Facts}[]):Record<keyof Facts,Found[]>{
  const out:Record<keyof Facts,Found[]>={city:[],state:[],stateRegistration:[],municipalRegistration:[],regime:[],incidence:[]};
  for(const {label,facts} of notes)for(const key of Object.keys(out) as (keyof Facts)[]){
    const value=facts[key];
    if(!value)continue;
    const known=out[key].find(item=>item.value===value);
    if(known)known.count++;else out[key].push({value,source:label,count:1});
  }
  for(const list of Object.values(out))list.sort((a,b)=>b.count-a.count);
  return out;
}

@Controller('tenants/current/calculation-defaults')
@RequireFeatures('engine.rules','department.fiscal')
export class CompanySetupController{
  constructor(private readonly db:TenantDatabaseService,@Inject(DOCUMENT_STORAGE) private readonly storage:DocumentStoragePort){}

  // Reads up to five goods and five service notes issued by the company. Returns only its own registration data and changes nothing.
  @Get(':id/suggestions')
  @RequirePermissions('engine.rules.read','fiscal.documents.read','documents.read')
  async suggestions(@Param('id',ParseUUIDPipe) id:string){
    const tenant=this.db.currentTenantId();
    const {rows:[company]}=await this.db.query<{cnpj:string;city:string|null;state:string|null;stateRegistration:string|null;
      municipalRegistration:string|null;regime:string|null;editable:boolean}>(`SELECT cnpj,municipality_code AS city,state,
        state_registration AS "stateRegistration",municipal_registration AS "municipalRegistration",tax_regime_code AS regime,
        core.has_tenant_permission(tenant_id,'portfolio.write') AS editable
      FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[tenant,id]);
    if(!company)throw new NotFoundException('Empresa não encontrada.');
    const {rows}=await this.db.query<{type:string;number:string|null;date:string;path:string}>(`SELECT type,number,date,path FROM (
        SELECT f.document_type AS type,f.document_number AS number,f.issued_at::text AS date,d.storage_key AS path,
          row_number() OVER (PARTITION BY f.document_type='NFSE' ORDER BY f.issued_at DESC,f.id) AS position
        FROM tax.fiscal_documents f JOIN docs.documents d ON d.tenant_id=f.tenant_id AND d.id=f.source_document_id
        WHERE f.tenant_id=$1 AND f.establishment_id=$2 AND f.status<>'rejected' AND f.document_type IN ('NFE','NFCE','NFSE')
          AND regexp_replace(upper(f.issuer_cnpj),'[^A-Z0-9]','','g')=$3
          AND d.status='active' AND d.scan_status='clean' AND d.byte_size<=$4 AND d.storage_driver=$5
          AND (d.department_code IS NULL OR d.department_code IN ('FISCAL','ALL'))
      ) recent WHERE position<=5 ORDER BY date DESC`,[tenant,id,company.cnpj,limit,this.storage.driver]);
    const labels:Record<string,string>={NFE:'NF-e',NFCE:'NFC-e',NFSE:'NFS-e'};
    const notes=(await Promise.all(rows.map(async row=>{
      const facts=await this.storage.get(row.path).then(bytes=>issuerFacts(bytes,company.cnpj)).catch(()=>undefined);
      return facts&&{facts,label:labels[row.type]+' '+(row.number??'sem número')+' de '+row.date.split('-').reverse().join('/')};
    }))).filter(note=>!!note);
    const {cnpj:_,editable,...registered}=company;
    return {company:registered,canEditCompany:editable,notes:notes.length,unread:rows.length-notes.length,found:gather(notes)};
  }
}
