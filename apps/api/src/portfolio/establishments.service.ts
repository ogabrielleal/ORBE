import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

@Injectable()
export class EstablishmentsService {
  constructor(private readonly tenantDatabase: TenantDatabaseService) {}

  async list() {
    const result = await this.tenantDatabase.query(
      `SELECT id, client_account_id AS "clientAccountId", cnpj,
              legal_name AS "legalName", trade_name AS "tradeName",
              tax_regime_code AS "taxRegimeCode", state, status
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

  async update(id:string,input:Record<string,unknown>) {
    if(input.legalName!==undefined&&(typeof input.legalName!=='string'||input.legalName.trim().length<2||input.legalName.trim().length>180))throw new ConflictException('Confira a razão social.');
    if (typeof input.status==='string' && !['active','inactive','onboarding','offboarding'].includes(input.status)) throw new BadRequestException('Invalid establishment status.');
    let cnpj: string|null=null;
    if (typeof input.cnpj==='string') { if(!isValidCnpj(input.cnpj)) throw new BadRequestException('The CNPJ check digits are invalid.'); cnpj=normalizeCnpj(input.cnpj); }
    const result=await this.tenantDatabase.query(
      `UPDATE core.establishments SET cnpj=COALESCE($3,cnpj),legal_name=COALESCE($4,legal_name),trade_name=CASE WHEN $5::boolean THEN $6 ELSE trade_name END,tax_regime_code=COALESCE($7,tax_regime_code),state=COALESCE($8,state),status=COALESCE($9,status),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,client_account_id AS "clientAccountId",cnpj,legal_name AS "legalName",trade_name AS "tradeName",tax_regime_code AS "taxRegimeCode",state,status`,
      [this.tenantDatabase.currentTenantId(),id,cnpj,typeof input.legalName==='string'?input.legalName.trim():null,input.tradeName!==undefined,typeof input.tradeName==='string'?input.tradeName.trim():null,typeof input.taxRegimeCode==='string'?input.taxRegimeCode:null,typeof input.state==='string'?input.state.toUpperCase():null,typeof input.status==='string'?input.status:null]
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
  }) {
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
           (tenant_id, client_account_id, cnpj, legal_name, trade_name, tax_regime_code, state)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, client_account_id AS "clientAccountId", cnpj,
                   legal_name AS "legalName", trade_name AS "tradeName",
                   tax_regime_code AS "taxRegimeCode", state, status`,
        [
          tenantId,
          input.clientAccountId,
          normalizeCnpj(input.cnpj),
          input.legalName,
          input.tradeName ?? null,
          input.taxRegimeCode ?? null,
          input.state?.toUpperCase() ?? null
        ]
      );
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

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23503';
}
