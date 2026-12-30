import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';

@Injectable()
export class FoundationService {
  constructor(private readonly db: TenantDatabaseService) {}
  private tenant() { return this.db.currentTenantId(); }
  private async audit(action:string,entityType:string,entityId:string,details:Record<string,unknown>={}) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)`,[this.tenant(),action,entityType,entityId,JSON.stringify(details)]);
  }
  private text(v: unknown, name: string, max = 180, required = true): string | null {
    if (v === undefined || v === null || v === '') { if (!required) return null; throw new BadRequestException(`${name} é obrigatório.`); }
    if (typeof v !== 'string' || v.trim().length > max || (required && !v.trim())) throw new BadRequestException(`${name} inválido.`);
    return v.trim();
  }
  async listLeads() { return (await this.db.query(`SELECT id,company_name AS "companyName",cnpj,website,source,status,owner_user_id AS "ownerUserId",estimated_monthly_value AS "estimatedMonthlyValue",loss_reason AS "lossReason",notes,created_at AS "createdAt",updated_at AS "updatedAt" FROM crm.leads ORDER BY created_at DESC LIMIT 200`)).rows; }
  async createLead(b: Record<string, unknown>, userId: string) {
    const company = this.text(b.companyName,'companyName',180)!;
    let cnpj: string | null = null;
    if (b.cnpj) { if (typeof b.cnpj !== 'string' || !isValidCnpj(b.cnpj)) throw new BadRequestException('CNPJ inválido.'); cnpj = normalizeCnpj(b.cnpj); }
    const r = await this.db.query(`INSERT INTO crm.leads(tenant_id,company_name,cnpj,website,source,owner_user_id,estimated_monthly_value,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[this.tenant(),company,cnpj,this.text(b.website,'website',250,false),this.text(b.source,'source',80,false),userId,b.estimatedMonthlyValue ?? null,this.text(b.notes,'notes',4000,false)]);
    await this.audit('crm.lead.created','lead',requiredRow(r).id,{companyName:company});
    return r.rows[0];
  }
  async updateLead(id: string,b: Record<string, unknown>) {
    const allowed = ['companyName','cnpj','website','source','status','estimatedMonthlyValue','lossReason','notes'];
    const map: Record<string,string> = {companyName:'company_name',cnpj:'cnpj',website:'website',source:'source',status:'status',estimatedMonthlyValue:'estimated_monthly_value',lossReason:'loss_reason',notes:'notes'};
    const sets: string[]=[]; const vals: unknown[]=[this.tenant(),id];
    if (typeof b.cnpj==='string' && !isValidCnpj(b.cnpj)) throw new BadRequestException('CNPJ inválido.');
    if (typeof b.cnpj==='string') b.cnpj=normalizeCnpj(b.cnpj);
    for (const key of allowed) if (key in b) { vals.push(b[key]); sets.push(`${map[key]}=$${vals.length}`); }
    if (!sets.length) throw new BadRequestException('Nenhum campo atualizável foi enviado.');
    sets.push('updated_at=now()');
    const r=await this.db.query(`UPDATE crm.leads SET ${sets.join(',')} WHERE tenant_id=$1 AND id=$2 RETURNING *`,vals);
    if (!r.rowCount) throw new NotFoundException('Lead não encontrado.'); await this.audit('crm.lead.updated','lead',id,{fields:Object.keys(b)}); return r.rows[0];
  }
  async listContacts(leadId:string) { return (await this.db.query(`SELECT id,lead_id AS "leadId",full_name AS "fullName",email,phone,job_title AS "jobTitle",is_decision_maker AS "isDecisionMaker",created_at AS "createdAt" FROM crm.contacts WHERE tenant_id=$1 AND lead_id=$2 ORDER BY full_name`,[this.tenant(),leadId])).rows; }
  async updateContact(id:string,b:Record<string,unknown>) {
    const r=await this.db.query(`UPDATE crm.contacts SET full_name=COALESCE($3,full_name),email=CASE WHEN $4::boolean THEN $5 ELSE email END,phone=CASE WHEN $6::boolean THEN $7 ELSE phone END,job_title=CASE WHEN $8::boolean THEN $9 ELSE job_title END,is_decision_maker=COALESCE($10,is_decision_maker) WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,typeof b.fullName==='string'?b.fullName.trim():null,b.email!==undefined,b.email??null,b.phone!==undefined,b.phone??null,b.jobTitle!==undefined,b.jobTitle??null,typeof b.isDecisionMaker==='boolean'?b.isDecisionMaker:null]);
    if(!r.rowCount) throw new NotFoundException('Contato não encontrado.'); await this.audit('crm.contact.updated','contact',id,{fields:Object.keys(b)}); return r.rows[0];
  }
  async createContact(leadId:string,b:Record<string,unknown>) {
    const r=await this.db.query(`INSERT INTO crm.contacts(tenant_id,lead_id,full_name,email,phone,job_title,is_decision_maker) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[this.tenant(),leadId,this.text(b.fullName,'fullName') ,this.text(b.email,'email',180,false),this.text(b.phone,'phone',40,false),this.text(b.jobTitle,'jobTitle',100,false),b.isDecisionMaker===true]);
    await this.audit('crm.contact.created','contact',requiredRow(r).id,{leadId}); return r.rows[0];
  }
  async listOpportunities() { return (await this.db.query(`SELECT o.*,l.company_name AS "companyName" FROM crm.opportunities o JOIN crm.leads l ON l.tenant_id=o.tenant_id AND l.id=o.lead_id ORDER BY o.created_at DESC LIMIT 200`)).rows; }
  async createOpportunity(b:Record<string,unknown>,userId:string) {
    const r=await this.db.query(`INSERT INTO crm.opportunities(tenant_id,lead_id,title,stage,probability,estimated_monthly_value,expected_close_date,owner_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[this.tenant(),this.text(b.leadId,'leadId'),this.text(b.title,'title'),b.stage??'qualification',b.probability??10,b.estimatedMonthlyValue??0,b.expectedCloseDate??null,userId]); await this.audit('crm.opportunity.created','opportunity',requiredRow(r).id,{leadId:b.leadId}); return r.rows[0];
  }
  async createProposal(b:Record<string,unknown>,userId:string) {
    const number=this.text(b.proposalNumber,'proposalNumber',60)!;
    const r=await this.db.query(`INSERT INTO crm.proposals(tenant_id,lead_id,opportunity_id,proposal_number,version,valid_until,monthly_value,scope,exclusions,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10) RETURNING *`,[this.tenant(),this.text(b.leadId,'leadId'),b.opportunityId??null,number,b.version??1,b.validUntil??null,b.monthlyValue??0,JSON.stringify(b.scope??{}),JSON.stringify(b.exclusions??[]),userId]);
    await this.audit('crm.proposal.created','proposal',requiredRow(r).id,{proposalNumber:number}); return r.rows[0];
  }
  async listProposals() { return (await this.db.query(`SELECT p.*,l.company_name AS "companyName" FROM crm.proposals p JOIN crm.leads l ON l.tenant_id=p.tenant_id AND l.id=p.lead_id ORDER BY p.created_at DESC LIMIT 200`)).rows; }
  async updateProposal(id:string,b:Record<string,unknown>) {
    const status=typeof b.status==='string'?b.status:undefined;
    if(status && !['draft','sent','accepted','rejected','expired','cancelled'].includes(status)) throw new BadRequestException('Status de proposta inválido.');
    const r=await this.db.query(`UPDATE crm.proposals SET status=COALESCE($3,status),valid_until=COALESCE($4,valid_until),monthly_value=COALESCE($5,monthly_value),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,status,b.validUntil??null,b.monthlyValue??null]);
    if(!r.rowCount) throw new NotFoundException('Proposta não encontrada.'); await this.audit('crm.proposal.updated','proposal',id,{status}); return r.rows[0];
  }
  async createDiagnostic(b:Record<string,unknown>,userId:string) {
    const r=await this.db.query(`INSERT INTO crm.diagnostics(tenant_id,lead_id,questionnaire,findings,status,created_by) VALUES($1,$2,$3::jsonb,$4::jsonb,'draft',$5) RETURNING *`,[this.tenant(),this.text(b.leadId,'leadId'),JSON.stringify(b.questionnaire??{}),JSON.stringify(b.findings??{}),userId]); await this.audit('crm.diagnostic.created','diagnostic',requiredRow(r).id,{leadId:b.leadId}); return r.rows[0];
  }
  async listDiagnostics() { return (await this.db.query(`SELECT * FROM crm.diagnostics WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200`,[this.tenant()])).rows; }
  async convertWonOpportunity(id:string,userId:string) {
    const r=await this.db.query<{lead_id:string;company_name:string;cnpj:string|null;stage:string;convertedContractId:string|null}>(`SELECT o.lead_id,l.company_name,l.cnpj,o.stage,o.converted_contract_id AS "convertedContractId" FROM crm.opportunities o JOIN crm.leads l ON l.tenant_id=o.tenant_id AND l.id=o.lead_id WHERE o.tenant_id=$1 AND o.id=$2 FOR UPDATE OF o`,[this.tenant(),id]);
    const row=r.rows[0]; if(!row) throw new NotFoundException('Oportunidade não encontrada.');
    if(row.stage!=='won') throw new ConflictException('Somente oportunidades ganhas podem ser convertidas.');
    if(row.convertedContractId) throw new ConflictException('Esta oportunidade já foi convertida em contrato.');
    const account=await this.db.query<{id:string}>(`INSERT INTO crm.client_accounts(tenant_id,legal_name,external_code,status) VALUES($1,$2,$3,'onboarding') RETURNING id`,[this.tenant(),row.company_name,row.cnpj]);
    const contractNumber=`CRM-${randomUUID().slice(0,8).toUpperCase()}`;
    const contract=await this.db.query<{id:string}>(`INSERT INTO core.contracts(tenant_id,contract_number,status,client_account_id) VALUES($1,$2,'draft',$3) RETURNING id`,[this.tenant(),contractNumber,requiredRow(account).id]);
    const projectCode=`ONB-${randomUUID().slice(0,8).toUpperCase()}`;
    const project=await this.db.query<{id:string}>(`INSERT INTO ops.onboarding_projects(tenant_id,project_code,title,owner_user_id,scope) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING id`,[this.tenant(),projectCode,`Implantação — ${row.company_name}`,userId,JSON.stringify({origin:'crm',opportunityId:id,clientAccountId:requiredRow(account).id,contractId:requiredRow(contract).id})]);
    await this.db.query(`INSERT INTO ops.onboarding_checklist_items(tenant_id,project_id,template_id,title,department_code) SELECT $1,$2,id,title,department_code FROM ops.onboarding_checklist_templates WHERE active=true`,[this.tenant(),requiredRow(project).id]);
    await this.db.query(`UPDATE crm.opportunities SET converted_contract_id=$3,converted_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id,requiredRow(contract).id]);
    await this.db.query(`UPDATE crm.leads SET status='won',updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),row.lead_id]);
    await this.audit('crm.opportunity.converted','opportunity',id,{clientAccountId:requiredRow(account).id,contractId:requiredRow(contract).id,onboardingProjectId:requiredRow(project).id});
    return {clientAccountId:requiredRow(account).id,contractId:requiredRow(contract).id,contractNumber,onboardingProjectId:requiredRow(project).id,projectCode};
  }

  async updateOpportunity(id:string,b:Record<string,unknown>) {
    const stage=typeof b.stage==='string'?b.stage:undefined;
    if(stage && !['qualification','diagnosis','proposal','negotiation','won','lost'].includes(stage)) throw new BadRequestException('Etapa comercial inválida.');
    const r=await this.db.query(`UPDATE crm.opportunities SET stage=COALESCE($3,stage),probability=COALESCE($4,probability),estimated_monthly_value=COALESCE($5,estimated_monthly_value),expected_close_date=COALESCE($6,expected_close_date),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,stage,b.probability??null,b.estimatedMonthlyValue??null,b.expectedCloseDate??null]);
    if(!r.rowCount) throw new NotFoundException('Oportunidade não encontrada.'); await this.audit('crm.opportunity.updated','opportunity',id,{fields:Object.keys(b)}); return r.rows[0];
  }
  async listActivities() { return (await this.db.query(`SELECT id,lead_id AS "leadId",opportunity_id AS "opportunityId",activity_type AS "activityType",subject,description,due_at AS "dueAt",completed_at AS "completedAt",owner_user_id AS "ownerUserId" FROM crm.activities ORDER BY due_at NULLS LAST,created_at DESC LIMIT 200`)).rows; }
  async completeActivity(id:string) { const r=await this.db.query(`UPDATE crm.activities SET completed_at=now() WHERE tenant_id=$1 AND id=$2 AND completed_at IS NULL RETURNING id,completed_at AS "completedAt"`,[this.tenant(),id]); if(!r.rowCount) throw new NotFoundException('Atividade não encontrada ou já concluída.'); await this.audit('crm.activity.completed','activity',id); return r.rows[0]; }
  async createActivity(b:Record<string,unknown>,userId:string) {
    const r=await this.db.query(`INSERT INTO crm.activities(tenant_id,lead_id,opportunity_id,activity_type,subject,description,due_at,owner_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[this.tenant(),b.leadId??null,b.opportunityId??null,this.text(b.activityType,'activityType'),this.text(b.subject,'subject'),this.text(b.description,'description',4000,false),b.dueAt??null,userId]); await this.audit('crm.activity.created','activity',requiredRow(r).id,{subject:b.subject}); return r.rows[0];
  }
  async listServices() { return (await this.db.query(`SELECT code,name,department_code AS "departmentCode",description,active FROM core.service_catalog WHERE active=true ORDER BY department_code,name`)).rows; }
  async listContracts() { return (await this.db.query(`SELECT c.id,c.contract_number AS "contractNumber",c.status,c.starts_on AS "startsOn",c.ends_on AS "endsOn",c.pricing_model AS "pricingModel",c.sla_policy AS "slaPolicy",c.signed_at AS "signedAt",c.created_at AS "createdAt",a.legal_name AS "clientName" FROM core.contracts c LEFT JOIN crm.client_accounts a ON a.tenant_id=c.tenant_id AND a.id=c.client_account_id ORDER BY c.created_at DESC LIMIT 200`)).rows; }
  async createContract(b:Record<string,unknown>) {
    const r=await this.db.query(`INSERT INTO core.contracts(tenant_id,contract_number,status,starts_on,ends_on,pricing_model,sla_policy,client_account_id,metadata) VALUES($1,$2,'draft',$3,$4,$5,$6::jsonb,$7,$8::jsonb) RETURNING *`,[this.tenant(),this.text(b.contractNumber,'contractNumber',60),b.startsOn??null,b.endsOn??null,b.pricingModel??'fixed',JSON.stringify(b.slaPolicy??{}),b.clientAccountId??null,JSON.stringify(b.metadata??{})]); await this.audit('contract.created','contract',requiredRow(r).id,{contractNumber:b.contractNumber}); return r.rows[0];
  }
  async updateContract(id:string,b:Record<string,unknown>) {
    const allowed=['draft','active','suspended','expired','terminated'];
    const status=typeof b.status==='string'?b.status:undefined;
    if(status && !allowed.includes(status)) throw new BadRequestException('Status contratual inválido.');
    if(status==='active') {
      const readiness=await this.db.query<{signed:boolean;services:number;establishments:number}>(`SELECT (c.signed_at IS NOT NULL OR $3::boolean) AS signed,(SELECT count(*)::int FROM core.contract_services cs WHERE cs.tenant_id=c.tenant_id AND cs.contract_id=c.id AND cs.active=true) AS services,(SELECT count(*)::int FROM core.contract_establishments ce WHERE ce.tenant_id=c.tenant_id AND ce.contract_id=c.id AND (ce.ends_on IS NULL OR ce.ends_on>=CURRENT_DATE)) AS establishments FROM core.contracts c WHERE c.tenant_id=$1 AND c.id=$2`,[this.tenant(),id,b.signedAt!==undefined && b.signedAt!==null]);
      const ready=readiness.rows[0];
      if(!ready) throw new NotFoundException('Contrato não encontrado.');
      if(!ready.signed || ready.services<1 || ready.establishments<1) throw new ConflictException('Para ativar o contrato, registre assinatura, ao menos um serviço ativo e um estabelecimento coberto.');
    }
    const r=await this.db.query(`UPDATE core.contracts SET status=COALESCE($3,status),starts_on=COALESCE($4,starts_on),ends_on=COALESCE($5,ends_on),signed_at=CASE WHEN $6::boolean THEN $7 ELSE signed_at END,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,status,b.startsOn??null,b.endsOn??null,b.signedAt!==undefined && b.signedAt!==null,b.signedAt??null]);
    if(!r.rowCount) throw new NotFoundException('Contrato não encontrado.'); await this.audit('contract.updated','contract',id,{status}); return r.rows[0];
  }
  async listContractServices(contractId:string) { return (await this.db.query(`SELECT cs.*,sc.name AS "serviceName",sc.department_code AS "departmentCode" FROM core.contract_services cs JOIN core.service_catalog sc ON sc.code=cs.service_code WHERE cs.tenant_id=$1 AND cs.contract_id=$2 ORDER BY sc.department_code,sc.name`,[this.tenant(),contractId])).rows; }
  async listContractEstablishments(contractId:string) { return (await this.db.query(`SELECT ce.establishment_id AS "establishmentId",e.cnpj,e.legal_name AS "legalName",ce.starts_on AS "startsOn",ce.ends_on AS "endsOn" FROM core.contract_establishments ce JOIN core.establishments e ON e.tenant_id=ce.tenant_id AND e.id=ce.establishment_id WHERE ce.tenant_id=$1 AND ce.contract_id=$2 ORDER BY e.legal_name`,[this.tenant(),contractId])).rows; }
  async addContractService(contractId:string,b:Record<string,unknown>) {
    const contract=await this.db.query(`SELECT status FROM core.contracts WHERE tenant_id=$1 AND id=$2`,[this.tenant(),contractId]);
    if(!contract.rowCount) throw new NotFoundException('Contrato não encontrado.');
    if(requiredRow(contract).status!=='draft') throw new ConflictException('Serviços só podem ser alterados enquanto o contrato estiver em rascunho. Use aditivo para contratos vigentes.');
    const r=await this.db.query(`INSERT INTO core.contract_services(tenant_id,contract_id,service_code,unit_code,unit_price,contracted_quantity,billing_frequency,scope_config) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING *`,[this.tenant(),contractId,this.text(b.serviceCode,'serviceCode',80),this.text(b.unitCode,'unitCode',30),b.unitPrice??0,b.contractedQuantity??null,b.billingFrequency??'monthly',JSON.stringify(b.scopeConfig??{})]); await this.audit('contract.service.added','contract',contractId,{serviceCode:b.serviceCode}); return r.rows[0];
  }
  async linkContractEstablishment(contractId:string,b:Record<string,unknown>) {
    const contract=await this.db.query(`SELECT status FROM core.contracts WHERE tenant_id=$1 AND id=$2`,[this.tenant(),contractId]);
    if(!contract.rowCount) throw new NotFoundException('Contrato não encontrado.');
    if(requiredRow(contract).status!=='draft') throw new ConflictException('A cobertura de CNPJs só pode ser alterada enquanto o contrato estiver em rascunho. Use aditivo para contratos vigentes.');
    const relation=await this.db.query(`SELECT c.client_account_id,e.client_account_id AS establishment_account_id FROM core.contracts c JOIN core.establishments e ON e.tenant_id=c.tenant_id WHERE c.tenant_id=$1 AND c.id=$2 AND e.id=$3`,[this.tenant(),contractId,b.establishmentId]);
    if(!relation.rowCount) throw new NotFoundException('Estabelecimento não encontrado.');
    if(!requiredRow(relation).client_account_id || requiredRow(relation).client_account_id!==requiredRow(relation).establishment_account_id) throw new ConflictException('O CNPJ precisa pertencer à conta de cliente vinculada ao contrato.');
    const r=await this.db.query(`INSERT INTO core.contract_establishments(tenant_id,contract_id,establishment_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,contract_id,establishment_id) DO UPDATE SET starts_on=EXCLUDED.starts_on,ends_on=EXCLUDED.ends_on RETURNING *`,[this.tenant(),contractId,this.text(b.establishmentId,'establishmentId'),b.startsOn??new Date().toISOString().slice(0,10),b.endsOn??null]); await this.audit('contract.establishment.linked','contract',contractId,{establishmentId:b.establishmentId}); return r.rows[0];
  }
  async createOnboardingProject(b:Record<string,unknown>,userId:string) {
    const code=this.text(b.projectCode,'projectCode',60)!;
    const r=await this.db.query(`INSERT INTO ops.onboarding_projects(tenant_id,project_code,title,owner_user_id,planned_start,planned_go_live,scope) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *`,[this.tenant(),code,this.text(b.title,'title'),userId,b.plannedStart??null,b.plannedGoLive??null,JSON.stringify(b.scope??{})]);
    const project=r.rows[0] as {id:string};
    await this.db.query(`INSERT INTO ops.onboarding_checklist_items(tenant_id,project_id,template_id,title,department_code) SELECT $1,$2,id,title,department_code FROM ops.onboarding_checklist_templates WHERE active=true`,[this.tenant(),project.id]);
    await this.audit('onboarding.project.created','onboarding_project',project.id,{projectCode:code}); return project;
  }
  async createMigrationBatch(projectId:string,b:Record<string,unknown>,userId:string) {
    const r=await this.db.query(`INSERT INTO ops.migration_batches(tenant_id,project_id,entity_type,file_name,status,created_by) VALUES($1,$2,$3,$4,'uploaded',$5) RETURNING *`,[this.tenant(),projectId,this.text(b.entityType,'entityType',40),this.text(b.fileName,'fileName',240),userId]);
    await this.audit('onboarding.migration_batch.created','migration_batch',requiredRow(r).id,{entityType:b.entityType});
    return r.rows[0];
  }
  async updateMigrationBatch(id:string,b:Record<string,unknown>) {
    const allowed=['validating','validated','importing','completed','failed'];
    const status=this.text(b.status,'status',30)!; if(!allowed.includes(status)) throw new BadRequestException('Status de migração inválido.');
    const total=Number(b.totalRows??0),valid=Number(b.validRows??0),invalid=Number(b.invalidRows??0);
    if(![total,valid,invalid].every(Number.isInteger)||total<0||valid<0||invalid<0||valid+invalid>total) throw new BadRequestException('Contadores de migração inválidos.');
    if(status==='completed' && (invalid>0 || valid!==total)) throw new ConflictException('Uma migração só pode ser concluída quando todas as linhas forem válidas e importadas.');
    const r=await this.db.query(`UPDATE ops.migration_batches SET status=$3,total_rows=$4,valid_rows=$5,invalid_rows=$6,error_report=$7::jsonb WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,status,total,valid,invalid,JSON.stringify(b.errorReport??[])]);
    if(!r.rowCount) throw new NotFoundException('Lote de migração não encontrado.'); await this.audit('onboarding.migration_batch.updated','migration_batch',id,{status,totalRows:total,validRows:valid,invalidRows:invalid}); return r.rows[0];
  }
  async updateProjectStatus(id:string,b:Record<string,unknown>) {
    const allowed=['planning','collecting','configuration','pilot','blocked','cancelled'];
    const status=this.text(b.status,'status',40)!; if(!allowed.includes(status)) throw new BadRequestException('Status inválido. A ativação exige aprovação formal de Go-live.');
    const r=await this.db.query(`UPDATE ops.onboarding_projects SET status=$3,actual_go_live=CASE WHEN $3='active' THEN COALESCE(actual_go_live,now()) ELSE actual_go_live END,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,status]);
    if(!r.rowCount) throw new NotFoundException('Projeto de implantação não encontrado.'); await this.audit('onboarding.project.status_changed','onboarding_project',id,{status}); return r.rows[0];
  }
  async listOnboardingProjects() { return (await this.db.query(`SELECT p.*,count(i.id)::int AS checklist_total,count(i.id) FILTER(WHERE i.status='completed')::int AS checklist_completed FROM ops.onboarding_projects p LEFT JOIN ops.onboarding_checklist_items i ON i.tenant_id=p.tenant_id AND i.project_id=p.id GROUP BY p.tenant_id,p.id ORDER BY p.created_at DESC`)).rows; }
  async listChecklist(projectId:string) { return (await this.db.query(`SELECT id,title,department_code AS "departmentCode",status,evidence_document_id AS "evidenceDocumentId",assigned_user_id AS "assignedUserId",due_at AS "dueAt",completed_at AS "completedAt",notes FROM ops.onboarding_checklist_items WHERE tenant_id=$1 AND project_id=$2 ORDER BY department_code,title`,[this.tenant(),projectId])).rows; }
  async listMigrationBatches(projectId:string) { return (await this.db.query(`SELECT id,entity_type AS "entityType",file_name AS "fileName",status,total_rows AS "totalRows",valid_rows AS "validRows",invalid_rows AS "invalidRows",error_report AS "errorReport",created_at AS "createdAt" FROM ops.migration_batches WHERE tenant_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 200`,[this.tenant(),projectId])).rows; }
  async listGoLiveApprovals() { return (await this.db.query(`SELECT a.id,a.project_id AS "projectId",p.project_code AS "projectCode",p.title,a.requested_at AS "requestedAt" FROM ops.go_live_approvals a JOIN ops.onboarding_projects p ON p.tenant_id=a.tenant_id AND p.id=a.project_id WHERE a.tenant_id=$1 AND a.status='pending' ORDER BY a.requested_at LIMIT 200`,[this.tenant()])).rows; }
  async listSupportGrants() { return (await this.db.query(`SELECT g.id,u.full_name AS "fullName",g.expires_at AS "expiresAt" FROM core.support_grants g LEFT JOIN core.users u ON u.id=g.user_id WHERE g.tenant_id=$1 AND g.revoked_at IS NULL AND g.expires_at>now() ORDER BY g.expires_at LIMIT 200`,[this.tenant()])).rows; }
  async updateChecklistItem(id:string,b:Record<string,unknown>) {
    const r=await this.db.query(`UPDATE ops.onboarding_checklist_items SET status=$3,assigned_user_id=$4,due_at=$5,notes=$6,evidence_document_id=$7,completed_at=CASE WHEN $3='completed' THEN now() ELSE NULL END WHERE tenant_id=$1 AND id=$2 RETURNING *`,[this.tenant(),id,this.text(b.status,'status',30),b.assignedUserId??null,b.dueAt??null,this.text(b.notes,'notes',2000,false),b.evidenceDocumentId??null]);
    if(!r.rowCount) throw new NotFoundException('Item de checklist não encontrado.'); await this.audit('onboarding.checklist.updated','checklist_item',id,{status:b.status}); return r.rows[0];
  }
  async requestGoLive(projectId:string,userId:string) {
    const project=await this.db.query(`SELECT id,status FROM ops.onboarding_projects WHERE tenant_id=$1 AND id=$2`,[this.tenant(),projectId]);
    if (!project.rowCount) throw new NotFoundException('Projeto não encontrado.');
    if(requiredRow(project).status!=='pilot') throw new ConflictException('O projeto precisa estar na etapa de piloto antes de solicitar Go-live.');
    const check=await this.db.query(`SELECT count(*) FILTER(WHERE status NOT IN ('completed','waived'))::int AS pending FROM ops.onboarding_checklist_items WHERE tenant_id=$1 AND project_id=$2`,[this.tenant(),projectId]);
    const migrations=await this.db.query(`SELECT count(*) FILTER(WHERE status<>'completed')::int AS pending FROM ops.migration_batches WHERE tenant_id=$1 AND project_id=$2`,[this.tenant(),projectId]);
    if(requiredRow(check).pending>0 || requiredRow(migrations).pending>0) throw new ConflictException('Existem itens de checklist ou lotes de migração pendentes.');
    const existing=await this.db.query(`SELECT id FROM ops.go_live_approvals WHERE tenant_id=$1 AND project_id=$2 AND status='pending' LIMIT 1`,[this.tenant(),projectId]);
    if(existing.rowCount) throw new ConflictException('Já existe uma solicitação de Go-live aguardando decisão.');
    const r=await this.db.query(`INSERT INTO ops.go_live_approvals(tenant_id,project_id,requested_by) VALUES($1,$2,$3) RETURNING *`,[this.tenant(),projectId,userId]);
    await this.db.query(`UPDATE ops.onboarding_projects SET status='go_live_pending',updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),projectId]);
    await this.audit('onboarding.go_live.requested','onboarding_project',projectId,{approvalId:requiredRow(r).id});
    return r.rows[0];
  }
  async decideGoLive(approvalId:string,userId:string,b:Record<string,unknown>) {
    const decision=this.text(b.decision,'decision',20)!;
    if(!['approved','rejected'].includes(decision)) throw new BadRequestException('Decisão inválida.');
    const r=await this.db.query<{project_id:string;status:string}>(`UPDATE ops.go_live_approvals SET status=$3,approved_by=$4,decision_notes=$5,decided_at=now() WHERE tenant_id=$1 AND id=$2 AND status='pending' RETURNING project_id,status`,[this.tenant(),approvalId,decision,userId,this.text(b.notes,'notes',2000,false)]);
    if(!r.rowCount) throw new NotFoundException('Solicitação de Go-live pendente não encontrada.');
    await this.db.query(`UPDATE ops.onboarding_projects SET status=$3,actual_go_live=CASE WHEN $3='active' THEN now() ELSE actual_go_live END,updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),requiredRow(r).project_id,decision==='approved'?'active':'pilot']);
    await this.audit('onboarding.go_live.decided','go_live_approval',approvalId,{decision,projectId:requiredRow(r).project_id});
    return {approvalId,projectId:requiredRow(r).project_id,status:decision};
  }

  async listMembers() { return (await this.db.query(`SELECT u.id,u.email,u.full_name AS "fullName",m.status,m.joined_at AS "joinedAt",array_agg(DISTINCT r.code) FILTER(WHERE r.code IS NOT NULL) AS roles,array_agg(DISTINCT mr.department_code) FILTER(WHERE mr.department_code IS NOT NULL) AS departments FROM core.tenant_memberships m JOIN core.users u ON u.id=m.user_id LEFT JOIN core.membership_roles mr ON mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id LEFT JOIN core.roles r ON r.id=mr.role_id WHERE m.tenant_id=$1 GROUP BY u.id,u.email,u.full_name,m.status,m.joined_at ORDER BY u.full_name`,[this.tenant()])).rows; }
  async inviteMember(b:Record<string,unknown>,userId:string) {
    const email=this.text(b.email,'email',180)!.toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('E-mail inválido.');
    const existing=await this.db.query(`SELECT 1 FROM core.users u JOIN core.tenant_memberships m ON m.user_id=u.id WHERE m.tenant_id=$1 AND lower(u.email)=lower($2) AND m.status='active'`,[this.tenant(),email]);
    if(existing.rowCount) throw new ConflictException('Este usuário já possui acesso ativo ao parceiro.');
    await this.db.query(`UPDATE core.user_invitations SET status='expired',token_hash=repeat('0',64) WHERE tenant_id=$1 AND status='pending' AND expires_at<=now()`,[this.tenant()]);
    const userLimit=await this.db.query<{max_users:number}>(`SELECT max_users FROM core.tenant_limits WHERE tenant_id=$1 FOR UPDATE`,[this.tenant()]);
    const userCount=await this.db.query<{total:number}>(`SELECT (SELECT count(*) FROM core.tenant_memberships m WHERE m.tenant_id=$1 AND m.status='active' AND (SELECT coalesce(bool_or(r.code<>'portal-client'),true) FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id))+(SELECT count(*) FROM core.user_invitations WHERE tenant_id=$1 AND status='pending' AND expires_at>now() AND role_code<>'portal-client') AS total`,[this.tenant()]);
    if(userLimit.rows[0] && requiredRow(userCount).total>=requiredRow(userLimit).max_users) throw new ConflictException('O limite de usuários deste parceiro foi atingido.');
    const role=this.text(b.roleCode,'roleCode',80)!;
    const department=this.text(b.departmentCode,'departmentCode',40,false)??'ALL';
    if (!['partner-admin','partner-operator','orbe-coordinator','orbe-analyst','orbe-reviewer'].includes(role)) throw new BadRequestException('Papel não permitido neste convite.');
    const token=randomBytes(32).toString('hex');
    const tokenHash=createHash('sha256').update(token).digest('hex');
    const r=await this.db.query(`INSERT INTO core.user_invitations(tenant_id,email,full_name,role_code,department_code,invited_by,expires_at,token_hash) VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days',$7) RETURNING id,email,full_name AS "fullName",role_code AS "roleCode",department_code AS "departmentCode",status,expires_at AS "expiresAt"`,[this.tenant(),email,this.text(b.fullName,'fullName'),role,department,userId,tokenHash]);
    await this.audit('membership.invitation.created','user_invitation',requiredRow(r).id,{email,role,department});
    return {...r.rows[0],invitationToken:token,provisioning:'token_created_email_delivery_external',message:'Token exibido uma única vez. Envie-o ao convidado por canal seguro; o usuário precisa autenticar-se no Keycloak antes de aceitar.'};
  }

  async listInvitations() {
    return (await this.db.query(`SELECT id,email,full_name AS "fullName",role_code AS "roleCode",department_code AS "departmentCode",status,expires_at AS "expiresAt",created_at AS "createdAt" FROM core.user_invitations WHERE tenant_id=$1 ORDER BY created_at DESC`,[this.tenant()])).rows;
  }

  async revokeInvitation(id:string) {
    const r=await this.db.query(`UPDATE core.user_invitations SET status='revoked',token_hash=repeat('0',64) WHERE tenant_id=$1 AND id=$2 AND status='pending' RETURNING id`,[this.tenant(),id]);
    if(!r.rowCount) throw new NotFoundException('Convite pendente não encontrado.');
    await this.audit('membership.invitation.revoked','user_invitation',id);
    return {revoked:true,id};
  }

  async updateMembershipStatus(userId:string,b:Record<string,unknown>) {
    const status=this.text(b.status,'status',20)!;
    if(!['active','suspended','revoked'].includes(status)) throw new BadRequestException('Status de membership inválido.');
    if(status==='active') {
      const current=await this.db.query(`SELECT status FROM core.tenant_memberships WHERE tenant_id=$1 AND user_id=$2`,[this.tenant(),userId]);
      if(current.rows[0]?.status!=='active') {
        const limits=await this.db.query<{max_users:number}>(`SELECT max_users FROM core.tenant_limits WHERE tenant_id=$1 FOR UPDATE`,[this.tenant()]);
        const count=await this.db.query<{total:number}>(`SELECT count(*)::int AS total FROM core.tenant_memberships m WHERE m.tenant_id=$1 AND m.status='active' AND (SELECT coalesce(bool_or(r.code<>'portal-client'),true) FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id)`,[this.tenant()]);
        if(limits.rows[0] && requiredRow(count).total>=requiredRow(limits).max_users) throw new ConflictException('O limite de usuários deste parceiro foi atingido.');
      }
    }
    if(status!=='active') {
      await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[this.tenant()+':admins']);
      const admin=await this.db.query(`SELECT EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=$1 AND mr.user_id=$2 AND r.code='partner-admin') AS is_admin`,[this.tenant(),userId]);
      if(requiredRow(admin).is_admin) {
        const count=await this.db.query(`SELECT count(DISTINCT mr.user_id)::int AS admins FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id JOIN core.tenant_memberships m ON m.tenant_id=mr.tenant_id AND m.user_id=mr.user_id WHERE mr.tenant_id=$1 AND r.code='partner-admin' AND m.status='active'`,[this.tenant()]);
        if(requiredRow(count).admins<=1) throw new ConflictException('Não é permitido desativar o último administrador ativo do parceiro.');
      }
    }
    const r=await this.db.query(`UPDATE core.tenant_memberships SET status=$3 WHERE tenant_id=$1 AND user_id=$2 RETURNING tenant_id,user_id,status`,[this.tenant(),userId,status]);
    if(!r.rowCount) throw new NotFoundException('Membership não encontrada.'); await this.audit('membership.status_changed','membership',userId,{status}); return r.rows[0];
  }
  async assignRole(b:Record<string,unknown>) {
    const roleCode=this.text(b.roleCode,'roleCode',80)!;
    const department=this.text(b.departmentCode,'departmentCode',40,false)??'ALL';
    if(!['partner-admin','partner-operator','orbe-coordinator','orbe-analyst','orbe-reviewer'].includes(roleCode)) throw new BadRequestException('Papel não permitido.');
    const r=await this.db.query(`INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code) SELECT $1,$2,r.id,$4 FROM core.roles r JOIN core.tenant_memberships m ON m.tenant_id=$1 AND m.user_id=$2 AND m.status='active' WHERE r.code=$3 ON CONFLICT DO NOTHING RETURNING tenant_id,user_id,role_id,department_code`,[this.tenant(),this.text(b.userId,'userId'),roleCode,department]);
    if(!r.rowCount) return {assigned:false,message:'Papel já atribuído ou usuário sem membership ativa.'};
    await this.audit('membership.role.assigned','membership_role',`${b.userId}:${roleCode}`,{roleCode,department});
    return {assigned:true,...r.rows[0]};
  }

  async revokeRole(userId:string,b:Record<string,unknown>) {
    const roleCode=this.text(b.roleCode,'roleCode',80)!;
    const department=this.text(b.departmentCode,'departmentCode',40,false)??'ALL';
    if(roleCode==='partner-admin') {
      await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[this.tenant()+':admins']);
      const count=await this.db.query(`SELECT count(DISTINCT mr.user_id)::int AS admins FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id JOIN core.tenant_memberships m ON m.tenant_id=mr.tenant_id AND m.user_id=mr.user_id WHERE mr.tenant_id=$1 AND r.code='partner-admin' AND m.status='active'`,[this.tenant()]);
      if(requiredRow(count).admins<=1) throw new ConflictException('Não é permitido remover o último administrador ativo do parceiro.');
    }
    const r=await this.db.query(`DELETE FROM core.membership_roles mr USING core.roles r WHERE mr.tenant_id=$1 AND mr.user_id=$2 AND mr.role_id=r.id AND r.code=$3 AND mr.department_code=$4 RETURNING mr.user_id`,[this.tenant(),userId,roleCode,department]);
    if((r.rowCount??0)>0) await this.audit('membership.role.revoked','membership_role',`${userId}:${roleCode}`,{roleCode,department});
    return {revoked:(r.rowCount??0)>0};
  }

  async getSettings() {
    const r=await this.db.query(`SELECT t.id,t.slug,t.legal_name AS "legalName",t.trade_name AS "tradeName",t.status,t.deployment_mode AS "deploymentMode",s.timezone,s.locale,s.white_label_enabled AS "whiteLabelEnabled",s.portal_name AS "portalName",s.portal_domain AS "portalDomain",s.settings,b.display_name AS "displayName",b.logo_storage_key AS "logoStorageKey",b.primary_color AS "primaryColor",b.accent_color AS "accentColor",l.max_users AS "maxUsers",l.max_client_accounts AS "maxClientAccounts",l.max_establishments AS "maxEstablishments",l.max_storage_bytes AS "maxStorageBytes" FROM core.tenants t LEFT JOIN core.tenant_settings s ON s.tenant_id=t.id LEFT JOIN core.tenant_branding b ON b.tenant_id=t.id LEFT JOIN core.tenant_limits l ON l.tenant_id=t.id WHERE t.id=$1`,[this.tenant()]); return r.rows[0];
  }
  async updateSettings(b:Record<string,unknown>) {
    const timezone=this.text(b.timezone,'timezone',80,false)??'America/Sao_Paulo'; const locale=this.text(b.locale,'locale',20,false)??'pt-BR';
    await this.db.query(`INSERT INTO core.tenant_settings(tenant_id,timezone,locale,white_label_enabled,portal_name,portal_domain,settings) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT(tenant_id) DO UPDATE SET timezone=EXCLUDED.timezone,locale=EXCLUDED.locale,white_label_enabled=EXCLUDED.white_label_enabled,portal_name=EXCLUDED.portal_name,portal_domain=EXCLUDED.portal_domain,settings=EXCLUDED.settings,updated_at=now()`,[this.tenant(),timezone,locale,b.whiteLabelEnabled===true,this.text(b.portalName,'portalName',100,false),this.text(b.portalDomain,'portalDomain',180,false),JSON.stringify(b.settings??{})]);
    await this.db.query(`INSERT INTO core.tenant_branding(tenant_id,display_name,primary_color,accent_color) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id) DO UPDATE SET display_name=EXCLUDED.display_name,primary_color=EXCLUDED.primary_color,accent_color=EXCLUDED.accent_color,updated_at=now()`,[this.tenant(),this.text(b.displayName,'displayName',120,false),b.primaryColor??'#001840',b.accentColor??'#00A0B0']);
    await this.audit('tenant.settings.updated','tenant_settings',this.tenant(),{timezone,locale,whiteLabelEnabled:b.whiteLabelEnabled===true});
    return this.getSettings();
  }
}
