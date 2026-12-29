import { isUniqueViolation } from './database-errors.js';
import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { cityState } from '../common/municipality.js';

@Injectable()
export class EstablishmentsService {
  constructor(private readonly tenantDatabase: TenantDatabaseService) {}

  async list() {
    const result = await this.tenantDatabase.query(
      `SELECT id, client_account_id AS "clientAccountId", cnpj,
              legal_name AS "legalName", trade_name AS "tradeName",
              tax_regime_code AS "taxRegimeCode", state, municipality_code AS "municipalityCode",
              state_registration AS "stateRegistration", municipal_registration AS "municipalRegistration", status
         FROM core.establishments
        ORDER BY legal_name`
    );
    return result.rows;
  }

  async remove(id:string){
    const tenant=this.tenantDatabase.currentTenantId();
    try{
      const result=await this.tenantDatabase.query("DELETE FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='inactive' RETURNING id",[tenant,id]);
      if(!result.rowCount)throw new ConflictException('Desative o cadastro antes de excluir.');
    }catch(error){
      if((error as {code?:string}).code==='23503')throw new ConflictException('Há vínculos com este cadastro. Mantenha-o inativo para preservar o histórico.');
      throw error;
    }
    await this.tenantDatabase.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,core.current_user_id(),'portfolio.establishment.deleted','establishment',$2,'{}')`,[tenant,id]);
    return {id};
  }

  // The city defines the state, so both cannot disagree.
  private location(input:Record<string,unknown>){
    const code=input.municipalityCode;
    if(code===undefined)return null;
    const state=typeof code==='string'?cityState(code):undefined;
    if(!state)throw new BadRequestException('Escolha o município na lista.');
    if(typeof input.state==='string'&&input.state&&input.state.toUpperCase()!==state)throw new BadRequestException('O município não pertence à UF informada.');
    return {code:code as string,state};
  }

  async update(id:string,input:Record<string,unknown>) {
    const place=this.location(input);
    for(const key of ['stateRegistration','municipalRegistration'])
      if(input[key]!==undefined&&(typeof input[key]!=='string'||(input[key] as string).trim().length>20))throw new BadRequestException('Confira a inscrição informada.');
    const registration=(key:string)=>typeof input[key]==='string'?(input[key] as string).trim():null;
    if(input.legalName!==undefined&&(typeof input.legalName!=='string'||input.legalName.trim().length<2||input.legalName.trim().length>180))throw new ConflictException('Confira a razão social.');
    if (typeof input.status==='string' && !['active','inactive','onboarding','offboarding'].includes(input.status)) throw new BadRequestException('Invalid establishment status.');
    let cnpj: string|null=null;
    if (typeof input.cnpj==='string') { if(!isValidCnpj(input.cnpj)) throw new BadRequestException('The CNPJ check digits are invalid.'); cnpj=normalizeCnpj(input.cnpj); }
    const result=await this.tenantDatabase.query(
      `UPDATE core.establishments SET cnpj=COALESCE($3,cnpj),legal_name=COALESCE($4,legal_name),trade_name=CASE WHEN $5::boolean THEN $6 ELSE trade_name END,tax_regime_code=COALESCE($7,tax_regime_code),state=COALESCE($8,state),status=COALESCE($9,status),municipality_code=CASE WHEN $10::text IS NOT NULL THEN $10::text WHEN $8::text<>state THEN NULL ELSE municipality_code END,state_registration=COALESCE($11,state_registration),municipal_registration=COALESCE($12,municipal_registration),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,client_account_id AS "clientAccountId",cnpj,legal_name AS "legalName",trade_name AS "tradeName",tax_regime_code AS "taxRegimeCode",state,municipality_code AS "municipalityCode",state_registration AS "stateRegistration",municipal_registration AS "municipalRegistration",status`,
      [this.tenantDatabase.currentTenantId(),id,cnpj,typeof input.legalName==='string'?input.legalName.trim():null,input.tradeName!==undefined,typeof input.tradeName==='string'?input.tradeName.trim():null,typeof input.taxRegimeCode==='string'?input.taxRegimeCode:null,place?.state??(typeof input.state==='string'?input.state.toUpperCase():null),typeof input.status==='string'?input.status:null,
        place?.code??null,registration('stateRegistration'),registration('municipalRegistration')]
    );
    if(!result.rowCount) throw new BadRequestException('Establishment not found.');
    await this.tenantDatabase.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),'portfolio.establishment.updated','establishment',$2,$3::jsonb)`,[this.tenantDatabase.currentTenantId(),id,JSON.stringify({fields:Object.keys(input)})]);
    return result.rows[0];
  }

  async create(input: {
    clientAccountId: string;
    cnpj: string;
    legalName: string;
    tradeName?: string;
    taxRegimeCode?: string;
    state?: string;
    municipalityCode?: string;
    stateRegistration?: string;
    municipalRegistration?: string;
    cnaes?: string[];
  }) {
    const place=this.location(input as Record<string,unknown>);
    if (!isValidCnpj(input.cnpj)) {
      throw new BadRequestException('The CNPJ check digits are invalid.');
    }

    const tenantId=this.tenantDatabase.currentTenantId();
    const limits=await this.tenantDatabase.query<{max_establishments:number}>(`SELECT max_establishments FROM core.tenant_limits WHERE tenant_id=$1 FOR UPDATE`,[tenantId]);
    const current=await this.tenantDatabase.query<{total:number}>(`SELECT count(*)::int AS total FROM core.establishments WHERE tenant_id=$1`,[tenantId]);
    if(limits.rows[0] && requiredRow(current).total>=requiredRow(limits).max_establishments) throw new ConflictException('O limite de estabelecimentos deste parceiro foi atingido.');
    try {
      const result = await this.tenantDatabase.query(
        `INSERT INTO core.establishments
           (tenant_id, client_account_id, cnpj, legal_name, trade_name, tax_regime_code, state,
            municipality_code, state_registration, municipal_registration)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, client_account_id AS "clientAccountId", cnpj,
                   legal_name AS "legalName", trade_name AS "tradeName",
                   tax_regime_code AS "taxRegimeCode", state, municipality_code AS "municipalityCode",
              state_registration AS "stateRegistration", municipal_registration AS "municipalRegistration", status`,
        [
          tenantId,
          input.clientAccountId,
          normalizeCnpj(input.cnpj),
          input.legalName,
          input.tradeName ?? null,
          input.taxRegimeCode ?? null,
          place?.state ?? input.state?.toUpperCase() ?? null,
          place?.code ?? null,
          input.stateRegistration?.trim() || null,
          input.municipalRegistration?.trim() || null
        ]
      );
      if(input.cnaes?.length)await this.tenantDatabase.query(`INSERT INTO core.tax_profiles(tenant_id,establishment_id,tax_regime_code,cnaes)
        VALUES($1,$2,$3,$4::jsonb)`,[tenantId,requiredRow(result).id,input.taxRegimeCode??null,JSON.stringify([...new Set(input.cnaes)])]);
      await this.tenantDatabase.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),'portfolio.establishment.created','establishment',$2,$3::jsonb)`,[tenantId,requiredRow(result).id,JSON.stringify({cnpj:input.cnpj})]);
      return result.rows[0];
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This CNPJ is already registered in the active tenant.');
      }
      if (isForeignKeyViolation(error)) {
        throw new BadRequestException('The client account does not belong to the active tenant.');
      }
      throw error;
    }
  }
}

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23503';
}
