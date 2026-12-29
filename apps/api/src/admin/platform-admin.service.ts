import { AutomaticSandbox, AutomaticTrial } from '../saas/pix-automatic.js';
import { DraftError, listDrafts, saveDraft, type Section } from '../config/integration-settings.js';
import { ServiceUnavailableException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';

@Injectable()
export class PlatformAdminService {
  constructor(private readonly db: TenantDatabaseService) {}

  private async withAdmin<T>(userId: string, work: () => Promise<T>): Promise<T> {
    try {
      return await this.db.withUserContext(userId, async () => {
        const check = await this.db.query<{ allowed: boolean }>('SELECT core.is_platform_admin() AS allowed');
        if (!check.rows[0]?.allowed) throw new ForbiddenException('Acesso restrito à administração global da ORBE.');
        return work();
      });
    } catch (error) {
      if (isPgPermission(error)) throw new ForbiddenException('A operação não está autorizada para este perfil.');
      throw error;
    }
  }

  private readonly sandbox=new AutomaticSandbox();
  private readonly trials=new Map<string,AutomaticTrial>();

  async automaticTrial(userId:string,input:unknown){
    await this.withAdmin(userId,async()=>true);
    const {step,id}=(input??{}) as {step?:unknown;id?:unknown};
    const trial=this.trials.get(userId);
    if(step==='create'){
      if(trial&&Date.now()-trial.order.created_at.getTime()<60000)
        throw new BadRequestException('Aguarde um minuto antes de iniciar outro teste.');
      const next=new AutomaticTrial(this.sandbox);
      if(this.sandbox.receiver)this.trials.set(userId,next);
      return next.run(step);
    }
    if(!trial||trial.order.txid!==id)throw new BadRequestException('Teste não encontrado.');
    return trial.run(step);
  }

  settings(userId:string, change?:{section:string;body:unknown}) {
    return this.withAdmin(userId,async()=>{
      try {
        if(change) saveDraft(change.section as Section,change.body);
        return listDrafts();
      } catch(e) {
        if(e instanceof DraftError) throw new BadRequestException(e.message);
        throw new ServiceUnavailableException('Confira a chave de criptografia e o armazenamento da plataforma.');
      }
    });
  }

  listInquiries(userId:string){
    return this.withAdmin(userId,async()=> (await this.db.query(`SELECT id,office_name AS "officeName",email,
      company_count AS "companyCount",departments,created_at AS "createdAt",status
      FROM core.service_inquiries ORDER BY created_at DESC,id`)).rows);
  }

  updateInquiry(userId:string,id:string,body:unknown){
    if(!isUUID(id)||!body||typeof body!=='object'||!('status' in body)||typeof body.status!=='string'||!['new','contacted','closed'].includes(body.status))
      throw new BadRequestException('Pedido ou situação inválida.');
    return this.withAdmin(userId,async()=>{
      const result=await this.db.query(`UPDATE core.service_inquiries SET status=$2,updated_by=core.current_user_id(),updated_at=now()
        WHERE id=$1 RETURNING id,status`,[id,body.status]);
      if(!result.rowCount)throw new NotFoundException('Pedido indisponível.');
      return result.rows[0];
    });
  }

  listTenants(userId: string) {
    return this.withAdmin(userId, async () => (await this.db.query('SELECT * FROM core.admin_list_tenants()')).rows);
  }

  /** Row security limits the result to the administrator and to people of the offices they manage. */
  async listUsers(userId: string) {
    return this.withAdmin(userId, async () => (await this.db.query(
      `SELECT id,full_name AS "fullName",email FROM core.users WHERE status='active' ORDER BY full_name LIMIT 500`)).rows);
  }

  async createTenant(userId: string, input: Record<string, unknown>) {
    const slug = stringField(input.slug, 'slug', 3, 60).toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const legalName = stringField(input.legalName, 'legalName', 2, 180);
    const tradeName = optionalString(input.tradeName, 180);
    if(input.deploymentMode!==undefined && !['shared','dedicated'].includes(String(input.deploymentMode))) throw new BadRequestException('deploymentMode deve ser shared ou dedicated.');
    const mode = input.deploymentMode === 'dedicated' ? 'dedicated' : 'shared';
    const deploymentKey = mode === 'dedicated' ? stringField(input.deploymentKey, 'deploymentKey', 3, 100) : null;
    if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new BadRequestException('slug inválido. Use letras minúsculas, números e hífens internos.');
    const ownerUserId = typeof input.ownerUserId === 'string' && input.ownerUserId ? input.ownerUserId : null;
    if (ownerUserId && !UUID_PATTERN.test(ownerUserId)) throw new BadRequestException('ownerUserId deve ser um UUID válido.');
    if (!ownerUserId) throw new BadRequestException('Informe um usuário ORBE já autenticado para ser administrador inicial do parceiro.');
    const role = input.ownerRole === 'partner-operator' ? 'partner-operator' : 'partner-admin';
    let cnpj: string | null = null;
    if (input.cnpj) {
      if (typeof input.cnpj !== 'string' || !isValidCnpj(input.cnpj)) throw new BadRequestException('CNPJ inválido.');
      cnpj = normalizeCnpj(input.cnpj);
    }
    return this.withAdmin(userId, async () => {
      const result = await this.db.query<{ tenant_id: string }>(
        'SELECT core.admin_create_tenant($1,$2,$3,$4,$5,$6,$7,$8) AS tenant_id',
        [slug, legalName, tradeName, cnpj, mode, deploymentKey, ownerUserId, role]
      );
      return { id: requiredRow(result).tenant_id, slug, legalName, deploymentMode: mode };
    });
  }

  async updateTenantProfile(userId:string,tenantId:string,input:Record<string,unknown>) {
    const legalName=typeof input.legalName==='string'?input.legalName.trim():null;
    const tradeName=typeof input.tradeName==='string'?input.tradeName.trim():null;
    let cnpj:string|null=null;
    if(typeof input.cnpj==='string' && input.cnpj.trim()){if(!isValidCnpj(input.cnpj))throw new BadRequestException('CNPJ inválido.');cnpj=normalizeCnpj(input.cnpj);}
    return this.withAdmin(userId,async()=>{
      const r=await this.db.query<{updated:boolean}>('SELECT core.admin_update_tenant_profile($1,$2,$3,$4) AS updated',[tenantId,legalName,tradeName,cnpj]);
      if(!r.rows[0]?.updated)throw new NotFoundException('Escritório parceiro não encontrado.');
      return {id:tenantId,legalName,tradeName,cnpj};
    });
  }
  async setTenantLimits(userId:string,tenantId:string,input:Record<string,unknown>) {
    const limits=[Number(input.maxUsers),Number(input.maxClientAccounts),Number(input.maxEstablishments),Number(input.maxStorageBytes)];
    if(!limits.every(Number.isInteger)||limits.some(x=>x<=0)) throw new BadRequestException('Limites devem ser inteiros positivos.');
    return this.withAdmin(userId,async()=>{
      const r=await this.db.query('SELECT core.admin_set_tenant_limits($1,$2,$3,$4,$5) AS updated',[tenantId,...limits]);
      if(!r.rows[0]?.updated) throw new NotFoundException('Parceiro não encontrado.');
      return {tenantId,maxUsers:limits[0],maxClientAccounts:limits[1],maxEstablishments:limits[2],maxStorageBytes:limits[3]};
    });
  }
  async grantSupport(userId:string,input:Record<string,unknown>) {
    const tenantId=stringField(input.tenantId,'tenantId',36,36);
    const supportUserId=stringField(input.supportUserId,'supportUserId',36,36);
    if(!UUID_PATTERN.test(tenantId)||!UUID_PATTERN.test(supportUserId)) throw new BadRequestException('tenantId e supportUserId devem ser UUIDs válidos.');
    const reason=stringField(input.reason,'reason',8,1000);
    const expiresAt=stringField(input.expiresAt,'expiresAt',10,40);
    return this.withAdmin(userId,async()=>{
      const r=await this.db.query<{grant_id:string}>('SELECT core.admin_grant_support($1,$2,$3,$4::timestamptz) AS grant_id',[tenantId,supportUserId,reason,expiresAt]);
      return {grantId:requiredRow(r).grant_id,tenantId,supportUserId,expiresAt};
    });
  }
  async revokeSupport(userId:string,grantId:string) {
    return this.withAdmin(userId,async()=>{
      const r=await this.db.query<{revoked:boolean}>('SELECT core.admin_revoke_support($1) AS revoked',[grantId]);
      if(!r.rows[0]?.revoked)throw new NotFoundException('Concessão de suporte não encontrada ou já revogada.');
      return {grantId,revoked:true};
    });
  }

  async setTenantStatus(userId: string, tenantId: string, status: string) {
    if (!['active', 'suspended', 'closed'].includes(status)) throw new BadRequestException('Status inválido.');
    return this.withAdmin(userId, async () => {
      const result = await this.db.query<{ updated: boolean }>('SELECT core.admin_set_tenant_status($1,$2) AS updated', [tenantId, status]);
      if (!result.rows[0]?.updated) throw new NotFoundException('Escritório parceiro não encontrado.');
      return { id: tenantId, status };
    });
  }
}

function stringField(value: unknown, name: string, min: number, max: number): string {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw new BadRequestException(`${name} deve ter entre ${min} e ${max} caracteres.`);
  return value.trim();
}
function optionalString(value: unknown, max: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) throw new BadRequestException('Campo de texto inválido.');
  return value.trim();
}
function isPgPermission(error: unknown): boolean { return typeof error === 'object' && error !== null && 'code' in error && (error as {code:string}).code === '42501'; }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
