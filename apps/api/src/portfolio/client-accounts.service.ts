import { requiredRow } from '../database/required-row.js';
import { ConflictException, Injectable } from '@nestjs/common';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

@Injectable()
export class ClientAccountsService {
  constructor(private readonly tenantDatabase: TenantDatabaseService) {}

  async list(limit = 50) {
    const result = await this.tenantDatabase.query(
      `SELECT id, legal_name AS "legalName", trade_name AS "tradeName",
              external_code AS "externalCode", status, created_at AS "createdAt"
         FROM crm.client_accounts
        ORDER BY legal_name
        LIMIT $1`,
      [Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 50]
    );
    return result.rows;
  }

  async remove(id:string){
    const tenant=this.tenantDatabase.currentTenantId();
    try{
      const result=await this.tenantDatabase.query("DELETE FROM crm.client_accounts WHERE tenant_id=$1 AND id=$2 AND status='inactive' RETURNING id",[tenant,id]);
      if(!result.rowCount)throw new ConflictException('Desative o cadastro antes de excluir.');
    }catch(error){
      if((error as {code?:string}).code==='23503')throw new ConflictException('Há vínculos com este cadastro. Mantenha-o inativo para preservar o histórico.');
      throw error;
    }
    await this.tenantDatabase.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,core.current_user_id(),'portfolio.client_account.deleted','client_account',$2,'{}')`,[tenant,id]);
    return {id};
  }

  async update(id: string, input: Record<string, unknown>) {
    if(input.legalName!==undefined&&(typeof input.legalName!=='string'||input.legalName.trim().length<2||input.legalName.trim().length>180))throw new ConflictException('Confira a razão social.');
    if (typeof input.status==='string' && !['active','inactive','onboarding','offboarding'].includes(input.status)) throw new ConflictException('Invalid client account status.');
    const result = await this.tenantDatabase.query(
      `UPDATE crm.client_accounts SET legal_name=COALESCE($3,legal_name), trade_name=CASE WHEN $4::boolean THEN $5 ELSE trade_name END, status=COALESCE($6,status), updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,legal_name AS "legalName",trade_name AS "tradeName",external_code AS "externalCode",status,updated_at AS "updatedAt"`,
      [this.tenantDatabase.currentTenantId(), id, typeof input.legalName==='string'?input.legalName.trim():null, input.tradeName!==undefined, typeof input.tradeName==='string'?input.tradeName.trim():null, typeof input.status==='string'?input.status:null]
    );
    if (!result.rowCount) throw new ConflictException('Client account not found.');
    await this.tenantDatabase.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),'portfolio.client_account.updated','client_account',$2,$3::jsonb)`,[this.tenantDatabase.currentTenantId(),id,JSON.stringify({fields:Object.keys(input)})]);
    return result.rows[0];
  }

  async create(input: { legalName: string; tradeName?: string; externalCode?: string }) {
    const tenantId=this.tenantDatabase.currentTenantId();
    const limits=await this.tenantDatabase.query<{max_client_accounts:number}>(`SELECT max_client_accounts FROM core.tenant_limits WHERE tenant_id=$1 FOR UPDATE`,[tenantId]);
    const current=await this.tenantDatabase.query<{total:number}>(`SELECT count(*)::int AS total FROM crm.client_accounts WHERE tenant_id=$1`,[tenantId]);
    if(limits.rows[0] && requiredRow(current).total>=requiredRow(limits).max_client_accounts) throw new ConflictException('O limite de contas de clientes deste parceiro foi atingido.');
    try {
      const result = await this.tenantDatabase.query(
        `INSERT INTO crm.client_accounts (tenant_id, legal_name, trade_name, external_code)
         VALUES ($1, $2, $3, $4)
         RETURNING id, legal_name AS "legalName", trade_name AS "tradeName",
                   external_code AS "externalCode", status, created_at AS "createdAt"`,
        [tenantId, input.legalName, input.tradeName ?? null, input.externalCode ?? null]
      );
      await this.tenantDatabase.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)`,[tenantId,'portfolio.client_account.created','client_account',requiredRow(result).id,JSON.stringify({legalName:input.legalName})]);
      return result.rows[0];
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('An account with this external code already exists in this tenant.');
      }
      throw error;
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}
