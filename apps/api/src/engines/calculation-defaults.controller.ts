import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpException, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';

const field=z.string().trim().max(80).optional();
const id=z.string().uuid();
const payroll=z.object({
  employerId:id.optional(),partnerId:id.optional(),proLaboreCents:z.string().regex(/^\d{1,14}$/).optional(),
  advancePercent:z.string().regex(/^(?:100(?:[,.]00?)?|\d{1,2}(?:[,.]\d{1,2})?)$/).optional(),payrollPack:field,categoryCode:field,terminationCode:field
});
const credit=z.string().regex(/^\d{1,14}$/).optional();
const openingCredits=['ICMS','IPI','PIS','COFINS','IBS','CBS'].map(code=>'openingCredit'+code+'Cents');
const fiscal=z.object({
  // Credit that the company already had when it started here. See fiscal/tax-balance.ts.
  openingCreditMonth:z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).optional(),openingCreditICMSCents:credit,openingCreditIPICents:credit,
  openingCreditPISCents:credit,openingCreditCOFINSCents:credit,openingCreditIBSCents:credit,openingCreditCBSCents:credit,
  fiscalPack:field,regimeCode:field,ruleCode:field,taxCode:field,electronicBookCode:field,
  electronicBookState:z.string().regex(/^[A-Z]{2}$/).optional(),issCity:z.string().regex(/^\d{7}$/).optional(),
  jurisdictionType:z.enum(['FEDERAL','STATE','MUNICIPAL']).optional(),jurisdictionCode:field
});
const accounting=z.object({
  advanceAccount:field,debitAccount:field,creditAccount:field,debitAccountCode:field,creditAccountCode:field,
  creditDebitAccountCode:field,creditCreditAccountCode:field,salaryExpenseAccount:field,employerChargeExpenseAccount:field,
  netPayableAccount:field,deductionsPayableAccount:field,employerChargesPayableAccount:field
});
const schema=z.object({
  establishmentId:id,revision:z.number().int().nonnegative(),
  preferences:z.object({...payroll.shape,...fiscal.shape,...accounting.shape}).strict()
}).strict();
const batchSchema=z.object({modelId:id,items:z.array(schema).min(1).max(200)}).strict();
type Item=z.infer<typeof schema>;

type Department='payroll'|'fiscal'|'accounting';
type Preferences=Record<string,string>;
const names:Department[]=['payroll','fiscal','accounting'];
const fields:Record<Department,string[]>={payroll:Object.keys(payroll.shape),fiscal:Object.keys(fiscal.shape),accounting:Object.keys(accounting.shape)};
const visible=(saved:Preferences,allowed:Department[]):Preferences=>
  Object.fromEntries(Object.entries(saved).filter(([key])=>allowed.some(d=>fields[d].includes(key))));

// The route asks for rule access. Each department then needs a role that manages rules and calculates in that same
// department (or in all of them), so a fiscal coordinator can edit the fiscal fields and never receives payroll values.
@Controller('tenants/current/calculation-defaults')
@RequireFeatures('engine.rules')
@RequirePermissions('engine.rules.read')
export class CalculationDefaultsController {
  constructor(private readonly db:TenantDatabaseService){}
  private async departments():Promise<Department[]>{
    const grant=(code:string)=>`EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.role_permissions rp ON rp.role_id=mr.role_id
      JOIN core.permissions p ON p.id=rp.permission_id WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id()
        AND p.code=${code} AND mr.department_code IN ('ALL','ADMIN',upper(d.name)))`;
    const {rows}=await this.db.query<{name:Department}>(`SELECT d.name FROM unnest($2::text[]) AS d(name)
      WHERE saas.has_feature('department.'||d.name) AND ${grant(`'engine.rules.manage'`)} AND ${grant(`d.name||'.engine.calculate'`)}`,
      [this.db.currentTenantId(),names]);
    if(!rows.length)throw new ForbiddenException('O perfil não permite alterar as configurações de cálculo.');
    return names.filter(name=>rows.some(row=>row.name===name));
  }
  @Get()
  async list(){
    const tenant=this.db.currentTenantId(),allowed=await this.departments();
    const offices=await this.db.query<{id:string;name:string;cnpj:string;preferences:Preferences;revision:number;regime:string|null;state:string|null;city:string|null}>(`SELECT e.id,e.legal_name AS name,e.cnpj,e.tax_regime_code AS regime,
        e.state,e.municipality_code AS city,
        coalesce(d.preferences,'{}'::jsonb) AS preferences,coalesce(d.revision,0) AS revision
      FROM core.establishments e LEFT JOIN engine.calculation_defaults d ON d.tenant_id=e.tenant_id AND d.establishment_id=e.id
      WHERE e.tenant_id=$1 AND e.status='active' ORDER BY e.legal_name,e.id`,[tenant]);
    const shown=offices.rows.map(({state,city,...office})=>({...office,...(allowed.includes('fiscal')?{state,city}:{}),preferences:visible(office.preferences,allowed)}));
    if(!allowed.includes('payroll'))return {departments:allowed,offices:shown,employers:[],partners:[]};
    const employers=await this.db.query(`SELECT id,establishment_id AS "establishmentId",payroll_code AS code
      FROM payroll.employers WHERE tenant_id=$1 AND status='active' ORDER BY payroll_code`,[tenant]);
    const partners=await this.db.query(`SELECT id,employer_id AS "employerId",employee_code AS code
      FROM payroll.employees WHERE tenant_id=$1 AND status='active' AND category_code='PRO_LABORE' ORDER BY employee_code`,[tenant]);
    return {departments:allowed,offices:shown,employers:employers.rows,partners:partners.rows};
  }
  // Everything the form can offer as a list. Only active rule versions and active accounts are included.
  @Get('options')
  async options(){
    const tenant=this.db.currentTenantId(),allowed=await this.departments();
    const packs=await this.db.query(`SELECT p.code,p.name,lower(p.department_code) AS department,p.regime_code AS regime,
        p.jurisdiction_type AS "jurisdictionType",p.jurisdiction_code AS "jurisdictionCode",
        to_char(v.valid_to,'YYYY-MM-DD') AS "validTo",
        coalesce(jsonb_agg(DISTINCT jsonb_build_object('code',r->>'code','tax',r->>'taxCode')) FILTER (WHERE r->>'code' IS NOT NULL),'[]') AS rules,
        coalesce(jsonb_agg(DISTINCT t->>'code') FILTER (WHERE t->>'code' IS NOT NULL),'[]') AS terminations
      FROM engine.rule_packs p JOIN engine.rule_versions v ON v.tenant_id=p.tenant_id AND v.rule_pack_id=p.id AND v.status='active'
      LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v.rules_json->'rules')='array' THEN v.rules_json->'rules' ELSE '[]' END) r ON true
      LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(v.rules_json#>'{events,terminationProfiles}')='array'
        THEN v.rules_json#>'{events,terminationProfiles}' ELSE '[]' END) t ON true
      WHERE p.tenant_id=$1 AND lower(p.department_code)=ANY($2) AND p.department_code IN ('FISCAL','PAYROLL')
      GROUP BY p.id,p.code,p.name,p.department_code,p.regime_code,p.jurisdiction_type,p.jurisdiction_code,v.valid_to ORDER BY p.name,p.code`,[tenant,allowed]);
    const accounts=allowed.includes('accounting')?(await this.db.query(`SELECT account_code AS code,account_name AS name,account_type AS type
      FROM accounting.chart_of_accounts WHERE tenant_id=$1 AND active ORDER BY account_code`,[tenant])).rows:[];
    const obligations=allowed.includes('fiscal')?(await this.db.query<{code:string}>(`SELECT DISTINCT obligation_code AS code
      FROM tax.obligations WHERE tenant_id=$1 AND jurisdiction_type='STATE' ORDER BY 1`,[tenant])).rows.map(r=>r.code):[];
    const categories=allowed.includes('payroll')?(await this.db.query<{code:string}>(`SELECT DISTINCT category_code AS code
      FROM payroll.employees WHERE tenant_id=$1 AND status='active' AND category_code IS NOT NULL ORDER BY 1`,[tenant])).rows.map(r=>r.code):[];
    return {departments:allowed,packs:packs.rows,accounts,obligations,categories};
  }
  @Put()
  async save(@Body() data:unknown,@Req() request:AuthenticatedRequest){
    const parsed=schema.safeParse(data);
    if(!parsed.success) throw new BadRequestException('Verifique os códigos, valores e a empresa selecionada.');
    return this.write(parsed.data,await this.departments(),request.user!.id,await this.active());
  }
  // Copies the defaults of one company to others of the same regime. The person confirmed the exact values on the screen.
  // Everything runs in the transaction of the request: one refused company undoes the whole batch.
  @Put('batch')
  async saveBatch(@Body() data:unknown,@Req() request:AuthenticatedRequest){
    const parsed=batchSchema.safeParse(data);
    if(!parsed.success)throw new BadRequestException('Verifique as empresas e os valores. São aceitas até 200 empresas por vez.');
    const {modelId}=parsed.data,items=[...parsed.data.items].sort((a,b)=>a.establishmentId<b.establishmentId?-1:1);
    const ids=items.map(item=>item.establishmentId);
    if(new Set([modelId,...ids]).size!==ids.length+1)throw new BadRequestException('Cada empresa deve aparecer uma vez, sem incluir a empresa modelo.');
    const allowed=await this.departments();
    const {rows}=await this.db.query<{id:string;name:string;regime:string|null}>(`SELECT id,legal_name AS name,tax_regime_code AS regime
      FROM core.establishments WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND status='active'`,[this.db.currentTenantId(),[modelId,...ids]]);
    if(rows.length!==ids.length+1)throw new BadRequestException('Uma das empresas não está mais ativa. Recarregue a tela.');
    const regime=rows.find(row=>row.id===modelId)!.regime;
    if(!regime||rows.some(row=>row.regime!==regime))throw new BadRequestException('O modelo só pode ser aplicado a empresas do mesmo regime tributário.');
    const saved=[],lists=await this.active();
    for(const item of items){
      try{saved.push({id:item.establishmentId,...await this.write(item,allowed,request.user!.id,lists,{id:modelId,regime})});}
      catch(error){
        if(!(error instanceof HttpException))throw error;
        throw new HttpException(rows.find(row=>row.id===item.establishmentId)!.name+': '+error.message,error.getStatus());
      }
    }
    return saved;
  }
  private async active(){
    const tenant=this.db.currentTenantId();
    const packs=await this.db.query<{code:string;department:string;regime:string|null;rules:string[]}>(`SELECT p.code,lower(p.department_code) AS department,p.regime_code AS regime,
        coalesce(jsonb_path_query_array(v.rules_json,'$.rules[*].code'),'[]') AS rules
      FROM engine.rule_packs p JOIN engine.rule_versions v ON v.tenant_id=p.tenant_id AND v.rule_pack_id=p.id AND v.status='active' WHERE p.tenant_id=$1`,[tenant]);
    const accounts=await this.db.query<{code:string}>('SELECT account_code AS code FROM accounting.chart_of_accounts WHERE tenant_id=$1 AND active',[tenant]);
    return {packs:packs.rows,accounts:new Set(accounts.rows.map(a=>a.code))};
  }
  // Same checks as the screen, for the values being changed. Before the first pack or account exists, any code is accepted.
  private check(p:Preferences,stored:Preferences,{packs,accounts}:Awaited<ReturnType<CalculationDefaultsController['active']>>,regime?:string){
    const changed=(key:string)=>!!p[key]&&p[key]!==stored[key];
    for(const [key,department] of [['fiscalPack','fiscal'],['payrollPack','payroll']] as const){
      const list=packs.filter(pack=>pack.department===department),pack=list.find(item=>item.code===p[key]);
      if(changed(key)&&list.length&&!pack)throw new BadRequestException('O pacote '+p[key]+' não tem versão ativa.');
      if(key==='fiscalPack'&&pack){
        if(changed(key)&&regime&&pack.regime&&pack.regime!==regime)throw new BadRequestException('O pacote '+p[key]+' é de outro regime tributário.');
        if(changed('ruleCode')&&!pack.rules.includes(p.ruleCode!))throw new BadRequestException('A regra '+p.ruleCode+' não existe na versão ativa do pacote '+p[key]+'.');
      }
    }
    const gone=accounts.size?fields.accounting.filter(key=>changed(key)&&!accounts.has(p[key]!)).map(key=>p[key]):[];
    if(gone.length)throw new BadRequestException('Contas fora do plano ativo: '+[...new Set(gone)].join(', ')+'.');
  }
  private async write({establishmentId,revision,preferences}:Item,allowed:Department[],actor:string,lists:Awaited<ReturnType<CalculationDefaultsController['active']>>,model?:{id:string;regime:string}){
    const sent=preferences as Preferences,tenant=this.db.currentTenantId();
    const current=await this.db.query<{preferences:Preferences;revision:number}>(`SELECT preferences,revision FROM engine.calculation_defaults
      WHERE tenant_id=$1 AND establishment_id=$2 FOR UPDATE`,[tenant,establishmentId]);
    const stored=current.rows[0]?.preferences??{};
    if((current.rows[0]?.revision??0)!==revision)throw new ConflictException('Configuração alterada em outra sessão. Recarregue a tela.');
    // Values of other departments are kept as they are and cannot be changed from here.
    const p:Preferences={...stored};
    for(const name of names)for(const key of fields[name]){
      if(allowed.includes(name)){
        if(sent[key]===undefined)delete p[key];else p[key]=sent[key];
      }else if(sent[key]!==undefined&&sent[key]!==stored[key])throw new ForbiddenException('O perfil não permite alterar os campos deste departamento.');
    }
    this.check(p,stored,lists,model?.regime);
    if(!p.openingCreditMonth&&openingCredits.some(key=>p[key]))throw new BadRequestException('Informe o mês em que o saldo credor inicial começa a valer.');
    if(model&&['openingCreditMonth',...openingCredits].some(key=>p[key]!==stored[key]))throw new BadRequestException('O saldo credor inicial é de cada empresa e não pode vir do modelo.');
    const staff=allowed.includes('payroll');
    if(staff&&((p.proLaboreCents && !p.partnerId)||(p.partnerId && !p.employerId))) throw new BadRequestException('Vincule o sócio ao empregador antes de salvar o valor.');
    const valid=await this.db.query(`SELECT 1 FROM core.establishments e WHERE e.tenant_id=$1 AND e.id=$2 AND e.status='active'
      AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM payroll.employers m WHERE m.tenant_id=e.tenant_id AND m.establishment_id=e.id AND m.id=$3 AND m.status='active'))
      AND ($4::uuid IS NULL OR EXISTS(SELECT 1 FROM payroll.employees x WHERE x.tenant_id=e.tenant_id AND x.employer_id=$3 AND x.id=$4 AND x.category_code='PRO_LABORE' AND x.status='active'))`,
      [tenant,establishmentId,staff?p.employerId??null:null,staff?p.partnerId??null:null]);
    if(!valid.rowCount) throw new BadRequestException('Empresa, empregador ou sócio incompatível.');
    const args=[tenant,establishmentId,JSON.stringify(p),actor];
    const result=revision===0
      ? await this.db.query(`INSERT INTO engine.calculation_defaults(tenant_id,establishment_id,preferences,updated_by)
          VALUES($1,$2,$3::jsonb,$4) ON CONFLICT DO NOTHING RETURNING revision`,args)
      : await this.db.query(`UPDATE engine.calculation_defaults SET preferences=$3::jsonb,updated_by=$4,updated_at=now(),revision=revision+1
          WHERE tenant_id=$1 AND establishment_id=$2 AND revision=$5 RETURNING revision`,[...args,revision]);
    if(!result.rowCount)throw new ConflictException('Configuração alterada em outra sessão. Recarregue a tela.');
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,$2,'engine.defaults.saved','establishment',$3,$4::jsonb)`,[tenant,actor,establishmentId,
        JSON.stringify({revision:revision+1,fields:Object.keys({...stored,...p}).filter(key=>stored[key]!==p[key]),...(model?{modelId:model.id}:{})})]);
    return {revision:revision+1,preferences:visible(p,allowed)};
  }
}
