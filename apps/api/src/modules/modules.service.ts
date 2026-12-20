import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

@Injectable()
export class ModulesService {
  constructor(private readonly db: TenantDatabaseService) {}
  private tenantId(): string { return this.db.currentTenantId(); }
  private async assertModuleFeature(module: string): Promise<void> {
    const featureByModule: Record<string, string> = {
      crm: 'crm.access',
      contracts: 'contracts.core',
      onboarding: 'onboarding.core',
      portal: 'portal.access',
      documents: 'documents.storage',
      workflow: 'workflow.core'
    };
    const feature = featureByModule[module];
    if (!feature) throw new ForbiddenException('Este módulo não possui acesso pelo CRUD genérico. Utilize uma API especializada.');
    const result = await this.db.query<{ allowed: boolean }>(`SELECT saas.has_feature($1) AS allowed`, [feature]);
    if (result.rows[0]?.allowed !== true) throw new ForbiddenException('O plano atual não inclui este módulo.');
  }
  async list(_req: AuthenticatedRequest, module: string, resource: string, limit: number, _cursor?: string) {
    await this.assertModuleFeature(module);
    const tenantId=this.tenantId(); const safeLimit=Math.max(1,Math.min(Number.isFinite(limit)?limit:50,100));
    const result=await this.db.query(`SELECT id,module_slug,resource_key,payload,created_at,updated_at FROM core.module_records WHERE tenant_id=$1 AND module_slug=$2 AND resource_key=$3 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT $4`,[tenantId,module,resource,safeLimit]);
    return {items:result.rows,nextCursor:null};
  }
  async get(_req:AuthenticatedRequest,module:string,resource:string,id:string){
    await this.assertModuleFeature(module);
    const result=await this.db.query(`SELECT id,module_slug,resource_key,payload,created_at,updated_at FROM core.module_records WHERE tenant_id=$1 AND module_slug=$2 AND resource_key=$3 AND id=$4 AND deleted_at IS NULL`,[this.tenantId(),module,resource,id]);
    if(!result.rowCount) throw new NotFoundException('Registro não encontrado.'); return result.rows[0];
  }
  async create(req:AuthenticatedRequest,module:string,resource:string,body:Record<string,unknown>){
    await this.assertModuleFeature(module);
    this.validatePayload(body); const result=await this.db.query(`INSERT INTO core.module_records(tenant_id,module_slug,resource_key,payload,created_by) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id,module_slug,resource_key,payload,created_at,updated_at`,[this.tenantId(),module,resource,JSON.stringify(body),req.user?.id??null]); return result.rows[0];
  }
  async update(_req:AuthenticatedRequest,module:string,resource:string,id:string,body:Record<string,unknown>){
    await this.assertModuleFeature(module);
    this.validatePayload(body); const result=await this.db.query(`UPDATE core.module_records SET payload=payload || $5::jsonb,updated_at=now() WHERE tenant_id=$1 AND module_slug=$2 AND resource_key=$3 AND id=$4 AND deleted_at IS NULL RETURNING id,module_slug,resource_key,payload,created_at,updated_at`,[this.tenantId(),module,resource,id,JSON.stringify(body)]);
    if(!result.rowCount) throw new NotFoundException('Registro não encontrado.'); return result.rows[0];
  }
  async remove(_req:AuthenticatedRequest,module:string,resource:string,id:string){
    await this.assertModuleFeature(module);
    const result=await this.db.query(`UPDATE core.module_records SET deleted_at=now(),updated_at=now() WHERE tenant_id=$1 AND module_slug=$2 AND resource_key=$3 AND id=$4 AND deleted_at IS NULL RETURNING id`,[this.tenantId(),module,resource,id]);
    if(!result.rowCount) throw new NotFoundException('Registro não encontrado.'); return {deleted:true,id};
  }
  private validatePayload(body:Record<string,unknown>){
    if(!body||typeof body!=='object'||Array.isArray(body)) throw new BadRequestException('Payload deve ser um objeto.');
    if(JSON.stringify(body).length>100_000) throw new BadRequestException('Payload excede 100 KB.');
  }
}
