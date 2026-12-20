import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';
@Injectable()
export class PortfolioAdminService {
  constructor(private readonly db:TenantDatabaseService){}
  private t(){return this.db.currentTenantId();}
  private async audit(action:string,entityType:string,entityId:string,details:Record<string,unknown>={}){await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)`,[this.t(),action,entityType,entityId,JSON.stringify(details)]);}
  async updateAccount(id:string,b:Record<string,unknown>){
    const legal=typeof b.legalName==='string'?b.legalName.trim():null;
    const trade=typeof b.tradeName==='string'?b.tradeName.trim():null;
    const status=typeof b.status==='string'?b.status:null;
    if(status && !['active','inactive','onboarding','offboarding'].includes(status)) throw new BadRequestException('Status inválido.');
    if(!legal && trade===null && !status) throw new BadRequestException('Nenhuma alteração informada.');
    const r=await this.db.query(`UPDATE crm.client_accounts SET legal_name=COALESCE($3,legal_name),trade_name=CASE WHEN $4::boolean THEN $5 ELSE trade_name END,status=COALESCE($6,status),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,legal_name AS "legalName",trade_name AS "tradeName",external_code AS "externalCode",status,updated_at AS "updatedAt"`,[this.t(),id,legal,trade!==null,trade,status]);
    if(!r.rowCount)throw new NotFoundException('Conta não encontrada.');return r.rows[0];
  }
  async updateEstablishment(id:string,b:Record<string,unknown>){
    let cnpj: string|undefined;
    if(typeof b.cnpj==='string'){if(!isValidCnpj(b.cnpj))throw new BadRequestException('CNPJ inválido.');cnpj=normalizeCnpj(b.cnpj);}
    const status=typeof b.status==='string'?b.status:undefined;
    if(status && !['active','inactive','onboarding','offboarding'].includes(status))throw new BadRequestException('Status inválido.');
    const r=await this.db.query(`UPDATE core.establishments SET cnpj=COALESCE($3,cnpj),legal_name=COALESCE($4,legal_name),trade_name=CASE WHEN $5::boolean THEN $6 ELSE trade_name END,tax_regime_code=COALESCE($7,tax_regime_code),state=COALESCE($8,state),status=COALESCE($9,status),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,client_account_id AS "clientAccountId",cnpj,legal_name AS "legalName",trade_name AS "tradeName",tax_regime_code AS "taxRegimeCode",state,status,updated_at AS "updatedAt"`,[this.t(),id,cnpj,typeof b.legalName==='string'?b.legalName.trim():null,b.tradeName!==undefined,typeof b.tradeName==='string'?b.tradeName.trim():null,typeof b.taxRegimeCode==='string'?b.taxRegimeCode:null,typeof b.state==='string'?b.state.toUpperCase():null,status]);
    if(!r.rowCount)throw new NotFoundException('Estabelecimento não encontrado.');return r.rows[0];
  }
  async getTaxProfile(id:string){const r=await this.db.query(`SELECT * FROM core.tax_profiles WHERE tenant_id=$1 AND establishment_id=$2 ORDER BY effective_from DESC`,[this.t(),id]);return r.rows;}
  async getAccountingProfile(id:string){const r=await this.db.query(`SELECT * FROM core.accounting_profiles WHERE tenant_id=$1 AND establishment_id=$2`,[this.t(),id]);return r.rows[0]??null;}
  async getPayrollProfile(id:string){const r=await this.db.query(`SELECT * FROM core.payroll_profiles WHERE tenant_id=$1 AND establishment_id=$2`,[this.t(),id]);return r.rows[0]??null;}
  async saveTaxProfile(establishmentId:string,b:Record<string,unknown>){
    const r=await this.db.query(`INSERT INTO core.tax_profiles(tenant_id,establishment_id,tax_regime_code,cnaes,state_registrations,municipal_registrations,effective_from,effective_to) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8) ON CONFLICT(tenant_id,establishment_id,effective_from) DO UPDATE SET tax_regime_code=EXCLUDED.tax_regime_code,cnaes=EXCLUDED.cnaes,state_registrations=EXCLUDED.state_registrations,municipal_registrations=EXCLUDED.municipal_registrations,effective_to=EXCLUDED.effective_to RETURNING *`,[this.t(),establishmentId,b.taxRegimeCode??null,JSON.stringify(b.cnaes??[]),JSON.stringify(b.stateRegistrations??[]),JSON.stringify(b.municipalRegistrations??[]),b.effectiveFrom??new Date().toISOString().slice(0,10),b.effectiveTo??null]);return r.rows[0];
  }
  async saveAccountingProfile(establishmentId:string,b:Record<string,unknown>){const r=await this.db.query(`INSERT INTO core.accounting_profiles(tenant_id,establishment_id,chart_code,cost_center_config,opening_balance_status,settings) VALUES($1,$2,$3,$4::jsonb,$5,$6::jsonb) ON CONFLICT(tenant_id,establishment_id) DO UPDATE SET chart_code=EXCLUDED.chart_code,cost_center_config=EXCLUDED.cost_center_config,opening_balance_status=EXCLUDED.opening_balance_status,settings=EXCLUDED.settings RETURNING *`,[this.t(),establishmentId,b.chartCode??null,JSON.stringify(b.costCenterConfig??{}),b.openingBalanceStatus??'pending',JSON.stringify(b.settings??{})]);await this.audit('portfolio.accounting_profile.updated','accounting_profile',establishmentId,{chartCode:b.chartCode});return r.rows[0];}
  async savePayrollProfile(establishmentId:string,b:Record<string,unknown>){const r=await this.db.query(`INSERT INTO core.payroll_profiles(tenant_id,establishment_id,payroll_system,employee_count,union_config,payroll_calendar,settings) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb) ON CONFLICT(tenant_id,establishment_id) DO UPDATE SET payroll_system=EXCLUDED.payroll_system,employee_count=EXCLUDED.employee_count,union_config=EXCLUDED.union_config,payroll_calendar=EXCLUDED.payroll_calendar,settings=EXCLUDED.settings RETURNING *`,[this.t(),establishmentId,b.payrollSystem??null,b.employeeCount??0,JSON.stringify(b.unionConfig??[]),JSON.stringify(b.payrollCalendar??{}),JSON.stringify(b.settings??{})]);await this.audit('portfolio.payroll_profile.updated','payroll_profile',establishmentId,{employeeCount:b.employeeCount});return r.rows[0];}
}
