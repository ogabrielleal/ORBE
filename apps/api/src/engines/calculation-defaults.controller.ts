import { BadRequestException, Body, ConflictException, Controller, Get, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';

const field=z.string().trim().max(80).optional();
const id=z.string().uuid();
const schema=z.object({
  establishmentId:id,revision:z.number().int().nonnegative(),
  preferences:z.object({
    employerId:id.optional(),partnerId:id.optional(),proLaboreCents:z.string().regex(/^\d{1,14}$/).optional(),
    advancePercent:z.string().regex(/^(?:100(?:[,.]00?)?|\d{1,2}(?:[,.]\d{1,2})?)$/).optional(),payrollPack:field,fiscalPack:field,regimeCode:field,ruleCode:field,categoryCode:field,
    advanceAccount:field,debitAccount:field,creditAccount:field,terminationCode:field,
    taxCode:field,debitAccountCode:field,creditAccountCode:field,creditDebitAccountCode:field,creditCreditAccountCode:field,
    salaryExpenseAccount:field,employerChargeExpenseAccount:field,netPayableAccount:field,deductionsPayableAccount:field,employerChargesPayableAccount:field,
    electronicBookState:z.string().regex(/^[A-Z]{2}$/).optional(),electronicBookCode:field,
    issCity:z.string().regex(/^\d{7}$/).optional(),
    jurisdictionType:z.enum(['FEDERAL','STATE','MUNICIPAL']).optional(),jurisdictionCode:field
  }).strict()
}).strict();

@Controller('tenants/current/calculation-defaults')
@RequireFeatures('engine.rules','department.payroll')
@RequirePermissions('engine.rules.manage','payroll.engine.calculate')
export class CalculationDefaultsController {
  constructor(private readonly db:TenantDatabaseService){}
  @Get()
  async list(){
    const tenant=this.db.currentTenantId();
    const offices=await this.db.query(`SELECT e.id,e.legal_name AS name,e.cnpj,
        coalesce(d.preferences,'{}'::jsonb) AS preferences,coalesce(d.revision,0) AS revision
      FROM core.establishments e LEFT JOIN engine.calculation_defaults d ON d.tenant_id=e.tenant_id AND d.establishment_id=e.id
      WHERE e.tenant_id=$1 AND e.status='active' ORDER BY e.legal_name,e.id`,[tenant]);
    const employers=await this.db.query(`SELECT id,establishment_id AS "establishmentId",payroll_code AS code
      FROM payroll.employers WHERE tenant_id=$1 AND status='active' ORDER BY payroll_code`,[tenant]);
    const partners=await this.db.query(`SELECT id,employer_id AS "employerId",employee_code AS code
      FROM payroll.employees WHERE tenant_id=$1 AND status='active' AND category_code='PRO_LABORE' ORDER BY employee_code`,[tenant]);
    return {offices:offices.rows,employers:employers.rows,partners:partners.rows};
  }
  @Put()
  async save(@Body() data:unknown,@Req() request:AuthenticatedRequest){
    const parsed=schema.safeParse(data);
    if(!parsed.success) throw new BadRequestException('Verifique os códigos, valores e a empresa selecionada.');
    const {establishmentId,preferences:p,revision}=parsed.data;
    const tenant=this.db.currentTenantId(), actor=request.user!.id;
    if((p.proLaboreCents && !p.partnerId)||(p.partnerId && !p.employerId)) throw new BadRequestException('Vincule o sócio ao empregador antes de salvar o valor.');
    const valid=await this.db.query(`SELECT 1 FROM core.establishments e WHERE e.tenant_id=$1 AND e.id=$2 AND e.status='active'
      AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM payroll.employers m WHERE m.tenant_id=e.tenant_id AND m.establishment_id=e.id AND m.id=$3 AND m.status='active'))
      AND ($4::uuid IS NULL OR EXISTS(SELECT 1 FROM payroll.employees x WHERE x.tenant_id=e.tenant_id AND x.employer_id=$3 AND x.id=$4 AND x.category_code='PRO_LABORE' AND x.status='active'))`,
      [tenant,establishmentId,p.employerId??null,p.partnerId??null]);
    if(!valid.rowCount) throw new BadRequestException('Empresa, empregador ou sócio incompatível.');
    const args=[tenant,establishmentId,JSON.stringify(p),actor];
    const result=revision===0
      ? await this.db.query(`INSERT INTO engine.calculation_defaults(tenant_id,establishment_id,preferences,updated_by)
          VALUES($1,$2,$3::jsonb,$4) ON CONFLICT DO NOTHING RETURNING revision`,args)
      : await this.db.query(`UPDATE engine.calculation_defaults SET preferences=$3::jsonb,updated_by=$4,updated_at=now(),revision=revision+1
          WHERE tenant_id=$1 AND establishment_id=$2 AND revision=$5 RETURNING revision`,[...args,revision]);
    if(!result.rowCount)throw new ConflictException('Configuração alterada em outra sessão. Recarregue a tela.');
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,$2,'engine.defaults.saved','establishment',$3,$4::jsonb)`,[tenant,actor,establishmentId,JSON.stringify({revision:revision+1,fields:Object.keys(p)})]);
    return {revision:revision+1,preferences:p};
  }
}
