import { insertFiscalDocuments } from './fiscal/insert-documents.js';
import {siegClassifier,confirmSieg,currentReview,type Analysis} from './fiscal/sieg-analysis.js';
import { checkOfficialProducts,productIndex } from './fiscal/product-reference.js';
import { validateSubstitution } from './fiscal/substitution.js';
import { transitionIssue } from './fiscal/verification.js';
import { catalogDraft,classificationRules } from './fiscal/classification.js';
import { activeDecisions,endDecision,listDecisions,proposeDecisions,rememberInput,reviewDecision } from './fiscal/product-decisions.js';
import { applyCorrections } from './fiscal/code-corrections.js';
import { documentItems } from './fiscal/document-review.js';
import { statementSnapshot, statementReviews, reconciliationSnapshot, reconciliationReviews, pendingSources,
  type StatementInput, type ReconciliationInput } from './accounting/period-review.js';
import { batchItems, type BatchDocument } from './fiscal/batch-items.js';
import { balanceTaxes,taxBalances,type Balance,type Movement } from './fiscal/tax-balance.js';
import { creditJournal,creditSources,journalOf, advanceMovements,checkPayment,findAdvance,listAdvances,paymentEngine } from './fiscal/advance-credit.js';
import { eligibleMonths,noticePeriod,terminationDates } from './payroll/paid-dates.js';
import { vacationPaid,type VacationPaid } from './payroll/vacation-balance.js';
import { checkPayrollConfig } from './payroll/validate-config.js';
import { comparePeriod, type Snapshot } from './accounting/compare-period.js';
import { reconcileRun, type PayrollComparison } from './payroll/reconcile-run.js';
import { collectiveBase, type Agreement } from './payroll/collective-base.js';
import { validateReform } from './fiscal/reform.js';
import { validateSelector } from './fiscal/select-rule.js';
import { calculateDifference } from './payroll/difference.js';
import { simplesWarnings,validateSimples } from './fiscal/validate-simples.js';
import { vacationParts } from './payroll/vacation-split.js';
import { vacationTaxPlan,vacationShift,type VacationShift,type VacationPart,type VacationTaxPlan,partnerNet,vacationNet,thirteenthNet,terminationNet,type SettlementInput,type TerminationProfile } from './payroll/settlement.js';
import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import { PayrollPiiCryptoService } from './payroll/pii-crypto.service.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { canonicalize, sha256 } from './canonical.js';
import { validateLocalRule } from './fiscal/local-taxes.js';
import { appliesTo,validateOutside } from './fiscal/simples-outside.js';
import { validateNoIncidence,validateDocumentCredit,  calculateFiscal, batchRounding, type FiscalInput, type FiscalRule, type FiscalRulePack } from './fiscal/fiscal.engine.js';
import { calculatePayroll, calculateThirteenth, calculateVacation, calculateTermination, type PayrollRulePack } from './payroll/payroll.engine.js';
import { calculateTrialBalance, calculateStraightLineDepreciation, validateJournalEntry, type TrialBalanceLine } from './accounting/accounting.engine.js';
import { validateCorporateCase, type CorporateCaseInput } from './corporate/corporate.engine.js';
import { assertValidCompetence } from './money.js';
import { buildDepreciationJournalLines, buildFiscalJournalLines, buildPayrollJournalLines, calculateCollectiveSalary, validateCollectiveAgreement, validateCorporateTransition, validateFiscalDocumentBatch, validateTimeEntry, type CollectiveAgreementInput, type FiscalDocumentInput } from './department-operations.js';

interface RuleVersionRow { sources?:unknown; id:string; rulePackId:string; code:string; departmentCode:string; versionNumber:number; rulesJson:unknown; validFrom:string; validTo:string|null; status:string; regimeCode:string; jurisdictionType:string; jurisdictionCode:string }

@Injectable()
export class EnginesService {
  constructor(private readonly db:TenantDatabaseService,private readonly pii:PayrollPiiCryptoService){}
  private tenant(){return this.db.currentTenantId();}
  private async audit(action:string,type:string,id:string,details:Record<string,unknown>={}){
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)`,[this.tenant(),action,type,id,JSON.stringify(details)]);
  }
  async listRulePacks(departmentCode?:string){
    const r=await this.db.query(`SELECT p.id,p.code,p.name,p.department_code AS "departmentCode",p.regime_code AS "regimeCode",p.jurisdiction_type AS "jurisdictionType",p.jurisdiction_code AS "jurisdictionCode",p.status,p.created_at AS "createdAt",v.id AS "activeVersionId",v.version_number AS "activeVersion",v.valid_from AS "validFrom",v.valid_to AS "validTo",v.status AS "versionStatus",
      (SELECT jsonb_agg(jsonb_build_object('id',q.id,'number',q.version_number,'status',q.status,'validFrom',q.valid_from)
        ORDER BY q.version_number DESC) FROM engine.rule_versions q
        WHERE q.tenant_id=p.tenant_id AND q.rule_pack_id=p.id AND q.status IN ('draft','in_review','approved')) AS pending
      FROM engine.rule_packs p LEFT JOIN LATERAL (SELECT rv.id,rv.version_number,rv.valid_from,rv.valid_to,rv.status FROM engine.rule_versions rv WHERE rv.tenant_id=p.tenant_id AND rv.rule_pack_id=p.id ORDER BY CASE rv.status WHEN 'active' THEN 0 WHEN 'approved' THEN 1 WHEN 'draft' THEN 2 WHEN 'in_review' THEN 3 WHEN 'retired' THEN 4 ELSE 5 END,rv.version_number DESC LIMIT 1) v ON true WHERE p.tenant_id=$1 AND ($2::text IS NULL OR p.department_code=$2) ORDER BY p.department_code,p.code`,[this.tenant(),departmentCode??null]);
    return r.rows;
  }
  async createRulePack(userId:string,input:{code:string;name:string;departmentCode:string;regimeCode?:string;jurisdictionType?:string;jurisdictionCode?:string}){
    const code=input.code?.trim().toUpperCase();if(!code||!/^[A-Z0-9][A-Z0-9._-]{1,79}$/.test(code))throw new BadRequestException('Rule pack code must be 2-80 uppercase letters, digits, dots, underscores or hyphens.');
    if(!['FISCAL','ACCOUNTING','PAYROLL','CORPORATE'].includes(input.departmentCode))throw new BadRequestException('Invalid departmentCode.');
    if(!input.name?.trim())throw new BadRequestException('Rule pack name is required.');
    const r=await this.db.query(`INSERT INTO engine.rule_packs(tenant_id,code,name,department_code,regime_code,jurisdiction_type,jurisdiction_code,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,code,name,department_code AS "departmentCode",regime_code AS "regimeCode",jurisdiction_type AS "jurisdictionType",jurisdiction_code AS "jurisdictionCode",status`,[this.tenant(),code,input.name?.trim(),input.departmentCode,input.regimeCode??'GENERAL',input.jurisdictionType??'NATIONAL',input.jurisdictionCode??'BR',userId]);
    await this.audit('engine.rule_pack.created','rule_pack',requiredRow(r).id,{code,departmentCode:input.departmentCode});return r.rows[0];
  }
  async ruleReview(id:string){
    if(!isUUID(id))throw new BadRequestException('Selecione uma versão.');
    const result=await this.db.query(`SELECT p.code AS pack,v.version_number AS version,v.valid_from AS "validFrom",
      v.valid_to AS "validTo",v.rules_json AS rules,v.source_references AS sources
      FROM engine.rule_versions v JOIN engine.rule_packs p ON p.id=v.rule_pack_id AND p.tenant_id=v.tenant_id
      WHERE v.tenant_id=$1 AND v.id=$2 AND v.status IN ('draft','in_review','approved')`,[this.tenant(),id]);
    if(!result.rowCount)throw new NotFoundException('Versão pendente não encontrada.');
    const version=requiredRow(result);
    return {...version,warnings:simplesWarnings(version.rules)};
  }
  async draftCatalog(userId:string,body:unknown){
    const parsed=catalogDraft.safeParse(body);
    if(!parsed.success)throw new BadRequestException('Confira empresa, competência, produtos, códigos e fontes.');
    const {establishmentId,competence,baseVersion,pack,products}=parsed.data;
    await this.openBooks(establishmentId,competence);
    const settings=await this.db.query(`SELECT d.preferences FROM engine.calculation_defaults d
      JOIN core.establishments e ON e.id=d.establishment_id AND e.tenant_id=d.tenant_id AND e.status='active'
      WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND NOT EXISTS(SELECT 1 FROM tax.period_closures c
        WHERE c.tenant_id=d.tenant_id AND c.establishment_id=d.establishment_id AND c.competence=$3)`,
      [this.tenant(),establishmentId,competence]);
    const prefs=settings.rows[0]?.preferences;
    if(!prefs||prefs.fiscalPack!==pack)throw new ConflictException('Confira a empresa, o período aberto e o pacote fiscal configurado.');
    const version=await this.activeRule({departmentCode:'FISCAL',rulePackCode:pack,competence,regimeCode:prefs.regimeCode,
      jurisdictionType:prefs.jurisdictionType,jurisdictionCode:prefs.jurisdictionCode});
    const validFrom=competence+'-01';
    if(version.status!=='active'||version.versionNumber!==baseVersion||validFrom<=version.validFrom)
      throw new ConflictException('Escolha um mês aberto posterior ao início da versão ativa e atualize o catálogo.');
    await this.db.query('SELECT id FROM engine.rule_packs WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[this.tenant(),version.rulePackId]);
    const numbers=await this.db.query(`SELECT max(version_number)+1 AS next,
      bool_or(status IN ('draft','in_review','approved')) AS pending FROM engine.rule_versions
      WHERE tenant_id=$1 AND rule_pack_id=$2`,[this.tenant(),version.rulePackId]);
    if(requiredRow(numbers).pending)throw new ConflictException('O pacote já tem uma versão em preparação. Confira em Pacotes de regras.');
    await checkOfficialProducts(validFrom,products);
    const rules=structuredClone(version.rulesJson) as FiscalRulePack;
    const refs=[...version.sources as {url:string;title:string;checkedAt:string}[]];
    for(const {rule,...entry} of products){
      const target=rules.rules.find(r=>r.code===rule);
      if(!target?.match?.operation||!entry.match.ncm||(target.taxCode==='IS'&&entry.match.taxClass))throw new BadRequestException('Escolha uma regra de operação e uma NCM.');
      const values=Array.isArray(target.classifications)?target.classifications:[];
      if(values.some(v=>v.establishmentId===establishmentId&&v.description.toLowerCase()===entry.description.toLowerCase()))
        throw new ConflictException('Descrição repetida na mesma regra e empresa.');
      if(!refs.some(s=>s.url===entry.sourceUrl)){
        refs.push({url:entry.sourceUrl,title:entry.legalBasis,checkedAt:new Date().toISOString().slice(0,10)});
      }
      target.classifications=[...values,{...entry,establishmentId}];
    }
    try{classificationRules(rules,refs);}catch(e){throw new BadRequestException((e as Error).message);}
    return this.createRuleVersion(userId,version.rulePackId,{versionNumber:requiredRow(numbers).next,
      validFrom,validTo:version.validTo,rules,sourceReferences:refs});
  }
  async createRuleVersion(userId:string,packId:string,input:{versionNumber:number;validFrom:string;validTo?:string|null;rules:unknown;sourceReferences?:unknown[]}){
    if(!Number.isSafeInteger(input.versionNumber)||input.versionNumber<1)throw new BadRequestException('versionNumber must be a positive integer.');
    if(!this.validDate(input.validFrom)|| (input.validTo && !this.validDate(input.validTo)))throw new BadRequestException('Rule validity dates must be real calendar dates in YYYY-MM-DD format.');
    if(input.validTo&&input.validTo<input.validFrom)throw new BadRequestException('validTo cannot be earlier than validFrom.');
    if(!input.rules||typeof input.rules!=='object'||Array.isArray(input.rules))throw new BadRequestException('rules must be a JSON object.');
    if(!Array.isArray(input.sourceReferences)||input.sourceReferences.length===0)throw new BadRequestException('At least one official or authoritative source reference is required for every rule version.');
    for(const source of input.sourceReferences as Array<Record<string,unknown>>){if(typeof source.title!=='string'||typeof source.url!=='string'||!/^https:\/\//.test(source.url)||typeof source.checkedAt!=='string'||!this.validDate(source.checkedAt))throw new BadRequestException('Each rule source requires title, HTTPS url and checkedAt date.');}
    const ruleObject=input.rules as Record<string,unknown>;if(ruleObject.schemaVersion!==1)throw new BadRequestException('Rule pack must declare schemaVersion: 1.');
    const pack=await this.db.query(`SELECT id,department_code FROM engine.rule_packs WHERE tenant_id=$1 AND id=$2`,[this.tenant(),packId]);if(!pack.rowCount)throw new NotFoundException('Rule pack not found.');
    const r=await this.db.query(`INSERT INTO engine.rule_versions(tenant_id,rule_pack_id,version_number,valid_from,valid_to,rules_json,source_references,created_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) RETURNING id,version_number AS "versionNumber",valid_from AS "validFrom",valid_to AS "validTo",status`,[this.tenant(),packId,input.versionNumber,input.validFrom,input.validTo??null,JSON.stringify(input.rules),JSON.stringify(input.sourceReferences??[]),userId]);
    await this.audit('engine.rule_version.created','rule_version',requiredRow(r).id,{packId,versionNumber:input.versionNumber});return r.rows[0];
  }
  async approveRuleVersion(userId:string,versionId:string){
    const v=await this.db.query(`SELECT rv.id,rv.created_by AS "createdBy",rv.status,rv.source_references AS "sourceReferences",rv.rules_json AS "rulesJson",p.department_code AS "departmentCode" FROM engine.rule_versions rv JOIN engine.rule_packs p ON p.tenant_id=rv.tenant_id AND p.id=rv.rule_pack_id WHERE rv.tenant_id=$1 AND rv.id=$2 FOR UPDATE`,[this.tenant(),versionId]);if(!v.rowCount)throw new NotFoundException('Rule version not found.');
    if(requiredRow(v).status!=='draft'&&requiredRow(v).status!=='in_review')throw new ConflictException('Only draft or in-review versions can be approved.');
    if(requiredRow(v).createdBy===userId)throw new ForbiddenException('Segregation of duties: the author cannot approve their own rule version.');
    if(!Array.isArray(requiredRow(v).sourceReferences)||requiredRow(v).sourceReferences.length===0)throw new ConflictException('Rule version cannot be approved without source references.');
    this.validateRulePack(requiredRow(v).rulesJson,requiredRow(v).departmentCode);
    if(requiredRow(v).departmentCode==='FISCAL'){
      try{classificationRules(requiredRow(v).rulesJson as FiscalRulePack,requiredRow(v).sourceReferences);}
      catch(error){throw new ConflictException((error as Error).message);}
    }
    const r=await this.db.query(`UPDATE engine.rule_versions SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_at AS "approvedAt"`,[this.tenant(),versionId,userId]);await this.audit('engine.rule_version.approved','rule_version',versionId,{});return r.rows[0];
  }
  async activateRuleVersion(userId:string,versionId:string){
    const v=await this.db.query(`SELECT rv.id,rv.rule_pack_id AS "rulePackId",rv.valid_from AS "validFrom",rv.valid_to AS "validTo",rv.status,rv.approved_by AS "approvedBy",p.department_code AS "departmentCode" FROM engine.rule_versions rv JOIN engine.rule_packs p ON p.tenant_id=rv.tenant_id AND p.id=rv.rule_pack_id WHERE rv.tenant_id=$1 AND rv.id=$2 FOR UPDATE`,[this.tenant(),versionId]);if(!v.rowCount)throw new NotFoundException('Rule version not found.');
    const row=requiredRow(v);if(row.status!=='approved'||!row.approvedBy)throw new ConflictException('Only an independently approved version can be activated.');
    if(row.approvedBy===userId)throw new ForbiddenException('The approver cannot activate their own version.');
    const active=await this.db.query(`SELECT id,valid_from AS "validFrom" FROM engine.rule_versions WHERE tenant_id=$1 AND rule_pack_id=$2 AND status='active' FOR UPDATE`,[this.tenant(),row.rulePackId]);
    if(active.rowCount){const current=requiredRow(active);if(row.validFrom<=current.validFrom)throw new ConflictException('New version must start after the currently active version.');const prior=new Date(`${row.validFrom}T00:00:00Z`);prior.setUTCDate(prior.getUTCDate()-1);await this.db.query(`UPDATE engine.rule_versions SET status='retired',valid_to=LEAST(COALESCE(valid_to,$3::date),$3::date) WHERE tenant_id=$1 AND id=$2`,[this.tenant(),current.id,prior.toISOString().slice(0,10)]);}
    const overlaps=await this.db.query(`SELECT id FROM engine.rule_versions WHERE tenant_id=$1 AND rule_pack_id=$2 AND id<>$3 AND status='retired' AND daterange(valid_from,COALESCE(valid_to,'infinity'::date),'[]') && daterange($4::date,COALESCE($5::date,'infinity'::date),'[]') LIMIT 1`,[this.tenant(),row.rulePackId,versionId,row.validFrom,row.validTo??null]);if(overlaps.rowCount)throw new ConflictException('Rule version validity overlaps an existing historical version.');
    await this.db.query(`UPDATE engine.rule_versions SET status='active',activated_by=$3,activated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),versionId,userId]);
    await this.db.query(`UPDATE engine.rule_packs SET status='active',updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),row.rulePackId]);await this.audit('engine.rule_version.activated','rule_version',versionId,{departmentCode:row.departmentCode});return {id:versionId,status:'active',validFrom:row.validFrom,validTo:row.validTo??null};
  }
  private async activeRule(input:{rulePackCode:string;departmentCode:string;competence:string;regimeCode?:string;jurisdictionType?:string;jurisdictionCode?:string}):Promise<RuleVersionRow>{
    assertValidCompetence(input.competence);const start=`${input.competence}-01`;const year=Number(input.competence.slice(0,4)),month=Number(input.competence.slice(5));const end=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
    const r=await this.db.query(`SELECT rv.id,rv.source_references AS sources,rv.rule_pack_id AS "rulePackId",p.code,p.department_code AS "departmentCode",rv.version_number AS "versionNumber",rv.rules_json AS "rulesJson",rv.valid_from AS "validFrom",rv.valid_to AS "validTo",rv.status,p.regime_code AS "regimeCode",p.jurisdiction_type AS "jurisdictionType",p.jurisdiction_code AS "jurisdictionCode" FROM engine.rule_versions rv JOIN engine.rule_packs p ON p.tenant_id=rv.tenant_id AND p.id=rv.rule_pack_id WHERE rv.tenant_id=$1 AND p.code=$2 AND p.department_code=$3 AND p.status='active' AND rv.status IN ('active','retired') AND rv.valid_from<=$4::date AND (rv.valid_to IS NULL OR rv.valid_to>=$5::date) AND (p.regime_code=$6 OR p.regime_code='GENERAL') AND (p.jurisdiction_type=$7 OR p.jurisdiction_type='NATIONAL') AND (p.jurisdiction_code=$8 OR p.jurisdiction_code IN ('BR','*')) ORDER BY (p.regime_code=$6) DESC,(p.jurisdiction_type=$7) DESC,(p.jurisdiction_code=$8) DESC,rv.version_number DESC LIMIT 1`,[this.tenant(),input.rulePackCode,input.departmentCode,start,end,input.regimeCode??'GENERAL',input.jurisdictionType??'NATIONAL',input.jurisdictionCode??'BR']);
    if(!r.rowCount)throw new ConflictException(`No approved and active ${input.departmentCode} rule version covers competence ${input.competence}, regime and jurisdiction. Calculation blocked.`);return r.rows[0] as RuleVersionRow;
  }
  private async persistExecution(userId:string,input:{departmentCode:string;engineCode:string;ruleVersionId?:string|null;workItemId?:string|null;competence?:string;payload:unknown;result:unknown;status:'calculated'|'requires_review'}){
    let workItem:any=null;
    if(input.workItemId){const task=await this.db.query(`SELECT wi.id,wi.status,wi.competence,wi.establishment_id AS "establishmentId",pd.department_code AS "departmentCode" FROM ops.work_items wi JOIN ops.process_versions pv ON pv.id=wi.process_version_id JOIN ops.process_definitions pd ON pd.id=pv.process_definition_id WHERE wi.tenant_id=$1 AND wi.id=$2 FOR UPDATE`,[this.tenant(),input.workItemId]);if(!task.rowCount)throw new NotFoundException('Linked workflow task was not found.');workItem=task.rows[0];if(workItem.departmentCode!==input.departmentCode)throw new ConflictException('Workflow task belongs to a different department.');if(!['in_progress','correction'].includes(workItem.status))throw new ConflictException('Workflow task must be in progress or correction before deterministic calculation.');if(input.competence&&workItem.competence&&workItem.competence!==input.competence)throw new ConflictException('Workflow task competence does not match calculation competence.');}
    const id=randomUUID();const inputHash=sha256(input.payload),resultHash=sha256(input.result);
    await this.db.query(`INSERT INTO engine.executions(tenant_id,id,department_code,engine_code,rule_version_id,work_item_id,competence,input_payload,result_payload,input_hash,result_hash,status,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13)`,[this.tenant(),id,input.departmentCode,input.engineCode,input.ruleVersionId??null,input.workItemId??null,input.competence??null,JSON.stringify(input.payload),JSON.stringify(input.result),inputHash,resultHash,input.status,userId]);
    if(workItem){await this.db.query(`UPDATE ops.work_items SET status='in_review',updated_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),input.workItemId]);await this.db.query(`INSERT INTO ops.work_item_status_history(tenant_id,work_item_id,old_status,new_status,changed_by,reason) VALUES($1,$2,$3,'in_review',$4,$5)`,[this.tenant(),input.workItemId,workItem.status,userId,`Deterministic engine execution ${id} completed; waiting for technical review.`]);}
    await this.audit('engine.execution.created','engine_execution',id,{departmentCode:input.departmentCode,engineCode:input.engineCode,inputHash,resultHash,workItemId:input.workItemId??null});return {executionId:id,engineCode:input.engineCode,status:input.status,inputHash,resultHash,createdAt:new Date().toISOString(),result:input.result};
  }
  async fiscalPack(input:{rulePackCode:string;competence:string;regimeCode:string;jurisdictionType:string;jurisdictionCode:string}){
    const version=await this.activeRule({...input,departmentCode:'FISCAL'});
    return {pack:version.rulesJson as FiscalRulePack,version:version.versionNumber,sources:version.sources};
  }
  productMemory(establishmentId:string){return activeDecisions(this.db,this.tenant(),establishmentId);}
  async productDecisions(userId:string,establishmentId?:string){
    if(!establishmentId||!/^[0-9a-f-]{36}$/i.test(establishmentId))throw new BadRequestException('Selecione a empresa.');
    return listDecisions(this.db,this.tenant(),establishmentId,userId);
  }
  async reviewProductDecision(userId:string,id:string,body:unknown){
    const result=await reviewDecision(this.db,this.tenant(),userId,id,body);
    await this.audit('fiscal.product_decision.'+result.status,'product_decision',id,{});
    return result;
  }
  async endProductDecision(userId:string,id:string,body:unknown){
    const result=await endDecision(this.db,this.tenant(),userId,id,body);
    await this.audit('fiscal.product_decision.revoked','product_decision',id,{});
    return result;
  }
  async siegCatalog(establishmentId:string,competence:string){
    const {rows}=await this.db.query('SELECT preferences FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2',
      [this.tenant(),establishmentId]);
    const {fiscalPack,regimeCode,jurisdictionType,jurisdictionCode}=rows[0]?.preferences??{};
    if(!fiscalPack||!regimeCode||!jurisdictionType||!jurisdictionCode)return siegClassifier();
    try{
      const {pack,version,sources}=await this.fiscalPack({rulePackCode:fiscalPack,competence,regimeCode,jurisdictionType,jurisdictionCode});
      return siegClassifier({index:await productIndex(),pack:fiscalPack,version,regime:regimeCode,rules:classificationRules(pack,sources,establishmentId),memory:await this.productMemory(establishmentId)});
    }catch(e){
      if(e instanceof ConflictException)return siegClassifier();
      throw e;
    }
  }
  private async checkSiegReview(establishmentId:string,competence:string){
    const pending=await this.db.query(`SELECT 1 FROM tax.fiscal_documents d JOIN integration.sieg_files s
      ON s.tenant_id=d.tenant_id AND s.establishment_id=d.establishment_id AND s.source_id=d.source_document_id
      WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND d.competence=$3 AND d.status='received'
        AND s.outcome='received' LIMIT 1`,[this.tenant(),establishmentId,competence]);
    if(pending.rowCount)throw new ConflictException('Há documentos do SIEG aguardando conferência nesta competência. Revise os itens antes de prosseguir.');
  }
  batchRules(pack:FiscalRulePack,taxCode:string){
      const rules=pack.rules.filter(r=>r.taxCode===taxCode);
      if(!rules.length||rules.some(r=>!r.match||r.method==='ACTUAL_PROFIT'||r.method==='PRESUMPTIVE'))
        throw new BadRequestException('O tributo exige regras de operação automáticas. Use a apuração consolidada para lucro real e presumido.');
      return rules;
  }
  // One company lock covers the source modules and the ledger, including cross-period statements.
  private async checkSiegEvents(establishmentId:string,competence:string){
    const cancelled=await this.db.query(`SELECT 1 FROM tax.fiscal_documents d
        WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND d.competence=$3 AND d.status IN ('validated','posted')
          AND integration.sieg_cancelled(d.tenant_id,d.establishment_id,d.document_key) LIMIT 1`,
      [this.tenant(),establishmentId,competence]);
    if(cancelled.rowCount)throw new ConflictException('Cancelamento recebido pelo SIEG após validação. Confira a competência antes de prosseguir.');
  }

  private async openBooks(establishmentId:string,competence:string){
    assertValidCompetence(competence);
    if(!isUUID(establishmentId))throw new BadRequestException('Selecione o estabelecimento.');
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [this.tenant()+':books:'+establishmentId.toLowerCase()]);
    const closed=await this.db.query(`SELECT 1 FROM accounting.period_closures
      WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),establishmentId,competence]);
    if(closed.rowCount)throw new ConflictException('Accounting competence is closed. A competência contábil já foi fechada.');
  }

  private async openEmployerBooks(employerId:string,competence:string){
    const result=await this.db.query(`SELECT establishment_id FROM payroll.employers WHERE tenant_id=$1 AND id=$2`,
      [this.tenant(),employerId]);
    if(!result.rowCount)throw new NotFoundException('Empregador não encontrado.');
    await this.openBooks(requiredRow(result).establishment_id,competence);
  }

  async batchHistory(establishmentId:string,competence:string,code:string){
    return (await this.db.query<{id:string;batch:string;covered:string[];items:FiscalInput['items'];status:string;version:string}>(`
      SELECT a.id,a.document_batch_id AS batch,coalesce(x.input_payload->'coveredBatchIds',jsonb_build_array(a.document_batch_id)) AS covered,
        x.input_payload->'items' AS items,a.status,x.rule_version_id AS version
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status<>'cancelled'
        AND a.document_batch_id IS NOT NULL AND x.result_payload->>'taxCode'=$4 ORDER BY x.created_at,x.id`,
      [this.tenant(),establishmentId,competence,code])).rows;
  }

  async calculateFiscal(userId:string,input:FiscalInput & {establishmentId:string;rulePackCode:string;ruleVersionId?:string;workItemId?:string;documentBatchId?:string;useBatchItems?:boolean;taxCode?:string;rbt12Cents?:string;fs12Cents?:string;sublimitStatus?:'WITHIN'|'EXCEEDED'}){
    await this.openBooks(input.establishmentId,input.competence);
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':fiscal:'+input.establishmentId.toLowerCase()]);
    assertValidCompetence(input.competence);
    const closed=await this.db.query(`SELECT id FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),input.establishmentId,input.competence]);
    if(closed.rowCount)throw new ConflictException('Fiscal competence is closed; reopen only through a controlled correction workflow.');
    await this.checkSiegReview(input.establishmentId,input.competence);
    await this.checkSiegEvents(input.establishmentId,input.competence);
    if(input.documentBatchId){const batch=await this.db.query(`SELECT id,status FROM tax.fiscal_document_batches WHERE tenant_id=$1 AND id=$2 AND establishment_id=$3 AND competence=$4`,[this.tenant(),input.documentBatchId,input.establishmentId,input.competence]);if(!batch.rowCount||!['validated','partially_rejected'].includes(requiredRow(batch).status))throw new ConflictException('Conclua a revisão do lote e confira a empresa e a competência antes de apurar.');}
    const version=input.ruleVersionId?await this.getRuleVersion(input.ruleVersionId,'FISCAL',input.competence,input.regimeCode,input.jurisdiction.type,input.jurisdiction.code):await this.activeRule({rulePackCode:input.rulePackCode,departmentCode:'FISCAL',competence:input.competence,regimeCode:input.regimeCode,jurisdictionType:input.jurisdiction.type,jurisdictionCode:input.jurisdiction.code});
    let pack=version.rulesJson as FiscalRulePack;
    let coveredBatchIds:string[]=[];
    let prior:FiscalInput['items']=[];
    let roundingScope:'PERIOD'|'BATCH'|undefined;
    if(input.documentBatchId&&!input.useBatchItems)
      throw new BadRequestException('Para vincular um lote, use Apurar tributo pelo lote validado. Os itens devem vir do GED.');
    if(input.useBatchItems){
      if(input.useBatchItems!==true||!input.documentBatchId||!input.taxCode?.trim()||input.items?.length)
        throw new BadRequestException('Escolha um lote e um tributo sem preencher itens manuais.');
      const rules=this.batchRules(pack,input.taxCode);
      roundingScope=batchRounding(rules);
      const history=await this.batchHistory(input.establishmentId,input.competence,input.taxCode);
      const selected=input.documentBatchId.toLowerCase();
      const duplicate=history.find(h=>h.covered.includes(selected));
      if(duplicate)throw new ConflictException('Lote já apurado para este tributo. Consulte a apuração '+duplicate.id+'.');
      coveredBatchIds=[selected];
      if(roundingScope==='PERIOD'){
        if(history.some(h=>h.status==='requires_review'||h.version!==version.id))
          throw new ConflictException('Revise a apuração anterior e use a mesma versão do pacote para consolidar o mês.');
        prior=history.flatMap(h=>h.items);
        const pending=await this.db.query<{id:string}>(`SELECT id FROM tax.fiscal_document_batches
          WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status IN ('validated','partially_rejected')
            AND NOT (id=ANY($4::uuid[])) ORDER BY id`,
          [this.tenant(),input.establishmentId,input.competence,history.flatMap(h=>h.covered)]);
        coveredBatchIds=pending.rows.map(b=>b.id);
        if(!coveredBatchIds.includes(selected))throw new ConflictException('O lote não está disponível para consolidação.');
      }
      const docs=await this.db.query<BatchDocument&{synced:boolean}>(`SELECT d.id,d.status,d.gross_amount_cents::text AS gross,d.normalized_payload AS payload,d.issued_at::date::text AS issued,
          EXISTS(SELECT 1 FROM integration.sieg_files s WHERE s.tenant_id=d.tenant_id AND s.establishment_id=d.establishment_id
            AND s.source_id=d.source_document_id AND s.document_key=d.document_key AND s.outcome='received') AS synced
        FROM tax.fiscal_documents d JOIN docs.documents g ON g.tenant_id=d.tenant_id AND g.id=d.source_document_id
        WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND d.batch_id=ANY($3::uuid[]) AND d.competence=$4 AND d.status='validated'
        AND g.status='active' AND g.scan_status='clean' AND lower(g.sha256)=lower(d.content_hash)
        AND NOT integration.sieg_cancelled(d.tenant_id,d.establishment_id,d.document_key)
        ORDER BY d.batch_id,d.document_key,d.id FOR SHARE OF g,d`,[this.tenant(),input.establishmentId,coveredBatchIds,input.competence]);
      const count=await this.db.query("SELECT sum(received_count-rejected_count)::int AS n FROM tax.fiscal_document_batches WHERE tenant_id=$1 AND id=ANY($2::uuid[])",[this.tenant(),coveredBatchIds]);
      if(docs.rowCount!==requiredRow(count).n)throw new ConflictException('Confira os documentos ativos, verificados e com o mesmo hash do GED.');
      const synced=docs.rows.filter(d=>d.synced);
      if(synced.length){
        const settings=await this.db.query('SELECT preferences FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2',
          [this.tenant(),input.establishmentId]);
        const prefs=settings.rows[0]?.preferences;
        if(prefs?.fiscalPack!==version.code||prefs?.regimeCode!==input.regimeCode||
          prefs?.jurisdictionType!==input.jurisdiction.type||prefs?.jurisdictionCode!==input.jurisdiction.code||
          synced.some(d=>!currentReview((d.payload.siegReview as {analysis?:Analysis})?.analysis,version.code,version.versionNumber,input.regimeCode)))
          throw new ConflictException('O pacote fiscal ou o regime mudou. Confira a empresa e revise novamente os itens do SIEG.');
      }
      try { input={...input,items:batchItems(docs.rows,input,{pack,regime:input.regimeCode})}; }
      catch(error){throw new BadRequestException((error as Error).message);}
      pack={...pack,rules};
    }
    if(input.useBatchItems&&!input.items.length)throw new BadRequestException('Nenhum item deste lote corresponde ao tributo selecionado.');
    let result;
    try { result=calculateFiscal(input,pack,prior); }
    catch(error) { throw new BadRequestException(error instanceof Error?error.message:'Invalid fiscal data.'); }
    if(result.taxCode&&['IS','IBS','CBS'].includes(result.taxCode.trim().toUpperCase())){
      const settings=await this.db.query<{regime:string}>(`SELECT preferences->>'regimeCode' AS regime
        FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2`,[this.tenant(),input.establishmentId]);
      const regime=settings.rows[0]?.regime;
      const issue=transitionIssue(input.competence,regime??input.regimeCode,result.taxCode)||
        transitionIssue(input.competence,input.regimeCode,result.taxCode);
      if(issue)throw new ConflictException(issue);
      if(regime&&regime!==input.regimeCode)throw new ConflictException('Regime diferente do configurado para a empresa.');
    }
    // A manual line ID identifies the source operation, independent of amount or submission order.
    const origins=input.items.map(i=>typeof i.lineId==='string'?i.lineId.trim().toUpperCase():'');
    if(origins.some(id=>!id)||new Set(origins).size!==origins.length)
      throw new BadRequestException('Informe uma identificação de origem única por operação.');
    const earlier=await this.db.query<{id:string;status:string}>(`
      SELECT a.id,a.status FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3
        AND (x.result_payload->>'taxCode') IS NOT DISTINCT FROM $4::text
        AND a.jurisdiction_type=$5 AND a.jurisdiction_code=$6
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(x.input_payload->'items') i
          WHERE upper(btrim(i->>'lineId'))=ANY($7::text[]))
      ORDER BY (a.status='cancelled'),x.created_at DESC,a.id`,
      [this.tenant(),input.establishmentId,input.competence,result.taxCode,input.jurisdiction.type,input.jurisdiction.code,origins]);
    const previous=earlier.rows[0];
    if(previous && previous.status!=='cancelled')
      throw new ConflictException('Operação já apurada. Confira a apuração '+previous.id+' antes de reenviar.');
    const payload={...input,coveredBatchIds,roundingScope,replacesAssessmentId:previous?.id??null};
    const saved=await this.persistExecution(userId,{departmentCode:'FISCAL',engineCode:'ORBE-FISCAL-1',ruleVersionId:version.id,workItemId:input.workItemId,competence:input.competence,payload,result,status:'requires_review'});
    await this.db.query(`INSERT INTO tax.assessments(tenant_id,execution_id,establishment_id,competence,regime_code,jurisdiction_type,jurisdiction_code,total_tax_cents,status,document_batch_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'requires_review',$9)`,[this.tenant(),saved.executionId,input.establishmentId,input.competence,input.regimeCode,input.jurisdiction.type,input.jurisdiction.code,BigInt(result.totalTaxCents).toString(),input.documentBatchId??null]);return {...saved,ruleVersion:{id:version.id,code:version.code,versionNumber:version.versionNumber,validFrom:version.validFrom,validTo:version.validTo}};
  }
  // A posting can also affect a later balance sheet or cumulative statement.
  private async checkStatementPeriods(establishmentId:string,competence:string,accounts:string[]){
    const impact=await this.db.query(`SELECT pc.competence FROM accounting.period_closures pc
      JOIN engine.executions x ON x.tenant_id=pc.tenant_id AND x.competence=pc.competence
        AND lower(x.input_payload->>'establishmentId')=pc.establishment_id::text
      WHERE pc.tenant_id=$1 AND pc.establishment_id=$2 AND pc.competence>$3
        AND x.department_code='ACCOUNTING' AND x.status='approved' AND x.result_payload ? 'statementType'
        AND coalesce(nullif(x.input_payload->>'periodStart','INCEPTION'),'0000-01')<=$3
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(x.input_payload->'mapping') m
                    WHERE m->>'lineType'='DETAIL' AND m->'accountCodes' ?| $4::text[])
        AND NOT EXISTS (SELECT 1 FROM engine.executions newer WHERE newer.tenant_id=x.tenant_id
          AND newer.department_code='ACCOUNTING' AND newer.status='approved' AND newer.competence=x.competence
          AND newer.result_payload->'replacesExecutionIds' ? x.id::text)
      ORDER BY pc.competence LIMIT 1`,[this.tenant(),establishmentId,competence,accounts]);
    if(impact.rowCount)throw new ConflictException('O lançamento afetaria uma demonstração já fechada em '+requiredRow(impact).competence+'.');
  }
  async validateJournal(userId:string,input:{competence:string;entryDate:string;description:string;establishmentId:string;lines:Array<{accountCode:string;description?:string;debitCents:string|number;creditCents:string|number;documentReference?:string}>;workItemId?:string}){
    await this.openBooks(input.establishmentId,input.competence);
    if(!this.validDate(input.entryDate)||input.entryDate.slice(0,7)!==input.competence)
      throw new BadRequestException('Journal entry date must belong to the supplied competence.');
    const result=validateJournalEntry(input);
    const establishment=await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.establishmentId]);if(!establishment.rowCount)throw new NotFoundException('Active establishment not found.');
    const accounts=[...new Set(input.lines.map(x=>x.accountCode))];
    await this.checkStatementPeriods(input.establishmentId,input.competence,accounts);
    const found=await this.db.query(`SELECT account_code FROM accounting.chart_of_accounts WHERE tenant_id=$1 AND active=true AND account_code=ANY($2::text[])`,[this.tenant(),accounts]);if(found.rowCount!==accounts.length)throw new ConflictException('One or more accounts are missing or inactive in the tenant chart of accounts.');
    const saved=await this.persistExecution(userId,{departmentCode:'ACCOUNTING',engineCode:'ORBE-ACCOUNTING-1',workItemId:input.workItemId,competence:input.competence,payload:input,result,status:'requires_review'});
    const entryNumber=`JE-${input.competence.replace('-','')}-${randomUUID().slice(0,8).toUpperCase()}`;const header=await this.db.query(`INSERT INTO accounting.journal_entries(tenant_id,entry_number,entry_date,establishment_id,competence,description,source_type,execution_id,status,total_debits_cents,total_credits_cents,created_by) VALUES($1,$2,$3,$4,$5,$6,'engine',$7,'validated',$8,$9,$10) RETURNING id,entry_number AS "entryNumber",status`,[this.tenant(),entryNumber,input.entryDate,input.establishmentId,input.competence,input.description,saved.executionId,result.totalDebitsCents,result.totalCreditsCents,userId]);
    for(const [i,line] of input.lines.entries()){await this.db.query(`INSERT INTO accounting.journal_lines(tenant_id,journal_entry_id,line_number,account_code,description,debit_cents,credit_cents,document_reference) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[this.tenant(),requiredRow(header).id,i+1,line.accountCode,line.description??null,line.debitCents,line.creditCents,line.documentReference??null]);}
    return {...saved,journalEntry:requiredRow(header),postingAllowed:false};
  }
  async listTaxAssessments(limit=50){const r=await this.db.query(`SELECT a.id,a.establishment_id AS "establishmentId",a.competence,a.regime_code AS "regimeCode",a.jurisdiction_type AS "jurisdictionType",a.jurisdiction_code AS "jurisdictionCode",a.total_tax_cents AS "totalTaxCents",COALESCE((e.result_payload->>'totalCreditsCents')::bigint,0)::text AS "totalCreditsCents",COALESCE(e.result_payload->>'netTaxCents',a.total_tax_cents::text) AS "netTaxCents",a.document_batch_id AS "documentBatchId",a.status,a.created_at AS "createdAt" FROM tax.assessments a JOIN engine.executions e ON e.tenant_id=a.tenant_id AND e.id=a.execution_id WHERE a.tenant_id=$1 ORDER BY a.created_at DESC LIMIT $2`,[this.tenant(),Math.min(Math.max(limit,1),200)]);return r.rows;}
  async reconcilePayrollRun(id:string,input:PayrollComparison){
    const rows=await this.db.query(`SELECT i.result_payload AS item FROM payroll.runs r JOIN payroll.run_items i
      ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
      WHERE r.tenant_id=$1 AND r.id=$2 AND r.competence=$3 AND r.status='closed'`,[this.tenant(),id,input.competence]);
    if(!rows.rowCount)throw new ConflictException('Informe uma folha fechada na competência selecionada.');
    let result;
    try { result=reconcileRun(rows.rows.map(r=>r.item),input); }
    catch(error){throw new BadRequestException((error as Error).message);}
    await this.audit('payroll.run.reconciled','payroll_run',id,{competence:input.competence,matched:result.matched});
    return {runId:id,competence:input.competence,...result};
  }
  async listPayrollRuns(employerId?:string){const r=await this.db.query(`SELECT id,employer_id AS "employerId",competence,run_type AS "runType",status,total_gross_cents AS "totalGrossCents",total_deductions_cents AS "totalDeductionsCents",total_net_cents AS "totalNetCents",created_at AS "createdAt" FROM payroll.runs WHERE tenant_id=$1 AND ($2::uuid IS NULL OR employer_id=$2) ORDER BY competence DESC,created_at DESC LIMIT 200`,[this.tenant(),employerId??null]);return r.rows;}
  async getPayrollRunDetails(id:string){const run=await this.db.query(`SELECT id,employer_id AS "employerId",competence,run_type AS "runType",status,total_gross_cents AS "totalGrossCents",total_deductions_cents AS "totalDeductionsCents",total_net_cents AS "totalNetCents",created_at AS "createdAt" FROM payroll.runs WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id]);if(!run.rowCount)throw new NotFoundException('Payroll run not found.');const items=await this.db.query(`SELECT employee_id AS "employeeId",result_payload AS result,gross_cents AS "grossCents",deductions_cents AS "deductionsCents",net_cents AS "netCents" FROM payroll.run_items WHERE tenant_id=$1 AND payroll_run_id=$2 ORDER BY employee_id`,[this.tenant(),id]);return {...run.rows[0],items:items.rows};}
  async listCorporateCases(limit=50){const r=await this.db.query(`SELECT id,establishment_id AS "establishmentId",case_code AS "caseCode",case_type AS "caseType",opened_at AS "openedAt",status,checklist_payload AS checklist,external_protocol AS "externalProtocol",created_at AS "createdAt" FROM corporate.cases WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT $2`,[this.tenant(),Math.min(Math.max(limit,1),200)]);return r.rows;}
  async approveTaxAssessment(userId:string,id:string){
    const scope=await this.db.query('SELECT establishment_id,competence FROM tax.assessments WHERE tenant_id=$1 AND id=$2',[this.tenant(),id]);
    if(!scope.rowCount)throw new NotFoundException('Apuração não encontrada.');
    await this.openBooks(requiredRow(scope).establishment_id,requiredRow(scope).competence);
    await this.checkSiegReview(requiredRow(scope).establishment_id,requiredRow(scope).competence);
    await this.checkSiegEvents(requiredRow(scope).establishment_id,requiredRow(scope).competence);
    const r=await this.db.query(`SELECT a.id,a.status,e.created_by AS "createdBy" FROM tax.assessments a JOIN engine.executions e ON e.tenant_id=a.tenant_id AND e.id=a.execution_id WHERE a.tenant_id=$1 AND a.id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Tax assessment not found.');if(requiredRow(r).status!=='requires_review')throw new ConflictException('Only assessments pending technical review can be approved.');if(requiredRow(r).createdBy===userId)throw new ForbiddenException('The preparer cannot approve their own tax assessment.');await this.db.query(`UPDATE tax.assessments SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id,userId]);await this.db.query(`UPDATE engine.executions SET status='approved' WHERE tenant_id=$1 AND id=(SELECT execution_id FROM tax.assessments WHERE tenant_id=$1 AND id=$2)`,[this.tenant(),id]);await this.audit('tax.assessment.approved','tax_assessment',id,{});return {id,status:'approved'};}
  async approvePayrollRun(userId:string,id:string){const r=await this.db.query(`SELECT pr.id,pr.status,e.created_by AS "createdBy",
    EXISTS(SELECT 1 FROM payroll.run_items i WHERE i.tenant_id=pr.tenant_id AND i.payroll_run_id=pr.id AND
      pr.run_type IN ('THIRTEENTH','VACATION','TERMINATION','PRO_LABORE')
      AND (i.result_payload->>'taxCalculationPending' IS DISTINCT FROM 'false'
        OR (pr.run_type='VACATION' AND coalesce(jsonb_array_length(i.result_payload->'leavePeriodIds'),0)=0))) AS pending
    FROM payroll.runs pr JOIN engine.executions e ON e.tenant_id=pr.tenant_id AND e.id=pr.execution_id WHERE pr.tenant_id=$1 AND pr.id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Payroll run not found.');if(requiredRow(r).pending)throw new ConflictException('Prévia sem cálculo líquido ou férias sem concessão. Revise antes de aprovar.');if(requiredRow(r).status!=='requires_review')throw new ConflictException('Only payroll runs pending review can be approved.');if(requiredRow(r).createdBy===userId)throw new ForbiddenException('The preparer cannot approve their own payroll run.');await this.db.query(`UPDATE payroll.runs SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id,userId]);await this.db.query(`UPDATE engine.executions SET status='approved' WHERE tenant_id=$1 AND id=(SELECT execution_id FROM payroll.runs WHERE tenant_id=$1 AND id=$2)`,[this.tenant(),id]);await this.audit('payroll.run.approved','payroll_run',id,{});return {id,status:'approved'};}
  async rejectPendingCalculation(userId:string,id:string,type:'FISCAL'|'PAYROLL',reason:string){
    if(typeof reason!=='string'||!reason.trim()||reason.length>1500)throw new BadRequestException('Informe o motivo da devolução para correção.');
    const payroll=type==='PAYROLL';
    const source=payroll?'payroll.runs':'tax.assessments';
    const owner=payroll?'employer_id':'establishment_id';
    const linked=await this.db.query(`SELECT ${owner} AS owner FROM ${source} WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id]);
    if(!linked.rowCount)throw new NotFoundException('Cálculo não encontrado.');
    const key=this.tenant()+':'+type.toLowerCase()+':'+requiredRow(linked).owner;
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[key]);
    const rows=await this.db.query(`SELECT s.status,x.id,x.work_item_id,x.created_by,x.status AS execution_status
      FROM ${source} s JOIN engine.executions x ON x.tenant_id=s.tenant_id AND x.id=s.execution_id
      WHERE s.tenant_id=$1 AND s.id=$2 AND x.department_code=$3 FOR UPDATE OF s,x`,[this.tenant(),id,type]);
    const row=requiredRow(rows);
    if(row.status!=='requires_review'||row.execution_status!=='requires_review')
      throw new ConflictException('Somente cálculos aguardando revisão podem voltar para correção.');
    if(row.created_by===userId)throw new ForbiddenException('A revisão exige outro responsável.');
    await this.db.query(`UPDATE ${source} SET status='cancelled' WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id]);
    await this.db.query("UPDATE engine.executions SET status='rejected' WHERE tenant_id=$1 AND id=$2",[this.tenant(),row.id]);
    if(payroll)await this.db.query(`UPDATE payroll.time_entries SET status='approved',payroll_run_id=NULL
      WHERE tenant_id=$1 AND payroll_run_id=$2 AND status='processed'`,[this.tenant(),id]);
    if(row.work_item_id){
      const updated=await this.db.query(`UPDATE ops.work_items SET status='correction',updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND status='in_review'`,[this.tenant(),row.work_item_id]);
      if(!updated.rowCount)throw new ConflictException('A tarefa vinculada já saiu da etapa de revisão.');
      await this.db.query(`INSERT INTO ops.work_item_status_history(tenant_id,work_item_id,old_status,new_status,changed_by,reason)
        VALUES($1,$2,'in_review','correction',$3,$4)`,[this.tenant(),row.work_item_id,userId,reason.trim()]);
    }
    await this.audit('engine.execution.rejected','engine_execution',row.id,{sourceId:id,type,reason:reason.trim()});
    return {id,status:'cancelled',executionId:row.id,workItemId:row.work_item_id};
  }
  async closePayrollRun(userId:string,id:string,termination=false){
    const source=await this.db.query(`SELECT employer_id FROM payroll.runs WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id]);
    if(!source.rowCount)throw new NotFoundException('Payroll run not found.');
    const employer=requiredRow(source).employer_id;
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':payroll:'+employer]);
    const r=await this.db.query(`SELECT id,status,run_type,competence,approved_by AS "approvedBy"
      FROM payroll.runs WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);
    const run=requiredRow(r);
    if(run.status!=='approved')throw new ConflictException('Only an approved payroll run can be closed.');
    if(run.approvedBy===userId)throw new ForbiddenException('The approver cannot close the same payroll run.');
    if((run.run_type==='TERMINATION')!==termination)
      throw new ConflictException('Para desligar o colaborador use o fechamento específico de rescisão. Confira a modalidade da folha.');
    if(run.run_type==='VACATION'){
      const unlinked=await this.db.query(`SELECT 1 FROM payroll.run_items i WHERE i.tenant_id=$1 AND i.payroll_run_id=$2
        AND coalesce(jsonb_array_length(i.result_payload->'leavePeriodIds'),0)=0 LIMIT 1`,[this.tenant(),id]);
      if(unlinked.rowCount) throw new ConflictException('Férias sem concessão aprovada não podem ser fechadas.');
    }
    let terminated=0;
    if(termination){
      const items=await this.db.query(`SELECT e.id,e.status,e.admission_date::text AS admission,i.result_payload->>'terminationDate' AS ending
          FROM payroll.run_items i JOIN payroll.employees e ON e.tenant_id=i.tenant_id AND e.id=i.employee_id
          WHERE i.tenant_id=$1 AND i.payroll_run_id=$2 AND e.employer_id=$3 ORDER BY e.id FOR UPDATE OF e`,[this.tenant(),id,employer]);
      if(!items.rows.length||items.rows.some(row=>!row.ending||!this.validDate(row.ending)||row.ending.slice(0,7)!==run.competence||
          row.ending<row.admission||!['active','leave'].includes(row.status)))
        throw new ConflictException('Verifique os vínculos e as datas de desligamento antes de fechar.');
      for(const row of items.rows){
        await this.db.query("UPDATE payroll.employees SET status='terminated',termination_date=$3 WHERE tenant_id=$1 AND id=$2",
          [this.tenant(),row.id,row.ending]);
        await this.audit('payroll.employee.terminated','payroll_employee',row.id,{runId:id,terminationDate:row.ending});
        terminated++;
      }
    }
    await this.db.query("UPDATE payroll.runs SET status='closed',closed_at=now() WHERE tenant_id=$1 AND id=$2",[this.tenant(),id]);
    await this.audit('payroll.run.closed','payroll_run',id,{terminated});
    return {id,status:'closed',terminated};
  }
  async compareClosedPeriod(input:{establishmentId:string;competence:string;reference:unknown}){
    const {establishmentId,competence}=input;
    const args=[this.tenant(),establishmentId,competence];
    const closed=await this.db.query(`SELECT 1 FROM accounting.period_closures a
      JOIN tax.period_closures t USING (tenant_id,establishment_id,competence)
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3
        AND NOT EXISTS(SELECT 1 FROM payroll.employers p WHERE p.tenant_id=$1 AND p.establishment_id=$2
          AND (p.status='active' OR EXISTS(SELECT 1 FROM payroll.runs r WHERE r.tenant_id=p.tenant_id AND r.employer_id=p.id AND r.competence=$3))
          AND NOT EXISTS(SELECT 1 FROM payroll.period_closures c WHERE c.tenant_id=p.tenant_id AND c.employer_id=p.id AND c.competence=$3))`,args);
    if(!closed.rowCount)throw new ConflictException('Conclua os fechamentos contábil, fiscal e dos empregadores da competência.');
    const accounts=await this.db.query<Snapshot['accounts'][number]>(`SELECT l.account_code AS "accountCode",sum(l.debit_cents)::text AS "debitCents",sum(l.credit_cents)::text AS "creditCents"
      FROM accounting.journal_lines l JOIN accounting.journal_entries e ON e.tenant_id=l.tenant_id AND e.id=l.journal_entry_id
      WHERE e.tenant_id=$1 AND e.establishment_id=$2 AND e.competence=$3 AND e.status='posted' GROUP BY 1 ORDER BY 1`,args);
    const taxes=await this.db.query<Snapshot['taxes'][number]>(`SELECT coalesce(x.result_payload->>'taxCode','SEM_CODIGO') AS "taxCode",sum(a.total_tax_cents)::text AS "taxCents",
      sum(coalesce((x.result_payload->>'totalCreditsCents')::numeric,0))::text AS "creditsCents"
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status='approved' GROUP BY 1 ORDER BY 1`,args);
    const payroll=await this.db.query<Snapshot['payroll'][number] & {missing:number;incomplete:boolean}>(`SELECT p.payroll_code AS "employerCode",r.run_type AS "runType",
      sum(r.total_gross_cents)::text AS "grossCents",sum(r.total_deductions_cents)::text AS "deductionsCents",sum(r.total_net_cents)::text AS "netCents",
      sum((x.result_payload->>'totalEmployerChargesCents')::numeric)::text AS "chargesCents",
      sum(detail.inss)::text AS "inssCents",sum(detail.irrf)::text AS "irrfCents",sum(detail.fgts)::text AS "fgtsCents",
      bool_or(detail.missing) AS incomplete,
      count(*) FILTER (WHERE x.result_payload->>'totalEmployerChargesCents' IS NULL)::int AS missing
      FROM payroll.runs r JOIN payroll.employers p ON p.tenant_id=r.tenant_id AND p.id=r.employer_id
      JOIN engine.executions x ON x.tenant_id=r.tenant_id AND x.id=r.execution_id
      CROSS JOIN LATERAL (
        SELECT sum((i.result_payload->>'socialSecurityCents')::numeric) AS inss,
          sum((i.result_payload->>'incomeTaxCents')::numeric) AS irrf,
          sum((i.result_payload->>'fgtsEmployerChargeCents')::numeric) AS fgts,
          count(*)=0 OR bool_or(i.result_payload->>'socialSecurityCents' IS NULL OR
            i.result_payload->>'incomeTaxCents' IS NULL OR i.result_payload->>'fgtsEmployerChargeCents' IS NULL) AS missing
        FROM payroll.run_items i WHERE i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
      ) detail
      WHERE p.tenant_id=$1 AND p.establishment_id=$2 AND r.competence=$3 AND r.status='closed' GROUP BY 1,2 ORDER BY 1,2`,args);
    if(payroll.rows.some(r=>r.missing))throw new ConflictException('Há folhas antigas sem apuração de encargos.');
    let result;
    const payRows=payroll.rows.map(({incomplete,missing,inssCents,irrfCents,fgtsCents,...row})=>
      incomplete?row:{...row,inssCents,irrfCents,fgtsCents});
    try { result=comparePeriod({schemaVersion:1,establishmentId,competence,accounts:accounts.rows,taxes:taxes.rows,payroll:payRows},input.reference); }
    catch(error){throw new BadRequestException((error as Error).message);}
    await this.audit('accounting.period.compared','establishment',establishmentId,{competence,checked:result.checked,differences:result.differences.length});
    return result;
  }
  async buildTrialBalance(input:{establishmentId:string;competence:string}){
    assertValidCompetence(input.competence);
    const rows=await this.db.query<TrialBalanceLine & {currentPeriod:boolean}>(`SELECT l.account_code AS "accountCode",
        c.normal_side AS "normalSide",e.competence=$3 AS "currentPeriod",
        sum(l.debit_cents)::text AS "debitCents",sum(l.credit_cents)::text AS "creditCents"
      FROM accounting.journal_lines l
      JOIN accounting.journal_entries e ON e.tenant_id=l.tenant_id AND e.id=l.journal_entry_id
      JOIN accounting.chart_of_accounts c ON c.tenant_id=l.tenant_id AND c.account_code=l.account_code
      WHERE l.tenant_id=$1 AND e.establishment_id=$2 AND e.competence<=$3 AND e.status='posted'
      GROUP BY 1,2,3 ORDER BY 1`,[this.tenant(),input.establishmentId,input.competence]);
    const closing=calculateTrialBalance(rows.rows);
    const monthly=calculateTrialBalance(rows.rows.filter(r=>r.currentPeriod));
    const byAccount=new Map(monthly.accounts.map(a=>[a.accountCode,a]));
    const accounts=closing.accounts.map(a=>{
      const movement=byAccount.get(a.accountCode);
      return {...a,openingBalanceCents:String(BigInt(a.balanceCents)-BigInt(movement?.balanceCents??0)),
        debitCents:movement?.debitCents??'0',creditCents:movement?.creditCents??'0'};
    });
    if(!monthly.balanced||!closing.balanced)throw new ConflictException('Há diferença entre débitos e créditos no movimento ou no saldo acumulado.');
    return {...monthly,accounts,competence:input.competence,cumulativeDebitsCents:closing.totalDebitsCents,
      cumulativeCreditsCents:closing.totalCreditsCents};
  }
  async approveJournal(userId:string,id:string){
    const r=await this.db.query(`SELECT id,execution_id AS "executionId",created_by AS "createdBy",status,total_debits_cents AS "debits",total_credits_cents AS "credits" FROM accounting.journal_entries WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);
    if(!r.rowCount)throw new NotFoundException('Journal entry not found.');const row=requiredRow(r);if(row.status!=='validated'||row.debits!==row.credits)throw new ConflictException('Only balanced validated journal entries can be approved.');if(row.createdBy===userId)throw new ForbiddenException('Segregation of duties: the preparer cannot approve their own journal entry.');
    const updated=await this.db.query(`UPDATE accounting.journal_entries SET status='approved',approved_by=$3 WHERE tenant_id=$1 AND id=$2 RETURNING id,entry_number AS "entryNumber",status,approved_by AS "approvedBy"`,[this.tenant(),id,userId]);
    await this.db.query(`UPDATE engine.executions SET status='approved' WHERE tenant_id=$1 AND id=$2`,[this.tenant(),row.executionId]);await this.audit('accounting.journal.approved','journal_entry',id,{});return updated.rows[0];
  }
  async postJournal(userId:string,id:string){
    const scope=await this.db.query('SELECT establishment_id,competence FROM accounting.journal_entries WHERE tenant_id=$1 AND id=$2',[this.tenant(),id]);
    if(!scope.rowCount)throw new NotFoundException('Lançamento não encontrado.');
    await this.openBooks(requiredRow(scope).establishment_id,requiredRow(scope).competence);
    const r=await this.db.query(`SELECT id,execution_id AS "executionId",created_by AS "createdBy",approved_by AS "approvedBy",source_type AS "sourceType",source_reference AS "sourceReference",status,total_debits_cents AS "debits",total_credits_cents AS "credits" FROM accounting.journal_entries WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);
    if(!r.rowCount)throw new NotFoundException('Journal entry not found.');const row=requiredRow(r);if(row.status!=='approved'||row.debits!==row.credits)throw new ConflictException('Only an approved and balanced journal entry can be posted.');if(row.approvedBy===userId)throw new ForbiddenException('The approver cannot post the same journal entry.');
    if(requiredRow(r).sourceType==='FISCAL_ASSESSMENT'){
      await this.checkSiegReview(requiredRow(scope).establishment_id,requiredRow(scope).competence);
      await this.checkSiegEvents(requiredRow(scope).establishment_id,requiredRow(scope).competence);
    }
    const lines=await this.db.query<{code:string}>('SELECT account_code AS code FROM accounting.journal_lines WHERE tenant_id=$1 AND journal_entry_id=$2',[this.tenant(),id]);
    await this.checkStatementPeriods(requiredRow(scope).establishment_id,requiredRow(scope).competence,lines.rows.map(l=>l.code));
    const updated=await this.db.query(`UPDATE accounting.journal_entries SET status='posted',posted_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,entry_number AS "entryNumber",status,posted_at AS "postedAt"`,[this.tenant(),id]);
    await this.db.query(`UPDATE engine.executions SET status='posted' WHERE tenant_id=$1 AND id=$2`,[this.tenant(),row.executionId]);if(row.sourceType==='DEPRECIATION_RUN'){await this.db.query(`UPDATE accounting.depreciation_runs SET status='posted' WHERE tenant_id=$1 AND id=(SELECT source_id FROM accounting.source_postings WHERE tenant_id=$1 AND journal_entry_id=$2 AND source_type='DEPRECIATION_RUN')`,[this.tenant(),id]);}await this.audit('accounting.journal.posted','journal_entry',id,{});return updated.rows[0];
  }
  async createFixedAsset(input:{establishmentId:string;assetCode:string;description:string;acquisitionDate:string;costCents:string|number;residualCents?:string|number;usefulLifeMonths:number}){if(!input.assetCode?.trim()||!input.description?.trim()||!this.validDate(input.acquisitionDate)||!Number.isSafeInteger(input.usefulLifeMonths)||input.usefulLifeMonths<1)throw new BadRequestException('Asset code, description, acquisition date and positive useful life are required.');let cost:bigint;let residual:bigint;try{cost=BigInt(String(input.costCents));residual=BigInt(String(input.residualCents??0));}catch{throw new BadRequestException('Asset cost and residual value must be integer cents.');}if((typeof input.costCents==='number'&&!Number.isSafeInteger(input.costCents))||(typeof input.residualCents==='number'&&!Number.isSafeInteger(input.residualCents))||cost<0n||residual<0n||residual>cost)throw new BadRequestException('Asset cost and residual value are invalid.');const r=await this.db.query(`INSERT INTO accounting.fixed_assets(tenant_id,establishment_id,asset_code,description,acquisition_date,cost_cents,residual_cents,useful_life_months) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,asset_code AS "assetCode",description,cost_cents AS "costCents",residual_cents AS "residualCents",useful_life_months AS "usefulLifeMonths",accumulated_depreciation_cents AS "accumulatedDepreciationCents",status`,[this.tenant(),input.establishmentId,input.assetCode,input.description,input.acquisitionDate,input.costCents,input.residualCents??0,input.usefulLifeMonths]);return r.rows[0];}
  async depreciateFixedAsset(userId:string,assetId:string,input:{competence:string;monthsInService:number;workItemId?:string}){
    const assetScope=await this.db.query('SELECT establishment_id FROM accounting.fixed_assets WHERE tenant_id=$1 AND id=$2',[this.tenant(),assetId]);
    if(!assetScope.rowCount)throw new NotFoundException('Ativo não encontrado.');
    await this.openBooks(requiredRow(assetScope).establishment_id,input.competence);
    const period=await this.db.query(`SELECT id FROM accounting.period_closures WHERE tenant_id=$1 AND competence=$2 AND establishment_id=(SELECT establishment_id FROM accounting.fixed_assets WHERE tenant_id=$1 AND id=$3)`,[this.tenant(),input.competence,assetId]);if(period.rowCount)throw new ConflictException('Accounting competence is closed.');const r=await this.db.query(`SELECT id,cost_cents AS "costCents",residual_cents AS "residualCents",useful_life_months AS "usefulLifeMonths",accumulated_depreciation_cents AS "accumulatedDepreciationCents" FROM accounting.fixed_assets WHERE tenant_id=$1 AND id=$2 AND status='active' FOR UPDATE`,[this.tenant(),assetId]);if(!r.rowCount)throw new NotFoundException('Active fixed asset not found.');const previous=await this.db.query(`SELECT dr.id FROM accounting.depreciation_runs dr LEFT JOIN accounting.source_postings sp ON sp.tenant_id=dr.tenant_id AND sp.source_type='DEPRECIATION_RUN' AND sp.source_id=dr.id LEFT JOIN accounting.journal_entries je ON je.tenant_id=sp.tenant_id AND je.id=sp.journal_entry_id WHERE dr.tenant_id=$1 AND dr.asset_id=$2 AND (dr.status IN ('legacy_applied','requires_review') OR (dr.status='approved' AND (sp.id IS NULL OR je.status<>'posted'))) LIMIT 1`,[this.tenant(),assetId]);if(previous.rowCount)throw new ConflictException('Review and post the previous depreciation period before calculating another period for this asset.');const asset=requiredRow(r);const result=calculateStraightLineDepreciation({costCents:asset.costCents,residualCents:asset.residualCents,usefulLifeMonths:asset.usefulLifeMonths,monthsInService:input.monthsInService,priorAccumulatedCents:asset.accumulatedDepreciationCents});const saved=await this.persistExecution(userId,{departmentCode:'ACCOUNTING',engineCode:'ORBE-ACCOUNTING-1',workItemId:input.workItemId,competence:input.competence,payload:{assetId,...input},result,status:'requires_review'});await this.db.query(`INSERT INTO accounting.depreciation_runs(tenant_id,asset_id,competence,execution_id,depreciation_cents,accumulated_after_cents,created_by,status) VALUES($1,$2,$3,$4,$5,$6,$7,'requires_review')`,[this.tenant(),assetId,input.competence,saved.executionId,result.currentDepreciationCents,result.accumulatedAfterCents,userId]);return {...saved,result,approvalRequired:true};}
  async approveDepreciationRun(userId:string,id:string){const r=await this.db.query(`SELECT dr.id,dr.asset_id AS "assetId",dr.competence,dr.execution_id AS "executionId",dr.depreciation_cents AS "depreciationCents",dr.accumulated_after_cents AS "accumulatedAfterCents",dr.created_by AS "createdBy",dr.status,fa.establishment_id AS "establishmentId" FROM accounting.depreciation_runs dr JOIN accounting.fixed_assets fa ON fa.tenant_id=dr.tenant_id AND fa.id=dr.asset_id WHERE dr.tenant_id=$1 AND dr.id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Depreciation run not found.');const run=requiredRow(r);if(!['requires_review','legacy_applied'].includes(run.status))throw new ConflictException('Only pending or legacy-applied depreciation runs can be reviewed.');if(run.createdBy===userId)throw new ForbiddenException('The preparer cannot approve their own depreciation run.');const period=await this.db.query(`SELECT id FROM accounting.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),run.establishmentId,run.competence]);if(period.rowCount)throw new ConflictException('Accounting competence is closed.');if(run.status==='requires_review'){await this.db.query(`UPDATE accounting.fixed_assets SET accumulated_depreciation_cents=$3 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),run.assetId,run.accumulatedAfterCents]);}const updated=await this.db.query(`UPDATE accounting.depreciation_runs SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy"`,[this.tenant(),id,userId]);await this.db.query(`UPDATE engine.executions SET status='approved' WHERE tenant_id=$1 AND id=$2`,[this.tenant(),run.executionId]);await this.audit('accounting.depreciation.approved','depreciation_run',id,{competence:run.competence,legacyApplied:run.status==='legacy_applied'});return updated.rows[0];}
  async listDepreciationRuns(establishmentId?:string,competence?:string){const r=await this.db.query(`SELECT dr.id,dr.asset_id AS "assetId",fa.establishment_id AS "establishmentId",dr.competence,dr.depreciation_cents AS "depreciationCents",dr.accumulated_after_cents AS "accumulatedAfterCents",dr.status,dr.approved_by AS "approvedBy",dr.created_at AS "createdAt" FROM accounting.depreciation_runs dr JOIN accounting.fixed_assets fa ON fa.tenant_id=dr.tenant_id AND fa.id=dr.asset_id WHERE dr.tenant_id=$1 AND ($2::uuid IS NULL OR fa.establishment_id=$2) AND ($3::text IS NULL OR dr.competence=$3) ORDER BY dr.competence DESC,dr.id LIMIT 500`,[this.tenant(),establishmentId??null,competence??null]);return r.rows;}
  async createDepreciationJournalDraft(userId:string,id:string,input:{entryDate:string;expenseAccountCode:string;accumulatedDepreciationAccountCode:string}){const source=await this.db.query(`SELECT dr.id,dr.competence,dr.depreciation_cents AS "amountCents",dr.status,fa.establishment_id AS "establishmentId" FROM accounting.depreciation_runs dr JOIN accounting.fixed_assets fa ON fa.tenant_id=dr.tenant_id AND fa.id=dr.asset_id WHERE dr.tenant_id=$1 AND dr.id=$2`,[this.tenant(),id]);if(!source.rowCount)throw new NotFoundException('Depreciation run not found.');if(requiredRow(source).status!=='approved')throw new ConflictException('Only an approved depreciation run can be integrated into accounting.');if(!this.validDate(input.entryDate)||input.entryDate.slice(0,7)!==requiredRow(source).competence)throw new BadRequestException('The depreciation journal entry date must belong to the depreciation competence.');const existing=await this.db.query(`SELECT id FROM accounting.source_postings WHERE tenant_id=$1 AND source_type='DEPRECIATION_RUN' AND source_id=$2`,[this.tenant(),id]);if(existing.rowCount)throw new ConflictException('Depreciation run already has an accounting journal draft.');const lines=buildDepreciationJournalLines({amountCents:requiredRow(source).amountCents,expenseAccountCode:input.expenseAccountCode,accumulatedDepreciationAccountCode:input.accumulatedDepreciationAccountCode});const result=await this.validateJournal(userId,{competence:requiredRow(source).competence,entryDate:input.entryDate,description:`Integração de depreciação — processamento ${id}`,establishmentId:requiredRow(source).establishmentId,lines});await this.db.query(`UPDATE accounting.journal_entries SET source_type='DEPRECIATION_RUN',source_reference=$3 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),result.journalEntry.id,id]);await this.db.query(`INSERT INTO accounting.source_postings(tenant_id,source_type,source_id,journal_entry_id,created_by) VALUES($1,'DEPRECIATION_RUN',$2,$3,$4)`,[this.tenant(),id,result.journalEntry.id,userId]);await this.audit('accounting.source_posting.created','source_posting',result.journalEntry.id,{sourceType:'DEPRECIATION_RUN',sourceId:id});return {...result,sourceType:'DEPRECIATION_RUN',sourceId:id};}
  async createChartAccount(input:{accountCode:string;accountName:string;accountType:'ASSET'|'LIABILITY'|'EQUITY'|'REVENUE'|'EXPENSE'|'COST'|'TRANSITORY';normalSide:'DEBIT'|'CREDIT';parentAccountCode?:string}){
    if(!input.accountCode?.trim()||!input.accountName?.trim())throw new BadRequestException('Account code and name are required.');
    const r=await this.db.query(`INSERT INTO accounting.chart_of_accounts(tenant_id,account_code,account_name,account_type,normal_side,parent_account_code) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,account_code AS "accountCode",account_name AS "accountName",account_type AS "accountType",normal_side AS "normalSide",parent_account_code AS "parentAccountCode",active`,[this.tenant(),input.accountCode.trim(),input.accountName.trim(),input.accountType,input.normalSide,input.parentAccountCode??null]);
    return r.rows[0];
  }
  async listChartAccounts(){const r=await this.db.query(`SELECT id,account_code AS "accountCode",account_name AS "accountName",account_type AS "accountType",normal_side AS "normalSide",parent_account_code AS "parentAccountCode",active FROM accounting.chart_of_accounts WHERE tenant_id=$1 ORDER BY account_code`,[this.tenant()]);return r.rows;}
  async createPayrollEmployer(input:{establishmentId:string;payrollCode:string}){
    if(!input.payrollCode?.trim())throw new BadRequestException('Payroll code is required.');const establishment=await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.establishmentId]);if(!establishment.rowCount)throw new NotFoundException('Active establishment not found.');
    const r=await this.db.query(`INSERT INTO payroll.employers(tenant_id,establishment_id,payroll_code) VALUES($1,$2,$3) RETURNING id,establishment_id AS "establishmentId",payroll_code AS "payrollCode",status`,[this.tenant(),input.establishmentId,input.payrollCode.trim()]);return r.rows[0];
  }
  async createPayrollEmployee(employerId:string,input:{employeeCode:string;fullName:string;cpf:string;admissionDate:string;monthlySalaryCents:string|number;categoryCode?:string}){
    if(!input.fullName?.trim()||!input.employeeCode?.trim()||!this.validDate(input.admissionDate))throw new BadRequestException('Employee code, full name and valid admission date are required.');if(input.categoryCode!==undefined&&!/^[A-Z0-9][A-Z0-9._-]{1,59}$/.test(input.categoryCode.trim().toUpperCase()))throw new BadRequestException('categoryCode is invalid.');
    const cpf=input.cpf?.replace(/\D/g,'')??'';if(!this.validCpf(cpf))throw new BadRequestException('CPF is invalid.');
    if((typeof input.monthlySalaryCents==='number'&&!Number.isSafeInteger(input.monthlySalaryCents))||!/^-?\d+$/.test(String(input.monthlySalaryCents)))throw new BadRequestException('monthlySalaryCents must be a safe integer number of cents.');const salary=BigInt(String(input.monthlySalaryCents));if(salary<0n)throw new BadRequestException('Monthly salary cannot be negative.');
    const fullNameCipher=this.pii.encrypt(input.fullName.trim());const cpfCipher=this.pii.encrypt(cpf);const cpfHash=this.pii.blindIndex(cpf);
    const employer=await this.db.query(`SELECT id FROM payroll.employers WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),employerId]);if(!employer.rowCount)throw new NotFoundException('Payroll employer not found.');
    const r=await this.db.query(`INSERT INTO payroll.employees(tenant_id,employer_id,employee_code,full_name_ciphertext,cpf_ciphertext,cpf_hash,admission_date,monthly_salary_cents,category_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,employer_id AS "employerId",employee_code AS "employeeCode",admission_date AS "admissionDate",monthly_salary_cents AS "monthlySalaryCents",category_code AS "categoryCode",status`,[this.tenant(),employerId,input.employeeCode.trim(),fullNameCipher,cpfCipher,cpfHash,input.admissionDate,salary.toString(),input.categoryCode?.trim().toUpperCase()??null]);return r.rows[0];
  }
  async createCollectiveAgreement(userId:string,input:CollectiveAgreementInput & {employerId:string}){
    let normalized:ReturnType<typeof validateCollectiveAgreement>;try{normalized=validateCollectiveAgreement(input);}catch(error){throw new BadRequestException(error instanceof Error?error.message:'Invalid collective agreement.');}
    const employer=await this.db.query(`SELECT id FROM payroll.employers WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.employerId]);if(!employer.rowCount)throw new NotFoundException('Active payroll employer not found.');
    if(!input.sourceDocumentId)throw new BadRequestException('Attach the signed collective agreement or approved policy document in GED before registration.');const doc=await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.sourceDocumentId]);if(!doc.rowCount)throw new NotFoundException('Collective agreement source document not found or inactive.');
    const r=await this.db.query(`INSERT INTO payroll.collective_agreements(tenant_id,employer_id,agreement_code,instrument_type,union_name,category_code,registration_number,valid_from,valid_to,base_date,source_document_id,rules_json,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13) RETURNING id,employer_id AS "employerId",agreement_code AS "agreementCode",instrument_type AS "instrumentType",union_name AS "unionName",category_code AS "categoryCode",valid_from AS "validFrom",valid_to AS "validTo",base_date AS "baseDate",status`,[this.tenant(),input.employerId,normalized.agreementCode,normalized.instrumentType,normalized.unionName,normalized.categoryCode,input.registrationNumber??null,normalized.validFrom,normalized.validTo,normalized.baseDate,input.sourceDocumentId??null,JSON.stringify(normalized.rules),userId]);
    await this.audit('payroll.collective_agreement.created','collective_agreement',requiredRow(r).id,{agreementCode:normalized.agreementCode,employerId:input.employerId});return r.rows[0];
  }
  async listCollectiveAgreements(employerId?:string){const r=await this.db.query(`SELECT id,employer_id AS "employerId",agreement_code AS "agreementCode",instrument_type AS "instrumentType",union_name AS "unionName",category_code AS "categoryCode",registration_number AS "registrationNumber",valid_from AS "validFrom",valid_to AS "validTo",base_date AS "baseDate",rules_json AS rules,status,approved_by AS "approvedBy",activated_by AS "activatedBy",created_at AS "createdAt" FROM payroll.collective_agreements WHERE tenant_id=$1 AND ($2::uuid IS NULL OR employer_id=$2) ORDER BY valid_from DESC,agreement_code`,[this.tenant(),employerId??null]);return r.rows;}
  async approveCollectiveAgreement(userId:string,id:string){const r=await this.db.query(`SELECT id,created_by AS "createdBy",status,source_document_id AS "sourceDocumentId",rules_json AS rules FROM payroll.collective_agreements WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Collective agreement not found.');if(requiredRow(r).status!=='draft')throw new ConflictException('Only draft collective agreements can be approved.');if(!requiredRow(r).sourceDocumentId)throw new ConflictException('Collective agreement cannot be approved without its signed GED source document.');if(requiredRow(r).createdBy===userId)throw new ForbiddenException('The author cannot approve their own collective agreement.');try{validateCollectiveAgreement({agreementCode:'AGREEMENT',instrumentType:'POLICY',unionName:'Validation',categoryCode:'GENERAL',validFrom:'2026-01-01',validTo:'2026-12-31',baseDate:'2026-01-01',rules:requiredRow(r).rules});}catch(error){throw new ConflictException(error instanceof Error?error.message:'Collective agreement rules are invalid.');}const updated=await this.db.query(`UPDATE payroll.collective_agreements SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy"`,[this.tenant(),id,userId]);await this.audit('payroll.collective_agreement.approved','collective_agreement',id,{});return updated.rows[0];}
  async activateCollectiveAgreement(userId:string,id:string){const r=await this.db.query(`SELECT id,employer_id AS "employerId",category_code AS "categoryCode",valid_from AS "validFrom",valid_to AS "validTo",status,approved_by AS "approvedBy" FROM payroll.collective_agreements WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Collective agreement not found.');const a=requiredRow(r);if(a.status!=='approved'||!a.approvedBy)throw new ConflictException('Only independently approved collective agreements can be activated.');if(a.approvedBy===userId)throw new ForbiddenException('The approver cannot activate the same agreement.');await this.db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`${this.tenant()}:${a.employerId}:${a.categoryCode}`]);const overlap=await this.db.query(`SELECT id FROM payroll.collective_agreements WHERE tenant_id=$1 AND employer_id=$2 AND category_code=$3 AND id<>$4 AND status='active' AND daterange(valid_from,valid_to,'[]') && daterange($5::date,$6::date,'[]') LIMIT 1`,[this.tenant(),a.employerId,a.categoryCode,id,a.validFrom,a.validTo]);if(overlap.rowCount)throw new ConflictException('Another active agreement overlaps this employer, category and validity period.');const updated=await this.db.query(`UPDATE payroll.collective_agreements SET status='active',activated_by=$3,activated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,activated_by AS "activatedBy"`,[this.tenant(),id,userId]);await this.audit('payroll.collective_agreement.activated','collective_agreement',id,{});return updated.rows[0];}
  async createSalaryAdjustment(userId:string,input:{employeeId:string;agreementId:string;effectiveDate:string;reason?:string}){if(!this.validDate(input.effectiveDate))throw new BadRequestException('A real effectiveDate is required.');const agreement=await this.db.query(`SELECT id,employer_id AS "employerId",category_code AS "categoryCode",valid_from AS "validFrom",valid_to AS "validTo",status,rules_json AS rules FROM payroll.collective_agreements WHERE tenant_id=$1 AND id=$2`,[this.tenant(),input.agreementId]);if(!agreement.rowCount)throw new NotFoundException('Collective agreement not found.');const a=requiredRow(agreement);if(a.status!=='active'||input.effectiveDate<a.validFrom||input.effectiveDate>a.validTo)throw new ConflictException('An active agreement covering the effective date is required.');const employee=await this.db.query(`SELECT id,employer_id AS "employerId",admission_date AS "admissionDate",monthly_salary_cents AS "monthlySalaryCents",category_code AS "categoryCode",status FROM payroll.employees WHERE tenant_id=$1 AND id=$2`,[this.tenant(),input.employeeId]);if(!employee.rowCount)throw new NotFoundException('Employee not found.');const e=requiredRow(employee);if(e.employerId!==a.employerId||e.status==='terminated')throw new ConflictException('Employee does not belong to the agreement employer or is terminated.');if(!e.categoryCode)throw new ConflictException('Employee must have a labor category assigned before applying a collective agreement.');if(String(e.categoryCode).toUpperCase()!==String(a.categoryCode).toUpperCase())throw new ConflictException('Collective agreement category does not match the employee labor category.');let calculation;try{calculation=calculateCollectiveSalary({currentSalaryCents:String(e.monthlySalaryCents),admissionDate:e.admissionDate,effectiveDate:input.effectiveDate,rules:a.rules});}catch(error){throw new BadRequestException(error instanceof Error?error.message:'Salary adjustment could not be calculated.');}if(calculation.newSalaryCents===calculation.currentSalaryCents)throw new ConflictException('The agreement produces no salary change for this employee.');const r=await this.db.query(`INSERT INTO payroll.salary_adjustments(tenant_id,employer_id,employee_id,agreement_id,effective_date,old_salary_cents,new_salary_cents,adjustment_bps,service_months,applied_progressions,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) RETURNING id,employee_id AS "employeeId",agreement_id AS "agreementId",effective_date AS "effectiveDate",old_salary_cents AS "oldSalaryCents",new_salary_cents AS "newSalaryCents",adjustment_bps AS "adjustmentBps",service_months AS "serviceMonths",status`,[this.tenant(),e.employerId,input.employeeId,input.agreementId,input.effectiveDate,calculation.currentSalaryCents,calculation.newSalaryCents,calculation.adjustmentBps,calculation.serviceMonths,JSON.stringify(calculation.appliedProgressions),input.reason?.trim()??null,userId]);await this.audit('payroll.salary_adjustment.created','salary_adjustment',requiredRow(r).id,{employeeId:input.employeeId,agreementId:input.agreementId});return r.rows[0];}
  async listSalaryAdjustments(input:{employerId?:string;employeeId?:string;status?:string}){const r=await this.db.query(`SELECT id,employer_id AS "employerId",employee_id AS "employeeId",agreement_id AS "agreementId",effective_date AS "effectiveDate",old_salary_cents AS "oldSalaryCents",new_salary_cents AS "newSalaryCents",adjustment_bps AS "adjustmentBps",service_months AS "serviceMonths",applied_progressions AS "appliedProgressions",reason,status,approved_by AS "approvedBy",applied_at AS "appliedAt",created_at AS "createdAt" FROM payroll.salary_adjustments WHERE tenant_id=$1 AND ($2::uuid IS NULL OR employer_id=$2) AND ($3::uuid IS NULL OR employee_id=$3) AND ($4::text IS NULL OR status=$4) ORDER BY effective_date DESC,created_at DESC LIMIT 500`,[this.tenant(),input.employerId??null,input.employeeId??null,input.status??null]);return r.rows;}
  async approveSalaryAdjustment(userId:string,id:string){const r=await this.db.query(`SELECT id,created_by AS "createdBy",employee_id AS "employeeId",old_salary_cents AS "oldSalaryCents",status FROM payroll.salary_adjustments WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Salary adjustment not found.');const row=requiredRow(r);if(row.status!=='pending')throw new ConflictException('Only pending salary adjustments can be approved.');if(row.createdBy===userId)throw new ForbiddenException('The preparer cannot approve their own salary adjustment.');const employee=await this.db.query(`SELECT monthly_salary_cents AS "monthlySalaryCents" FROM payroll.employees WHERE tenant_id=$1 AND id=$2`,[this.tenant(),row.employeeId]);if(!employee.rowCount||String(requiredRow(employee).monthlySalaryCents)!==String(row.oldSalaryCents))throw new ConflictException('Employee salary changed after the adjustment was prepared; recalculate the adjustment.');const updated=await this.db.query(`UPDATE payroll.salary_adjustments SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy"`,[this.tenant(),id,userId]);await this.audit('payroll.salary_adjustment.approved','salary_adjustment',id,{});return updated.rows[0];}
  async applySalaryAdjustment(userId:string,id:string){const r=await this.db.query(`SELECT id,employee_id AS "employeeId",effective_date AS "effectiveDate",old_salary_cents AS "oldSalaryCents",new_salary_cents AS "newSalaryCents",approved_by AS "approvedBy",status FROM payroll.salary_adjustments WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Salary adjustment not found.');const row=requiredRow(r);if(row.status!=='approved')throw new ConflictException('Only approved salary adjustments can be applied.');if(row.approvedBy===userId)throw new ForbiddenException('The approver cannot apply the same salary adjustment.');const today=await this.db.query(`SELECT CURRENT_DATE::text AS today`);if(row.effectiveDate>requiredRow(today).today)throw new ConflictException('Salary adjustment cannot be applied before its effective date.');const employee=await this.db.query(`SELECT monthly_salary_cents AS "monthlySalaryCents" FROM payroll.employees WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),row.employeeId]);if(!employee.rowCount||String(requiredRow(employee).monthlySalaryCents)!==String(row.oldSalaryCents))throw new ConflictException('Employee salary changed; this adjustment must be recalculated.');const updated=await this.db.query(`UPDATE payroll.salary_adjustments SET status='applied',applied_by=$3,applied_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,applied_at AS "appliedAt"`,[this.tenant(),id,userId]);await this.audit('payroll.salary_adjustment.applied','salary_adjustment',id,{employeeId:row.employeeId,oldSalaryCents:row.oldSalaryCents,newSalaryCents:row.newSalaryCents});return updated.rows[0];}
  async createEmploymentEvent(userId:string,employeeId:string,input:{eventCode:string;effectiveDate:string;payload:Record<string,unknown>;sourceDocumentId?:string}){
    if(!input.eventCode?.trim()||!this.validDate(input.effectiveDate)||!input.payload||typeof input.payload!=='object'||Array.isArray(input.payload))throw new BadRequestException('Event code, valid effective date and structured payload are required.');
    const employee=await this.db.query(`SELECT id FROM payroll.employees WHERE tenant_id=$1 AND id=$2`,[this.tenant(),employeeId]);if(!employee.rowCount)throw new NotFoundException('Employee not found.');
    if(input.sourceDocumentId){const doc=await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.sourceDocumentId]);if(!doc.rowCount)throw new NotFoundException('Source document not found or inactive.');}
    const payload=JSON.stringify(input.payload);const encrypted=this.pii.encrypt(payload);const payloadHash=this.pii.fingerprint(`${input.eventCode}|${input.effectiveDate}|${payload}`);
    const r=await this.db.query(`INSERT INTO payroll.employment_events(tenant_id,employee_id,event_code,effective_date,payload_ciphertext,payload_hash,source_document_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,employee_id AS "employeeId",event_code AS "eventCode",effective_date AS "effectiveDate",status,source_document_id AS "sourceDocumentId",created_at AS "createdAt"`,[this.tenant(),employeeId,input.eventCode.trim(),input.effectiveDate,encrypted,payloadHash,input.sourceDocumentId??null,userId]);
    await this.audit('payroll.employment_event.created','employment_event',requiredRow(r).id,{eventCode:input.eventCode,payloadHash});return r.rows[0];
  }
  async listEmploymentEvents(employeeId:string){
    const r=await this.db.query(`SELECT id,event_code AS "eventCode",effective_date AS "effectiveDate",status,source_document_id AS "sourceDocumentId",created_at AS "createdAt" FROM payroll.employment_events WHERE tenant_id=$1 AND employee_id=$2 ORDER BY effective_date DESC,created_at DESC`,[this.tenant(),employeeId]);return r.rows;
  }
  async validateEmploymentEvent(userId:string,eventId:string){
    const r=await this.db.query(`SELECT id,status FROM payroll.employment_events WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),eventId]);if(!r.rowCount)throw new NotFoundException('Employment event not found.');if(requiredRow(r).status!=='draft')throw new ConflictException('Only draft employment events can be validated.');
    await this.db.query(`UPDATE payroll.employment_events SET status='validated' WHERE tenant_id=$1 AND id=$2`,[this.tenant(),eventId]);await this.audit('payroll.employment_event.validated','employment_event',eventId,{});return {id:eventId,status:'validated'};
  }
  async approveEmploymentEvent(userId:string,eventId:string){
    const r=await this.db.query(`SELECT id,created_by AS "createdBy",status FROM payroll.employment_events WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),eventId]);if(!r.rowCount)throw new NotFoundException('Employment event not found.');if(requiredRow(r).status!=='validated')throw new ConflictException('Only validated employment events can be approved.');if(requiredRow(r).createdBy===userId)throw new ForbiddenException('The preparer cannot approve their own employment event.');
    await this.db.query(`UPDATE payroll.employment_events SET status='approved' WHERE tenant_id=$1 AND id=$2`,[this.tenant(),eventId]);await this.audit('payroll.employment_event.approved','employment_event',eventId,{});return {id:eventId,status:'approved',transmission:'NOT_CONFIGURED'};
  }
  async updatePayrollEmployeeCategory(userId:string,employeeId:string,input:{categoryCode:string}){const category=input.categoryCode?.trim().toUpperCase();if(!category||!/^[A-Z0-9][A-Z0-9._-]{1,59}$/.test(category))throw new BadRequestException('A valid labor category code is required.');const current=await this.db.query(`SELECT category_code AS "categoryCode",status FROM payroll.employees WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),employeeId]);if(!current.rowCount)throw new NotFoundException('Employee not found.');if(requiredRow(current).status==='terminated')throw new ConflictException('A terminated employee category cannot be changed.');const updated=await this.db.query(`UPDATE payroll.employees SET category_code=$3 WHERE tenant_id=$1 AND id=$2 RETURNING id,category_code AS "categoryCode"`,[this.tenant(),employeeId,category]);await this.audit('payroll.employee.category_updated','payroll_employee',employeeId,{from:requiredRow(current).categoryCode??null,to:category});return updated.rows[0];}
  async listPayrollEmployees(employerId:string){const r=await this.db.query(`SELECT id,employee_code AS "employeeCode",admission_date AS "admissionDate",termination_date AS "terminationDate",monthly_salary_cents AS "monthlySalaryCents",category_code AS "categoryCode",status FROM payroll.employees WHERE tenant_id=$1 AND employer_id=$2 ORDER BY employee_code`,[this.tenant(),employerId]);return r.rows;}
  async listJournalEntries(establishmentId?:string){const r=await this.db.query(`SELECT id,entry_number AS "entryNumber",entry_date AS "entryDate",competence,description,status,total_debits_cents AS "totalDebitsCents",total_credits_cents AS "totalCreditsCents",created_at AS "createdAt" FROM accounting.journal_entries WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2) ORDER BY entry_date DESC,created_at DESC LIMIT 200`,[this.tenant(),establishmentId??null]);return r.rows;}
  private validDate(value:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(`${value}T00:00:00Z`);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;}
  private validCpf(cpf:string){if(!/^\d{11}$/.test(cpf)||/^([0-9])\1{10}$/.test(cpf))return false;const digit=(length:number)=>{let sum=0;for(let i=0;i<length;i++)sum+=Number(cpf[i])*(length+1-i);const mod=(sum*10)%11;return mod===10?0:mod;};return digit(9)===Number(cpf[9])&&digit(10)===Number(cpf[10]);}
  private validateRulePack(value:unknown,departmentCode:string){
    if(!value||typeof value!=='object'||Array.isArray(value))throw new ConflictException('Rule pack must be a JSON object.');const rules=value as Record<string,unknown>;if(rules.schemaVersion!==1)throw new ConflictException('Unsupported rule schema version.');
    const validateBands=(value:unknown,label:string)=>{if(!Array.isArray(value)||value.length===0)throw new ConflictException(`${label} must contain at least one band.`);let previous=-1n;for(let i=0;i<value.length;i++){const band=value[i] as Record<string,unknown>;if(!Number.isSafeInteger(band.rateBps)||(band.rateBps as number)<0||(band.rateBps as number)>100000)throw new ConflictException(`${label} has an invalid rateBps.`);if(band.deductionCents!==undefined&&(!/^\d+$/.test(String(band.deductionCents))))throw new ConflictException(`${label} has an invalid deductionCents.`);if(band.upToCents===null){if(i!==value.length-1)throw new ConflictException(`${label} open-ended band must be last.`);}else{if(!/^\d+$/.test(String(band.upToCents))||BigInt(String(band.upToCents))<=previous)throw new ConflictException(`${label} limits must increase strictly.`);previous=BigInt(String(band.upToCents));if(i===value.length-1)throw new ConflictException(`${label} requires a final open-ended band.`);}}};
    if(departmentCode==='FISCAL'){
      if(Array.isArray(rules.rules)){
        const entries=(rules.rules as FiscalRulePack['rules']).filter(r=>r?.match&&r.taxCode);
        for(const code of new Set(entries.map(r=>r.taxCode))){
          try{batchRounding(entries.filter(r=>r.taxCode===code));}
          catch(error){throw new ConflictException((error as Error).message);}
        }
      }
      if(rules.currency!=='BRL'||!Array.isArray(rules.rules)||rules.rules.length===0)throw new ConflictException('Fiscal rule pack requires currency BRL and at least one tax rule.');const codes=new Set<string>();for(const item of rules.rules as Array<Record<string,unknown>>){if(typeof item.code!=='string'||!item.code.trim()||codes.has(item.code)||typeof item.method!=='string')throw new ConflictException('Fiscal rules require unique non-empty codes and a method.');codes.add(item.code);try{validateSelector(item as any);validateReform(item as any);validateDocumentCredit(item as unknown as FiscalRule);validateLocalRule(item as unknown as FiscalRule);validateOutside(item as unknown as FiscalRule);validateSubstitution(item as unknown as FiscalRule);if(item.method==='NO_INCIDENCE')validateNoIncidence(item as unknown as FiscalRule);}catch(error){throw new ConflictException((error as Error).message);}if(!['PERCENTAGE','SIMPLES_PROGRESSIVE','IBS','CBS','SELECTIVE','ACTUAL_PROFIT','PRESUMPTIVE','MVA_ST','DIFAL','ANTICIPATION_PARTIAL','ANTICIPATION_TOTAL','WITHHOLDING','CREDIT','NO_INCIDENCE'].includes(item.method))throw new ConflictException(`Unsupported fiscal method ${String(item.method)}.`);const validRate=(v:unknown)=>Number.isSafeInteger(v)&&(v as number)>=0&&(v as number)<=100000;if(['PERCENTAGE','WITHHOLDING','CREDIT'].includes(String(item.method))&&!validRate(item.rateBps))throw new ConflictException(`Fiscal rule ${item.code} requires rateBps.`);if(item.method==='WITHHOLDING'&&!['LIABILITY','CREDIT'].includes(String(item.balanceTreatment)))throw new ConflictException(`Fiscal withholding rule ${item.code} must declare balanceTreatment.`);if(item.method==='SIMPLES_PROGRESSIVE'){
      validateBands(item.bands,'Simples');
      if(item.factorR)validateBands((item.factorR as Record<string,unknown>).belowBands,'Simples abaixo do fator R');
      try{validateSimples(item as unknown as FiscalRule);}catch(error){throw new ConflictException((error as Error).message);}
    }if(item.method==='ACTUAL_PROFIT'&&(!item.taxCode||!validRate(item.rateBps)||!validRate(item.lossOffsetCapBps)||Number(item.lossOffsetCapBps)>10000))throw new ConflictException('Revise tributo, alíquota e limite de compensação do lucro real.');if(item.method==='PRESUMPTIVE'&&item.additionalRateBps!==undefined&&!validRate(item.additionalRateBps))throw new ConflictException(`Fiscal rule ${item.code} has invalid additionalRateBps.`);if(item.additionalThresholdCents!==undefined&&!/^\d+$/.test(String(item.additionalThresholdCents)))throw new ConflictException(`Fiscal rule ${item.code} has invalid additionalThresholdCents.`);if(item.method==='PRESUMPTIVE'&&(!validRate(item.presumptionRateBps)||!validRate(item.rateBps)))throw new ConflictException(`Fiscal rule ${item.code} requires presumptionRateBps and rateBps.`);if(item.method==='MVA_ST'&&!item.saleSubstitution&&(!validRate(item.mvaBps)||!validRate(item.internalRateBps)||!validRate(item.ownOperationRateBps)))throw new ConflictException(`Fiscal rule ${item.code} requires MVA, internal and own operation rates.`);if(['DIFAL','ANTICIPATION_PARTIAL','ANTICIPATION_TOTAL'].includes(String(item.method))&&(!validRate(item.internalRateBps)||!validRate(item.interstateRateBps)||!['GROSS','MVA_ADJUSTED'].includes(String(item.baseMode))))throw new ConflictException(`Fiscal rule ${item.code} requires internal/interstate rates and explicit baseMode.`);if(item.destinationShareBps!==undefined&&(!Number.isSafeInteger(item.destinationShareBps)||(item.destinationShareBps as number)<0||(item.destinationShareBps as number)>10000))throw new ConflictException(`Fiscal rule ${item.code} destinationShareBps must be between 0 and 10000.`);}}
    if(departmentCode==='PAYROLL'){
      try{checkPayrollConfig(rules);}catch(error){throw new ConflictException((error as Error).message);}
      if(rules.currency!=='BRL'||!Array.isArray(rules.rubrics)||!rules.socialSecurity||!rules.incomeTax||!rules.baseSalaryIncidences||typeof rules.baseSalaryIncidences!=='object'||Array.isArray(rules.baseSalaryIncidences)||!Array.isArray((rules.socialSecurity as Record<string,unknown>).bands)||!Array.isArray((rules.incomeTax as Record<string,unknown>).bands))throw new ConflictException('Payroll rule pack requires currency BRL, rubrics, base salary incidences and progressive contribution/tax bands.');for(const key of ['socialSecurity','incomeTax','fgts'])if(typeof (rules.baseSalaryIncidences as Record<string,unknown>)[key]!=='boolean')throw new ConflictException(`Payroll base salary incidence ${key} must be explicitly configured.`);const codes=new Set<string>();for(const item of rules.rubrics as Array<Record<string,unknown>>){if(typeof item.code!=='string'||codes.has(item.code)||typeof item.method!=='string')throw new ConflictException('Payroll rubrics require unique codes and methods.');codes.add(item.code);if(!['FIXED','PERCENTAGE_OF_SALARY','QUANTITY_X_RATE','HOURLY_MULTIPLIER','OVERTIME'].includes(String(item.method)))throw new ConflictException(`Unsupported payroll rubric method ${String(item.method)}.`);if(!['EARNING','DEDUCTION','EMPLOYER_CHARGE'].includes(String(item.nature)))throw new ConflictException(`Unsupported payroll rubric nature ${String(item.nature)}.`);}validateBands((rules.socialSecurity as Record<string,unknown>).bands,'Social security bands');validateBands((rules.incomeTax as Record<string,unknown>).bands,'Income tax bands');if(!Number.isSafeInteger(rules.fgtsRateBps)||(rules.fgtsRateBps as number)<0||(rules.fgtsRateBps as number)>100000)throw new ConflictException('Payroll rule pack requires a valid fgtsRateBps.');for(const rubric of rules.rubrics as Array<Record<string,unknown>>){if(!rubric.incidences||typeof rubric.incidences!=='object'||Array.isArray(rubric.incidences))throw new ConflictException(`Payroll rubric ${String(rubric.code)} requires an incidences object.`);for(const key of ['socialSecurity','incomeTax','fgts'])if((rubric.incidences as Record<string,unknown>)[key]!==undefined&&typeof (rubric.incidences as Record<string,unknown>)[key]!=='boolean')throw new ConflictException(`Payroll rubric ${String(rubric.code)} has invalid ${key} incidence.`);}}
    if(departmentCode==='CORPORATE'){if(!Array.isArray(rules.requirements)||rules.requirements.length===0)throw new ConflictException('Corporate rule pack must contain at least one document requirement.');const codes=new Set<string>();for(const item of rules.requirements as Array<Record<string,unknown>>){if(typeof item.code!=='string'||!item.code.trim()||codes.has(item.code)||typeof item.description!=='string'||typeof item.required!=='boolean')throw new ConflictException('Corporate requirements need unique codes, descriptions and required flags.');codes.add(item.code);if(item.dueOffsetDays!==undefined&&(!Number.isSafeInteger(item.dueOffsetDays)||(item.dueOffsetDays as number)<0))throw new ConflictException(`Corporate requirement ${item.code} has invalid dueOffsetDays.`);}}
  }
  async calculateTrialBalance(input:{lines:Array<{accountCode:string;normalSide:'DEBIT'|'CREDIT';debitCents:string|number;creditCents:string|number}>}){return calculateTrialBalance(input.lines);}
  async calculateStatement(userId:string,input:StatementInput){
    await this.openBooks(input.establishmentId,input.competence);
    const periodStart=input.periodStart||(input.statementType==='BALANCE_SHEET'?undefined:input.competence.slice(0,4)+'-01');
    if(periodStart)assertValidCompetence(periodStart);
    if(periodStart&&periodStart>input.competence)throw new BadRequestException('O período inicial deve anteceder ou coincidir com a competência.');
    const payload={...input,establishmentId:input.establishmentId.toLowerCase(),periodStart:periodStart??'INCEPTION'};
    const result=await statementSnapshot(this.db,payload);
    const requested=input.mapping.flatMap(line=>line.lineType==='DETAIL'?line.accountCodes??[]:[]);
    const known=await this.db.query<{code:string}>('SELECT account_code AS code FROM accounting.chart_of_accounts WHERE tenant_id=$1 AND account_code=ANY($2::text[])',[this.tenant(),requested]);
    const codes=new Set(known.rows.map(r=>r.code));
    const missing=requested.filter(code=>!codes.has(code));
    if(missing.length)throw new BadRequestException('Conta fora do plano deste escritório: '+missing.join(', '));
    const versions=(await statementReviews(this.db,input)).filter(r=>r.type===input.statementType);
    const pending=versions.filter(r=>r.status==='requires_review');
    if(pending.some(r=>!r.stale))throw new ConflictException('Já existe demonstração aguardando revisão para o período.');
    const saved=await this.persistExecution(userId,{departmentCode:'ACCOUNTING',engineCode:'ORBE-ACCOUNTING-1',
      workItemId:input.workItemId,competence:input.competence,payload:{...payload,replacesExecutionIds:versions.map(r=>r.id)},
      result:{...result,replacesExecutionIds:versions.map(r=>r.id)},status:'requires_review'});
    await this.supersede(userId,pending.map(r=>r.id),saved.executionId);
    return saved;
  }

  private async supersede(userId:string,ids:string[],replacement:string){
    if(!ids.length)return;
    // Approved rows are immutable. The new execution carries the version link.
    await this.db.query(`UPDATE engine.executions SET status='superseded'
      WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND department_code='ACCOUNTING' AND status='requires_review'`,
      [this.tenant(),ids]);
    await this.audit('accounting.execution.superseded','engine_execution',replacement,{previous:ids});
  }

  async calculateDepreciation(userId:string,input:{establishmentId:string;assetCode:string;costCents:string|number;residualCents:string|number;usefulLifeMonths:number;monthsInService:number;priorAccumulatedCents:string|number;competence:string;workItemId?:string}){
    assertValidCompetence(input.competence);await this.openBooks(input.establishmentId,input.competence);const result=calculateStraightLineDepreciation(input);return this.persistExecution(userId,{departmentCode:'ACCOUNTING',engineCode:'ORBE-ACCOUNTING-1',workItemId:input.workItemId,competence:input.competence,payload:input,result,status:'requires_review'});
  }
  async approveAccountingExecution(userId: string, executionId: string) {
    const scope=await this.db.query<{establishmentId:string;competence:string}>(`SELECT input_payload->>'establishmentId' AS "establishmentId",competence
      FROM engine.executions WHERE tenant_id=$1 AND id=$2 AND department_code='ACCOUNTING'`,[this.tenant(),executionId]);
    const period=scope.rows[0];
    if(!period?.establishmentId)throw new NotFoundException('Demonstração ou conciliação não encontrada.');
    await this.openBooks(period.establishmentId,period.competence);
    const execution = await this.db.query<{
      status: string; author: string; statement: boolean; reconciled: boolean
    }>(`
      SELECT e.status,e.created_by AS author,
             (e.result_payload->>'statementType' IN ('BALANCE_SHEET','INCOME_STATEMENT','CASH_FLOW')
               AND e.result_payload->>'status'='CALCULATED') AS statement,
             EXISTS(SELECT 1 FROM accounting.reconciliation_runs r
                     WHERE r.tenant_id=e.tenant_id AND r.execution_id=e.id
                       AND r.status='reconciled' AND e.result_payload->>'status'='RECONCILED') AS reconciled
      FROM engine.executions e
      WHERE e.tenant_id=$1 AND e.id=$2 AND e.department_code='ACCOUNTING'
        AND NOT EXISTS(SELECT 1 FROM accounting.journal_entries j WHERE j.tenant_id=e.tenant_id AND j.execution_id=e.id)
        AND NOT EXISTS(SELECT 1 FROM accounting.depreciation_runs d WHERE d.tenant_id=e.tenant_id AND d.execution_id=e.id)
      FOR UPDATE OF e`, [this.tenant(), executionId]);
    const row = execution.rows[0];
    if (!row) throw new NotFoundException('Accounting statement or reconciliation not found.');
    if (row.author === userId) throw new ForbiddenException('The preparer cannot approve this execution.');
    if (row.status !== 'requires_review' || (!row.statement && !row.reconciled)) {
      throw new ConflictException('Only pending financial statements or completed reconciliations can be approved.');
    }
    if(row.statement){
      const reviews=await statementReviews(this.db,period);
      const current=reviews.find(v=>v.id===executionId);
      if(!current||current.stale)throw new ConflictException('Demonstração desatualizada. Gere uma nova versão.');
      await this.supersede(userId,reviews.filter(v=>v.type===current.type&&v.status==='approved').map(v=>v.id),executionId);
    }else{
      const current=(await reconciliationReviews(this.db,period)).find(v=>v.id===executionId);
      if(!current||current.stale)throw new ConflictException('Conciliação sem razão atual. Refaça a conferência da conta.');
    }
    const updated = await this.db.query(
      `UPDATE engine.executions SET status='approved' WHERE tenant_id=$1 AND id=$2 RETURNING id,status`,
      [this.tenant(), executionId]
    );
    await this.audit('accounting.execution.approved','engine_execution',executionId,{
      kind: row.statement ? 'statement' : 'reconciliation'
    });
    return requiredRow(updated);
  }

  async reconcile(userId:string,input:ReconciliationInput){
    await this.openBooks(input.establishmentId,input.competence);
    const result=await reconciliationSnapshot(this.db,input);
    const active=await reconciliationReviews(this.db,input);
    const previous=active.find(r=>r.id===input.replacesExecutionId);
    if(input.replacesExecutionId&&(!previous||(previous.account&&previous.account!==input.accountCode)))
      throw new ConflictException('Escolha uma conciliação ativa da mesma conta e competência.');
    if(previous&&(!input.reason?.trim()||input.reason.length>1500))
      throw new BadRequestException('Informe por que a tentativa anterior está sendo substituída.');
    if(active.some(r=>r.account===input.accountCode&&r.id!==previous?.id))
      throw new ConflictException('Já existe uma tentativa para essa conta. Use Substituir e informe o motivo.');
    const saved=await this.persistExecution(userId,{departmentCode:'ACCOUNTING',engineCode:'ORBE-ACCOUNTING-1',
      workItemId:input.workItemId,competence:input.competence,
      payload:{...input,establishmentId:input.establishmentId.toLowerCase(),ledger:result.ledger},result,status:'requires_review'});
    await this.db.query(`INSERT INTO accounting.reconciliation_runs(tenant_id,establishment_id,competence,execution_id,result_payload,status,created_by)
      VALUES($1,$2,$3,$4,$5::jsonb,$6,$7)`,[this.tenant(),input.establishmentId,input.competence,saved.executionId,
      JSON.stringify(result),result.status==='RECONCILED'?'reconciled':'requires_review',userId]);
    if(previous)await this.supersede(userId,[previous.id],saved.executionId);
    return saved;
  }

  private async vacationContext(employerId:string,ids:string[],competence:string,mode:'MONTHLY'|'VACATION',pack?:PayrollRulePack){
    const leaves=await this.db.query<{id:string;employeeId:string;status:string;days:number;kind:string;startsOn:string;endsOn:string}>(`
      SELECT lp.starts_on::text AS "startsOn",lp.ends_on::text AS "endsOn",lp.id,lp.employee_id AS "employeeId",lp.status,lp.leave_type AS kind,
        (least(lp.ends_on,(($3||'-01')::date + interval '1 month - 1 day')::date)
          - greatest(lp.starts_on,($3||'-01')::date) + 1)::int AS days
      FROM payroll.leave_periods lp JOIN payroll.employees e ON e.tenant_id=lp.tenant_id AND e.id=lp.employee_id
      WHERE lp.tenant_id=$1 AND lp.employee_id=ANY($2::uuid[]) AND e.employer_id=$4 AND ($5='MONTHLY' OR lp.leave_type='VACATION')
        AND lp.status IN ('requested','approved') AND lp.starts_on < (($3||'-01')::date + interval '1 month')
        AND lp.ends_on >= ($3||'-01')::date ORDER BY lp.starts_on,lp.id FOR UPDATE OF lp`,
      [this.tenant(),ids,competence,employerId,mode]);
    if(leaves.rows.some(l=>l.status==='requested'))throw new ConflictException('Revise os pedidos de férias ou afastamento pendentes na competência.');
    const runs=await this.db.query(`SELECT r.id,r.status,r.run_type,i.employee_id AS "employeeId",i.result_payload AS detail
      FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
      WHERE r.tenant_id=$1 AND r.employer_id=$2 AND i.employee_id=ANY($3::uuid[]) AND r.competence=$4
        AND r.status<>'cancelled' AND r.run_type IN ('MONTHLY','VACATION','TERMINATION')`,[this.tenant(),employerId,ids,competence]);
    const treatment=(kind:string)=>kind==='VACATION'?'VACATION':kind==='UNPAID'?'UNPAID':pack?.leaveTreatment?.[kind];
    const unsupported=leaves.rows.find(l=>!['VACATION','PAID','UNPAID'].includes(treatment(l.kind)??''));
    if(unsupported)throw new ConflictException('Afastamento '+unsupported.kind+' sem regra de remuneração configurada. Revise o vínculo antes de processar a mensal.');
    const covered=new Map<string,{periods:{id:string;startsOn:string;endsOn:string}[];days:number;ids:string[];paid?:VacationPaid;absencePeriods:{id:string;kind:string;days:number;treatment:string}[];unpaid:{id:string;days:number}[]}>();
    for(const id of ids){
      const listed=leaves.rows.filter(l=>l.employeeId===id&&l.kind==='VACATION');
      const absencePeriods=leaves.rows.filter(l=>l.employeeId===id).map(({id,days,kind})=>({id,days,kind,treatment:treatment(kind)!}));
      const unpaid=absencePeriods.filter(l=>l.treatment==='UNPAID').map(({id,days})=>({id,days}));
      const days=listed.reduce((sum,l)=>sum+l.days,0);
      const previous=runs.rows.filter(row=>row.employeeId===id);
      if(mode==='VACATION' && previous.length)
        throw new ConflictException('Já existe folha mensal ou cálculo de férias para este vínculo na competência.');
      let paid:VacationPaid|undefined;
      if(mode==='MONTHLY'){
        if(previous.length>1||previous.some(row=>row.run_type!=='VACATION'||row.status!=='closed'))
          throw new ConflictException('Confira as folhas existentes e feche as férias antes da folha mensal.');
        if(previous[0]) {
          try { paid=vacationPaid(previous[0].id,previous[0].detail); }
          catch(error){throw new ConflictException((error as Error).message);}
        }
        if((paid?.days??0)!==days || (paid && listed.some(l=>!previous[0]?.detail?.leavePeriodIds?.includes(l.id))))throw new ConflictException('Calcule e feche as férias aprovadas da competência antes de processar a mensal.');
      }
      covered.set(id,{periods:listed.map(({id,startsOn,endsOn})=>({id,startsOn,endsOn})),days,absencePeriods,unpaid,ids:listed.map(l=>l.id),paid});
    }
    return covered;
  }
  // IRRF is due once on the whole receipt, so later months reuse the plan stored by the first one.
  private async vacationSplits(coverage:Awaited<ReturnType<EnginesService['vacationContext']>>,competence:string){
    const splits=new Map<string,{parts:VacationPart[];index:number;plan?:VacationTaxPlan;before?:VacationShift}>();
    for(const [employeeId,{periods}] of coverage){
      if(!periods.some(p=>p.startsOn.slice(0,7)!==p.endsOn.slice(0,7)))continue;
      if(periods.length>1)throw new ConflictException('Há mais de um período de férias na competência e um deles alcança outro mês. Calcule os recibos separadamente.');
      const period=periods[0]!,parts=vacationParts(period.startsOn,period.endsOn);
      const index=parts.findIndex(p=>p.competence===competence);
      const related=await this.db.query<{competence:string;plan:VacationTaxPlan|null;result:Parameters<typeof vacationShift>[1][number]['result']}>(`SELECT r.competence,i.result_payload AS result,i.result_payload->'incomeTaxPlan' AS plan
        FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        WHERE r.tenant_id=$1 AND i.employee_id=$2 AND r.run_type='VACATION' AND r.status<>'cancelled' AND r.competence<>$4
          AND i.result_payload->'leavePeriodIds' @> jsonb_build_array($3::text)`,[this.tenant(),employeeId,period.id,competence]);
      if(index===0){
        if(related.rowCount)throw new ConflictException('Já existe cálculo de um mês seguinte destas férias. Devolva-o para correção antes de recalcular o início.');
        splits.set(employeeId,{parts,index});
        continue;
      }
      const start=related.rows.find(r=>r.competence===parts[0]!.competence);
      if(!start)throw new ConflictException('Calcule primeiro as férias na competência de início, '+parts[0]!.competence+'. O IRRF incide sobre o recibo inteiro.');
      // Raises already taxed in the other months of this receipt.
      const before=start.plan?vacationShift(start.plan,related.rows.map(r=>({index:parts.findIndex(p=>p.competence===r.competence),result:r.result}))):undefined;
      splits.set(employeeId,{parts,index,plan:start.plan??undefined,before});
    }
    return splits;
  }
  async calculatePayroll(userId:string,input:{employerId:string;competence:string;rulePackCode:string;runType:'MONTHLY'|'COMPLEMENTARY';originalRunId?:string;employees:Array<{employeeId:string;advancePaidCents?:string|number;correctedSalaryCents?:string|number;dependentCount?:number;events:Array<{workDate?:string;rubricCode:string;quantityMilli?:number;unitRateCents?:string|number;valueCents?:string|number}>}>;includeApprovedTimeEntries?:boolean;workItemId?:string}){
    await this.openEmployerBooks(input.employerId,input.competence);
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':payroll:'+input.employerId.toLowerCase()]);
    assertValidCompetence(input.competence);const closed=await this.db.query(`SELECT id FROM payroll.period_closures WHERE tenant_id=$1 AND employer_id=$2 AND competence=$3`,[this.tenant(),input.employerId,input.competence]);if(closed.rowCount)throw new ConflictException('Payroll competence is closed.');const version=await this.activeRule({rulePackCode:input.rulePackCode,departmentCode:'PAYROLL',competence:input.competence});
    const ids=input.employees.map(x=>x.employeeId);if(!ids.length||new Set(ids).size!==ids.length)throw new BadRequestException('Employees must be a non-empty list without duplicates.');
    if(!['MONTHLY','COMPLEMENTARY'].includes(input.runType))throw new BadRequestException('Use the dedicated thirteenth, vacation or termination calculation endpoints for non-monthly payroll events.');
    if(input.runType==='MONTHLY'){
      const prior=await this.db.query(`SELECT 1 FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        WHERE r.tenant_id=$1 AND r.employer_id=$2 AND r.competence=$3 AND r.run_type='MONTHLY' AND r.status<>'cancelled' AND i.employee_id=ANY($4::uuid[]) LIMIT 1`,
        [this.tenant(),input.employerId,input.competence,ids]);
      if(prior.rowCount) throw new ConflictException('Já existe uma folha mensal para este colaborador e competência.');
    }
    if(input.runType==='COMPLEMENTARY'){
      if(input.employees.some(e=>Number(e.advancePaidCents??0)!==0))throw new BadRequestException('A folha complementar preserva o adiantamento da folha de origem.');
      if(!input.originalRunId || !isUUID(input.originalRunId)) throw new BadRequestException('Selecione o ID da folha mensal fechada.');
      const source=await this.db.query(`SELECT r.competence,e.input_payload,e.result_payload,e.rule_version_id,rv.rules_json
        FROM payroll.runs r JOIN engine.executions e ON e.tenant_id=r.tenant_id AND e.id=r.execution_id
        JOIN engine.rule_versions rv ON rv.tenant_id=e.tenant_id AND rv.id=e.rule_version_id
        WHERE r.tenant_id=$1 AND r.id=$2 AND r.employer_id=$3 AND r.run_type='MONTHLY' AND r.status='closed' AND r.competence<=$4 FOR UPDATE OF r`,
        [this.tenant(),input.originalRunId,input.employerId,input.competence]);
      const original=source.rows[0];
      if(!original || original.input_payload.rulePackCode!==input.rulePackCode) throw new ConflictException('Folha fechada e pacote de origem incompatíveis.');
      const duplicate=await this.db.query(`SELECT 1 FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        JOIN engine.executions e ON e.tenant_id=r.tenant_id AND e.id=r.execution_id
        WHERE r.tenant_id=$1 AND r.run_type='COMPLEMENTARY' AND r.status<>'cancelled' AND e.input_payload->>'originalRunId'=$2 AND i.employee_id=ANY($3::uuid[]) LIMIT 1`,[this.tenant(),input.originalRunId.toLowerCase(),ids]);
      if(duplicate.rowCount) throw new ConflictException('Complemento já registrado para essa folha e colaborador.');
      const pack=original.input_payload.effectivePack??original.rules_json;
      if(!original.input_payload.effectivePack && original.input_payload.collectiveAgreements?.length)throw new ConflictException('Folha antiga sem a memória de rubricas coletivas.');
      let result;
      try {
        if(input.employees.some(e=>e.events.some(v=>!original.rules_json.rubrics.some((r:{code:string})=>r.code===v.rubricCode)))) throw new Error('Use apenas eventos adicionais do pacote original.');
        result=calculateDifference(original.competence,original.result_payload,original.input_payload.employees,input.employees,pack);
      } catch(error){throw new BadRequestException(error instanceof Error?error.message:'Diferença inválida.');}
      const saved=await this.persistExecution(userId,{departmentCode:'PAYROLL',engineCode:'ORBE-PAYROLL-1',ruleVersionId:original.rule_version_id,workItemId:input.workItemId,
        competence:input.competence,payload:{...input,originalRunId:input.originalRunId.toLowerCase(),includeApprovedTimeEntries:false},result,status:'requires_review'});
      const run=await this.db.query(`INSERT INTO payroll.runs(tenant_id,employer_id,competence,run_type,execution_id,status,total_gross_cents,total_deductions_cents,total_net_cents,created_by)
        VALUES($1,$2,$3,'COMPLEMENTARY',$4,'requires_review',$5,$6,$7,$8) RETURNING id,status`,[this.tenant(),input.employerId,input.competence,saved.executionId,result.totalGrossCents,result.totalDeductionsCents,result.totalNetCents,userId]);
      for(const e of result.employees) await this.db.query(`INSERT INTO payroll.run_items(tenant_id,payroll_run_id,employee_id,result_payload,gross_cents,deductions_cents,net_cents) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7)`,
        [this.tenant(),requiredRow(run).id,e.employeeId,JSON.stringify(e),e.grossEarningsCents,e.totalDeductionsCents,e.netPayCents]);
      return {...saved,payrollRun:requiredRow(run),referenceCompetence:original.competence};
    }
    const rows=await this.db.query(`SELECT id,admission_date AS "admissionDate",monthly_salary_cents AS "monthlySalaryCents",category_code AS "categoryCode" FROM payroll.employees WHERE tenant_id=$1 AND employer_id=$2 AND id=ANY($3::uuid[]) AND status IN ('active','leave')`,[this.tenant(),input.employerId,ids]);if(rows.rowCount!==ids.length)throw new ConflictException('One or more employees do not belong to this employer or are not active.');
    const vacations=await this.vacationContext(input.employerId,ids,input.competence,'MONTHLY',version.rulesJson as PayrollRulePack);
    const timeEntries=input.includeApprovedTimeEntries?await this.db.query(`SELECT id,employee_id AS "employeeId",work_date::text AS "workDate",rubric_code AS "rubricCode",quantity_milli AS "quantityMilli",unit_rate_cents AS "unitRateCents" FROM payroll.time_entries WHERE tenant_id=$1 AND employee_id=ANY($2::uuid[]) AND work_date >= ($3||'-01')::date AND work_date < (($3||'-01')::date + interval '1 month') AND status='approved' ORDER BY work_date,id FOR UPDATE`,[this.tenant(),ids,input.competence]):{rows:[],rowCount:0};
    const competenceStart=`${input.competence}-01`;const year=Number(input.competence.slice(0,4)),month=Number(input.competence.slice(5));const competenceEnd=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
    const agreementRows=await this.db.query(`SELECT id,agreement_code AS "agreementCode",category_code AS "categoryCode",valid_from AS "validFrom",valid_to AS "validTo",rules_json AS rules FROM payroll.collective_agreements WHERE tenant_id=$1 AND employer_id=$2 AND status='active' AND valid_from<=$4::date AND valid_to>=$3::date ORDER BY agreement_code`,[this.tenant(),input.employerId,competenceStart,competenceEnd]);
    const agreementByCategory=new Map<string,any>();const agreementRubrics:any[]=[];const agreementReferences:any[]=[];for(const agreement of agreementRows.rows as any[]){const category=String(agreement.categoryCode).toUpperCase();if(agreementByCategory.has(category))throw new ConflictException(`Multiple active collective agreements cover category ${category} for this competence.`);agreementByCategory.set(category,agreement);agreementReferences.push({id:agreement.id,code:agreement.agreementCode,categoryCode:category});for(const rubric of (agreement.rules?.additionalRubrics??[])){if(agreementRubrics.some(x=>x.code===rubric.code))throw new ConflictException(`Duplicate collective-agreement payroll rubric ${rubric.code}; codes must be unique across active agreements.`);agreementRubrics.push({...(rubric.overtimeBase?{overtimeBase:true}:{}),minimumServiceMonths:rubric.minimumServiceMonths,repeatEveryMonths:rubric.repeatEveryMonths,maximumOccurrences:rubric.maximumOccurrences,code:rubric.code,description:rubric.description,nature:rubric.nature,method:'PERCENTAGE_OF_SALARY',rateBps:rubric.rateBps,incidences:rubric.incidences});}}
    const basePack=version.rulesJson as PayrollRulePack;const baseCodes=new Set(basePack.rubrics.map(x=>x.code));for(const rubric of agreementRubrics)if(baseCodes.has(rubric.code))throw new ConflictException(`Collective-agreement rubric ${rubric.code} conflicts with the active payroll rule pack.`);const effectivePack:PayrollRulePack={...basePack,rubrics:[...basePack.rubrics,...agreementRubrics]};
    const timeByEmployee=new Map<string,Array<{workDate:string;rubricCode:string;quantityMilli:number;unitRateCents?:string}>>();for(const entry of timeEntries.rows as any[]){const list=timeByEmployee.get(String(entry.employeeId))??[];list.push({workDate:String(entry.workDate),rubricCode:String(entry.rubricCode),quantityMilli:Number(entry.quantityMilli),...(entry.unitRateCents===null?{}:{unitRateCents:String(entry.unitRateCents)})});timeByEmployee.set(String(entry.employeeId),list);}
    const reserved = new Set(agreementRubrics.map(r=>r.code));
    const employeesById=new Map(rows.rows.map(row=>[row.id,row]));
    const effectiveEmployees=input.employees.map(e=>{
      const employee=employeesById.get(e.employeeId)!;
      if(employee.categoryCode==='PRO_LABORE')throw new ConflictException('Use a operação de pró-labore para o sócio.');
      const agreement=employee.categoryCode?agreementByCategory.get(employee.categoryCode.toUpperCase()):undefined;
      if(agreement && (agreement.validFrom>competenceStart || agreement.validTo<competenceEnd)) throw new ConflictException('Vigência coletiva parcial. Confirme o tratamento da competência antes de calcular.');
      const agreementEvents=(agreement?.rules?.additionalRubrics??[]).map((r:{code:string})=>({rubricCode:r.code}));
      const events=[...e.events,...(timeByEmployee.get(e.employeeId)??[])];
      if (events.some(event=>reserved.has(event.rubricCode))) throw new ConflictException('Rubricas coletivas são exclusivas da categoria e geradas automaticamente.');
      return { employeeId:e.employeeId,monthlySalaryCents:String(employee.monthlySalaryCents),
        absencePeriods:vacations.get(e.employeeId)?.absencePeriods,unpaid:vacations.get(e.employeeId)?.unpaid,vacation:vacations.get(e.employeeId)?.paid,dependentCount:e.dependentCount,advancePaidCents:e.advancePaidCents,admissionDate:employee.admissionDate,events:[...events,...agreementEvents] };
    });
    const engineInput={competence:input.competence,employees:effectiveEmployees};
    let result;
    try { result=calculatePayroll(engineInput,effectivePack); }
    catch(error) { throw new BadRequestException(error instanceof Error?error.message:'Invalid payroll data.'); }
    const effectivePayload={...input,effectivePack,employees:effectiveEmployees,collectiveAgreements:agreementReferences,consumedTimeEntryIds:(timeEntries.rows as any[]).map(x=>String(x.id))};const saved=await this.persistExecution(userId,{departmentCode:'PAYROLL',engineCode:'ORBE-PAYROLL-1',ruleVersionId:version.id,workItemId:input.workItemId,competence:input.competence,payload:effectivePayload,result,status:'requires_review'});
    const run=await this.db.query(`INSERT INTO payroll.runs(tenant_id,employer_id,competence,run_type,execution_id,status,total_gross_cents,total_deductions_cents,total_net_cents,created_by) VALUES($1,$2,$3,$4,$5,'requires_review',$6,$7,$8,$9) RETURNING id,status`,[this.tenant(),input.employerId,input.competence,input.runType,saved.executionId,result.totalGrossCents,result.totalDeductionsCents,result.totalNetCents,userId]);
    for(const employee of result.employees){await this.db.query(`INSERT INTO payroll.run_items(tenant_id,payroll_run_id,employee_id,result_payload,gross_cents,deductions_cents,net_cents) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7)`,[this.tenant(),requiredRow(run).id,employee.employeeId,JSON.stringify(employee),employee.grossEarningsCents,employee.totalDeductionsCents,employee.netPayCents]);}
    if((timeEntries.rows as any[]).length){await this.db.query(`UPDATE payroll.time_entries SET status='processed',payroll_run_id=$3 WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND status='approved'`,[this.tenant(),(timeEntries.rows as any[]).map(x=>x.id),requiredRow(run).id]);}
    return {...saved,payrollRun:run.rows[0],consumedTimeEntries:(timeEntries.rows as any[]).length,ruleVersion:{id:version.id,code:version.code,versionNumber:version.versionNumber}};
  }
  async calculateSpecialPayroll(userId:string,input:{employerId:string;competence:string;rulePackCode:string;runType:'THIRTEENTH'|'VACATION'|'TERMINATION'|'PRO_LABORE';employees:Array<SettlementInput & {automaticDates?:boolean;excludedMonths?:string;countThroughDate?:string;terminationDate?:string;grossCents?:string|number;otherContributionBaseCents?:string|number;installment?:'ADVANCE'|'FINAL';fgtsFineBaseCents?:string|number;avos?:number;days?:number;workedDays?:number;thirteenthAvos?:number;vacationDays?:number;noticeDays?:number;averageVariableCents?:string|number;terminationCode?:string}>;workItemId?:string}){
    await this.openEmployerBooks(input.employerId,input.competence);
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':payroll:'+input.employerId.toLowerCase()]);
    assertValidCompetence(input.competence);const closed=await this.db.query(`SELECT id FROM payroll.period_closures WHERE tenant_id=$1 AND employer_id=$2 AND competence=$3`,[this.tenant(),input.employerId,input.competence]);if(closed.rowCount)throw new ConflictException('Payroll competence is closed.');const version=await this.activeRule({rulePackCode:input.rulePackCode,departmentCode:'PAYROLL',competence:input.competence});const pack=version.rulesJson as Record<string,any>;
    const ids=input.employees.map(x=>x.employeeId);if(!ids.length||new Set(ids).size!==ids.length)throw new BadRequestException('Employees must be a non-empty list without duplicates.');
    const employees=await this.db.query(`SELECT id,admission_date::text AS "admissionDate",category_code AS "categoryCode",monthly_salary_cents AS "monthlySalaryCents" FROM payroll.employees WHERE tenant_id=$1 AND employer_id=$2 AND id=ANY($3::uuid[]) AND status IN ('active','leave') AND admission_date < (($4||'-01')::date + interval '1 month')`,[this.tenant(),input.employerId,ids,input.competence]);if(employees.rowCount!==ids.length)throw new ConflictException('One or more employees do not belong to this employer or are not eligible for the selected run.');
    type Staff={id:string;categoryCode:string|null;admissionDate:string;monthlySalaryCents:string};
    const byId=new Map((employees.rows as Staff[]).map(e=>[e.id,e]));
    const agreements:Agreement[]=input.runType==='PRO_LABORE'?[]:(await this.db.query(`SELECT id,agreement_code AS "agreementCode",
      category_code AS "categoryCode",valid_from::text AS "validFrom",valid_to::text AS "validTo",rules_json AS rules
      FROM payroll.collective_agreements WHERE tenant_id=$1 AND employer_id=$2 AND status='active'
        AND valid_from < (($3||'-01')::date+interval '1 month') AND valid_to >= ($3||'-01')::date`,
      [this.tenant(),input.employerId,input.competence])).rows as Agreement[];
    if(employees.rows.some(row=>(row.categoryCode==='PRO_LABORE')!==(input.runType==='PRO_LABORE'))) throw new ConflictException('Use a categoria PRO_LABORE exclusivamente para sócios.');
    if(input.runType==='PRO_LABORE'){
      const duplicate=await this.db.query(`SELECT 1 FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        WHERE r.tenant_id=$1 AND r.employer_id=$2 AND r.competence=$3 AND r.run_type='PRO_LABORE' AND r.status<>'cancelled' AND i.employee_id=ANY($4::uuid[]) LIMIT 1`,[this.tenant(),input.employerId,input.competence,ids]);
      if(duplicate.rowCount)throw new ConflictException('Já existe pró-labore para o sócio nesta competência.');
    }
    if(!['THIRTEENTH','VACATION','TERMINATION','PRO_LABORE'].includes(input.runType)) throw new BadRequestException('Invalid special payroll type.');
    if(input.runType==='THIRTEENTH'){
      const termination=await this.db.query(`SELECT 1 FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        WHERE r.tenant_id=$1 AND r.employer_id=$2 AND r.run_type='TERMINATION' AND r.status<>'cancelled' AND i.employee_id=ANY($3::uuid[]) LIMIT 1`,
        [this.tenant(),input.employerId,ids]);
      if(termination.rowCount)throw new ConflictException('Confira o 13º na rescisão já registrada.');
    }
    const coverage=input.runType==='VACATION'?await this.vacationContext(input.employerId,ids,input.competence,'VACATION'):undefined;
    const simulation=coverage!==undefined && [...coverage.values()].some(c=>c.ids.length===0);
    if(simulation && [...coverage!.values()].some(c=>c.ids.length>0))
      throw new ConflictException('Separe as férias aprovadas das simulações sem período aprovado.');
    const splits=coverage&&!simulation?await this.vacationSplits(coverage,input.competence):undefined;
    const advances=new Map<string,{runId:string;amount:string}>();
    if(input.runType==='THIRTEENTH'||input.runType==='TERMINATION'){
      const history=await this.db.query(`SELECT r.id,r.competence,r.status,i.employee_id AS "employeeId",
          i.result_payload->>'installment' AS installment,i.gross_cents::text AS amount
        FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        WHERE r.tenant_id=$1 AND r.employer_id=$2 AND left(r.competence,4)=left($3,4)
          AND r.run_type='THIRTEENTH' AND r.status<>'cancelled' AND i.employee_id=ANY($4::uuid[])`,
        [this.tenant(),input.employerId,input.competence,ids]);
      for(const h of history.rows){
        const current=input.employees.find(e=>e.employeeId===h.employeeId)!;
        if((input.runType==='THIRTEENTH'&&current.installment==='ADVANCE')||h.installment!=='ADVANCE'||advances.has(h.employeeId))
          throw new ConflictException('Já existe parcela de 13º incompatível para este vínculo no ano.');
        if(h.status!=='closed'||h.competence>input.competence)
          throw new ConflictException('Confira a competência e feche o adiantamento antes de quitar o 13º.');
        if(Number(current.advancePaidCents??0)!==0&&String(current.advancePaidCents)!==h.amount)
          throw new ConflictException('O valor informado difere da primeira parcela fechada.');
        advances.set(h.employeeId,{runId:h.id,amount:h.amount});
      }
    }
    if(input.runType==='TERMINATION'){
      const absence=await this.db.query(`SELECT 1 FROM payroll.leave_periods
        WHERE tenant_id=$1 AND employee_id=ANY($2::uuid[]) AND status IN ('requested','approved')
        AND ends_on>=($3||'-01')::date LIMIT 1`,[this.tenant(),ids,input.competence]);
      if(absence.rowCount)throw new ConflictException('Revise os afastamentos ou férias que coincidem com a rescisão ou são posteriores a ela.');
      const duplicate=await this.db.query(`SELECT 1 FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
        WHERE r.tenant_id=$1 AND r.employer_id=$2 AND (r.run_type='TERMINATION' OR (r.run_type IN ('MONTHLY','VACATION') AND r.competence>=$4)) AND r.status<>'cancelled'
          AND i.employee_id=ANY($3::uuid[]) LIMIT 1`,[this.tenant(),input.employerId,ids,input.competence]);
      if(duplicate.rowCount)throw new ConflictException('Existe rescisão, férias ou folha mensal incompatível com o desligamento. Revise saldos e incidências.');
    }
    const eventRules=pack.events??{};
    const calculateSpecial=()=>input.employees.map(employee=>{
      const staff=byId.get(employee.employeeId)!;
      if(employee.automaticDates!==undefined&&typeof employee.automaticDates!=='boolean')throw new Error('Confira a opção de cálculo por datas.');
      const payrollPack=version.rulesJson as PayrollRulePack;
      if(input.runType==='PRO_LABORE')return partnerNet({...employee,grossCents:employee.grossCents!},payrollPack,eventRules.proLabore);
      const collective=collectiveBase(staff,agreements,input.competence,input.runType);
      const salary=collective.remunerationCents;
      if(input.runType==='THIRTEENTH'){
        const advance=advances.get(employee.employeeId);
        const projection=employee.installment==='ADVANCE' && eventRules.thirteenth?.advanceProjection==='YEAR_END';
        const cutoff=employee.countThroughDate || (projection?input.competence.slice(0,4)+'-12-31':undefined);
        const calendar=employee.automaticDates?{
          ...eligibleMonths(staff.admissionDate,input.competence,cutoff,employee.excludedMonths),
          policy:employee.countThroughDate?'EXPLICIT_DATE':projection?'YEAR_END':'COMPETENCE',
          excludedMonths:employee.excludedMonths??''
        }:undefined;
        return {collective,calendar,advanceRunId:advance?.runId??null,...thirteenthNet({...employee,avos:calendar?.avos??employee.avos!,
          advancePaidCents:advance?.amount??employee.advancePaidCents??0},salary,payrollPack,eventRules.thirteenth)};
      }
      if(input.runType==='VACATION'){
        const leave=coverage!.get(employee.employeeId)!;
        if(leave.days && employee.days && employee.days!==leave.days)
          throw new ConflictException('O período aprovado tem '+leave.days+' dias na competência. Ajuste a quantidade.');
        if(!leave.days && !employee.days)throw new ConflictException('Sem férias aprovadas. Informe os dias para simular ou aprove o período antes de calcular.');
        const days=leave.days||employee.days!;
        const lastDay=new Date(Date.UTC(Number(input.competence.slice(0,4)),Number(input.competence.slice(5)),0)).getUTCDate();
        const eligible=staff.admissionDate.slice(0,7)===input.competence?lastDay-Number(staff.admissionDate.slice(-2))+1:lastDay;
        if(days>eligible)throw new ConflictException('Os dias de férias excedem os dias do vínculo na competência.');
        const split=splits?.get(employee.employeeId);
        const plan=split&&(split.index===0?vacationTaxPlan(employee,salary,payrollPack,eventRules.vacation,split.parts):split.plan);
        if(plan&&split.index&&Number(employee.alimonyCents??0)!==0)
          throw new ConflictException('A pensão destas férias foi informada na competência de início. Deixe o campo em zero.');
        return {collective,leavePeriodIds:leave.ids,
          ...vacationNet({...employee,days,...(plan?{tax:{plan,index:split.index,before:split.before}}:{})},salary,payrollPack,eventRules.vacation),
          ...(plan?{incomeTaxPlan:plan}:{}),
          ...(split&&!plan?{warnings:['A primeira parcela destas férias é anterior ao cálculo único do IRRF. Confira a retenção sobre o recibo inteiro.']}:{})};
      }
      const profile=eventRules.terminationProfiles?.find((p:TerminationProfile)=>p.code===employee.terminationCode);
      const terminationDate=employee.terminationDate??'';
      const calendar=terminationDates(staff.admissionDate,input.competence,terminationDate,employee.excludedMonths);
      const auto=employee.automaticDates===true;
      const workedDays=auto?calendar.workedDays:employee.workedDays!;
      if(workedDays>calendar.workedDays)throw new Error('Dias trabalhados acima do período do vínculo.');
      const thirteenthAvos=auto?calendar.annual.avos:employee.thirteenthAvos!;
      const noticeDays=auto&&profile?.noticeScale?noticePeriod(profile.noticeScale,calendar.years):employee.noticeDays!;
      const advance=advances.get(employee.employeeId);
      if(advance&&!profile?.components.some((c:{method:string})=>c.method==='THIRTEENTH_PRORATA'))
        throw new Error('O adiantamento de 13º precisa ser tratado no perfil rescisório.');
      return {collective,terminationDate,calendar,workedDays,noticeDays,thirteenthAvos,advanceRunId:advance?.runId??null,
        ...terminationNet({...employee,monthDays:new Date(Date.UTC(Number(input.competence.slice(0,4)),Number(input.competence.slice(5)),0)).getUTCDate(),workedDays,thirteenthAvos,advancePaidCents:advance?.amount??employee.advancePaidCents??0,
          vacationDays:employee.vacationDays!,noticeDays},salary,payrollPack,profile)};
    });
    let results;
    try { results=calculateSpecial(); }
    catch(error) {
      if(error instanceof ConflictException) throw error;
      throw new BadRequestException(error instanceof Error?error.message:'Invalid special payroll data.');
    }
    const totalGross=results.reduce((s,x)=>s+BigInt(x.totalEarningsCents),0n),totalDeductions=results.reduce((s,x)=>s+BigInt(x.totalDeductionsCents),0n),totalNet=results.reduce((s,x)=>s+BigInt(x.netCents),0n);const payload={...input};const output={engineCode:'ORBE-PAYROLL-1',runType:input.runType,competence:input.competence,employees:results,totalEmployerChargesCents:results.reduce((s,x)=>s+BigInt(x.totalEmployerChargesCents),0n).toString(),totalGrossCents:totalGross.toString(),totalDeductionsCents:totalDeductions.toString(),totalNetCents:totalNet.toString(),status:'CALCULATED',requiresTechnicalReview:true,requiresEmployerApproval:true};
    if(simulation)return {status:'preview',simulation:true,
      message:'Simulação de férias sem concessão aprovada. Nenhuma folha foi gravada.',
      result:{...output,status:'PREVIEW',requiresTechnicalReview:false,requiresEmployerApproval:false}};
    const saved=await this.persistExecution(userId,{departmentCode:'PAYROLL',engineCode:'ORBE-PAYROLL-1',ruleVersionId:version.id,workItemId:input.workItemId,competence:input.competence,payload,result:output,status:'requires_review'});const run=await this.db.query(`INSERT INTO payroll.runs(tenant_id,employer_id,competence,run_type,execution_id,status,total_gross_cents,total_deductions_cents,total_net_cents,created_by) VALUES($1,$2,$3,$4,$5,'requires_review',$6,$7,$8,$9) RETURNING id,status`,[this.tenant(),input.employerId,input.competence,input.runType,saved.executionId,totalGross.toString(),totalDeductions.toString(),totalNet.toString(),userId]);
    for(const item of results){await this.db.query(`INSERT INTO payroll.run_items(tenant_id,payroll_run_id,employee_id,result_payload,gross_cents,deductions_cents,net_cents) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7)`,[this.tenant(),requiredRow(run).id,item.employeeId,JSON.stringify(item),item.totalEarningsCents,item.totalDeductionsCents,item.netCents]);}return {...saved,payrollRun:run.rows[0],ruleVersion:{id:version.id,code:version.code,versionNumber:version.versionNumber}};
  }
  async calculateThirteenth(input:{remunerationCents:string|number;avos:number;annualDivisor:number}){return calculateThirteenth(input);}
  async calculateVacation(input:{monthlyRemunerationCents:string|number;days:number;additionalRateBps:number;divisor:number}){return calculateVacation(input);}
  async validateCorporateCase(userId:string,input:CorporateCaseInput & {establishmentId:string;rulePackCode:string;workItemId?:string}){
    const competence=input.openedAt.slice(0,7);const version=await this.activeRule({rulePackCode:input.rulePackCode,departmentCode:'CORPORATE',competence});const config=version.rulesJson as {requirements?:CorporateCaseInput['requirements']};if(!Array.isArray(config.requirements))throw new ConflictException('Corporate rule pack must contain a requirements array.');
    const establishment=await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.establishmentId]);if(!establishment.rowCount)throw new NotFoundException('Active establishment not found.');
    const documentIds=input.documents.map(x=>x.documentId);if(documentIds.length&&new Set(documentIds).size!==documentIds.length)throw new BadRequestException('Duplicate corporate document IDs are not allowed.');
    if (documentIds.length) await this.assertCorporateDocuments(documentIds);
    const documents=input.documents.map(x=>({requirementCode:x.requirementCode,documentId:x.documentId,validated:false}));
    const result=validateCorporateCase({...input,requirements:config.requirements,documents});const saved=await this.persistExecution(userId,{departmentCode:'CORPORATE',engineCode:'ORBE-CORPORATE-1',ruleVersionId:version.id,workItemId:input.workItemId,competence,payload:{...input,documents},result,status:'requires_review'});
    const caseCode=`SOC-${competence.replace('-','')}-${randomUUID().slice(0,8).toUpperCase()}`;const row=await this.db.query(`INSERT INTO corporate.cases(tenant_id,establishment_id,case_code,case_type,opened_at,execution_id,status,checklist_payload,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING id,case_code AS "caseCode",status`,[this.tenant(),input.establishmentId,caseCode,input.caseType,input.openedAt,saved.executionId,result.status==='PENDING_DOCUMENTS'?'pending_documents':'ready_review',JSON.stringify(result.checklist),userId]);
    for(const doc of documents){await this.db.query(`INSERT INTO corporate.case_documents(tenant_id,case_id,document_id,requirement_code,status) VALUES($1,$2,$3,$4,'received')`,[this.tenant(),requiredRow(row).id,doc.documentId,doc.requirementCode]);}
    await this.db.query(`INSERT INTO corporate.case_events(tenant_id,case_id,event_type,description,actor_user_id,metadata) VALUES($1,$2,'engine.validated','Checklist societário validado pelo motor determinístico; documentos aguardam revisão humana.',$3,$4::jsonb)`,[this.tenant(),requiredRow(row).id,userId,JSON.stringify({executionId:saved.executionId,blockers:result.blockers})]);return {...saved,corporateCase:row.rows[0]};
  }
  // The file name follows the access rules of the document library. Without access only the link and its status are returned.
  async listCorporateDocuments(caseId: string) {
    if (!isUUID(caseId)) throw new BadRequestException('Expected a case ID.');
    const found = await this.db.query('SELECT 1 FROM corporate.cases WHERE tenant_id=$1 AND id=$2', [this.tenant(), caseId]);
    if (!found.rowCount) throw new NotFoundException('Corporate case not found.');
    const { rows } = await this.db.query(`
      SELECT cd.document_id AS "documentId",cd.requirement_code AS "requirementCode",cd.status,cd.validated_at AS "validatedAt",
        CASE WHEN EXISTS (
          SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
          JOIN core.role_permissions rp ON rp.role_id=r.id JOIN core.permissions p ON p.id=rp.permission_id
          WHERE mr.tenant_id=d.tenant_id AND mr.user_id=core.current_user_id() AND p.code='documents.read' AND r.code<>'partner-operator'
            AND (d.department_code='GENERAL' OR mr.department_code IN ('ALL','ADMIN',d.department_code))
        ) AND (d.classification<>'sensitive' OR EXISTS (
          SELECT 1 FROM core.membership_roles m JOIN core.roles r ON r.id=m.role_id
          WHERE m.tenant_id=d.tenant_id AND m.user_id=core.current_user_id() AND r.code IN ('partner-admin','orbe-manager','orbe-coordinator')
        )) THEN d.file_name END AS "fileName"
      FROM corporate.case_documents cd JOIN docs.documents d ON d.tenant_id=cd.tenant_id AND d.id=cd.document_id
      WHERE cd.tenant_id=$1 AND cd.case_id=$2 ORDER BY cd.requirement_code,d.uploaded_at,d.id`, [this.tenant(), caseId]);
    return rows;
  }

  private async assertCorporateDocuments(documentIds: string[]) {
    if (documentIds.some(id => !isUUID(id))) throw new BadRequestException('Invalid GED document identifier.');
    const docs = await this.db.query(`
      SELECT d.id FROM docs.documents d
      WHERE d.tenant_id=$1 AND d.id=ANY($2::uuid[]) AND d.status='active'
        AND d.department_code IN ('GENERAL','CORPORATE')
        AND (d.classification <> 'sensitive' OR EXISTS (
          SELECT 1 FROM core.membership_roles m JOIN core.roles r ON r.id=m.role_id
          WHERE m.tenant_id=d.tenant_id AND m.user_id=core.current_user_id()
            AND r.code IN ('partner-admin','orbe-manager','orbe-coordinator')
        ))
      FOR SHARE OF d`, [this.tenant(), documentIds]);
    if (docs.rowCount !== documentIds.length) throw new NotFoundException('Corporate document unavailable.');
  }

  async attachCorporateDocument(userId: string, caseId: string, input: {documentId: string; requirementCode: string}) {
    if (!isUUID(caseId) || !isUUID(input?.documentId) || typeof input.requirementCode !== 'string') {
      throw new BadRequestException('Expected a case ID, document ID and requirement code.');
    }
    const current = await this.db.query<{status: string; checklist: Array<{requirementCode: string; documentCount: number}>}>(
      `SELECT status,checklist_payload AS checklist FROM corporate.cases WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
      [this.tenant(), caseId]
    );
    const row = current.rows[0];
    if (!row) throw new NotFoundException('Corporate case not found.');
    if (!['intake', 'pending_documents', 'ready_review'].includes(row.status)) {
      throw new ConflictException('Documents cannot be attached after submission or finalization.');
    }
    const requirementCode = input.requirementCode.trim();
    const item = row.checklist.find(entry => entry.requirementCode === requirementCode);
    if (!item) throw new BadRequestException('Unknown requirement for this corporate case.');
    await this.assertCorporateDocuments([input.documentId]);
    const result = await this.db.query(
      `INSERT INTO corporate.case_documents(tenant_id,case_id,document_id,requirement_code,status)
       VALUES ($1,$2,$3,$4,'received') ON CONFLICT DO NOTHING RETURNING document_id`,
      [this.tenant(),caseId,input.documentId,requirementCode]
    );
    if (!result.rowCount) throw new ConflictException('Document already linked to this case.');
    item.documentCount += 1;
    await this.db.query(
      `UPDATE corporate.cases SET checklist_payload=$3::jsonb,status='pending_documents' WHERE tenant_id=$1 AND id=$2`,
      [this.tenant(), caseId, JSON.stringify(row.checklist)]
    );
    const details = { documentId: input.documentId, requirementCode };
    await this.db.query(
      `INSERT INTO corporate.case_events(tenant_id,case_id,event_type,description,actor_user_id,metadata)
       VALUES ($1,$2,'document.received','Documento anexado para revisão.', $3,$4::jsonb)`,
      [this.tenant(),caseId,userId,JSON.stringify(details)]
    );
    await this.audit('corporate.document.received','corporate_case',caseId,details);
    return { caseId, ...details, status: 'pending_documents' };
  }

  async reviewCorporateDocument(userId:string,caseId:string,documentId:string,decision:'validated'|'rejected',notes?:string){
    if (!['validated','rejected'].includes(decision)) throw new BadRequestException('Invalid document review decision.');
    const link=await this.db.query(`SELECT cd.requirement_code AS "requirementCode",c.id,c.status AS "caseStatus" FROM corporate.case_documents cd JOIN corporate.cases c ON c.tenant_id=cd.tenant_id AND c.id=cd.case_id WHERE cd.tenant_id=$1 AND cd.case_id=$2 AND cd.document_id=$3 FOR UPDATE`,[this.tenant(),caseId,documentId]);if(!link.rowCount)throw new NotFoundException('Document is not linked to this corporate case.');if(!['intake','pending_documents','ready_review'].includes(requiredRow(link).caseStatus))throw new ConflictException('Documents cannot be reviewed after the corporate case has been submitted or finalized.');
    await this.db.query(`UPDATE corporate.case_documents SET status=$4,validated_by=$5,validated_at=CASE WHEN $4='validated' THEN now() ELSE NULL END WHERE tenant_id=$1 AND case_id=$2 AND document_id=$3`,[this.tenant(),caseId,documentId,decision,userId]);
    const req=await this.db.query(`SELECT checklist_payload FROM corporate.cases WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),caseId]);const checklist=(requiredRow(req).checklist_payload as Array<Record<string,any>>);const docs=await this.db.query(`SELECT requirement_code AS "requirementCode",status FROM corporate.case_documents WHERE tenant_id=$1 AND case_id=$2`,[this.tenant(),caseId]);
    const next:Array<Record<string,any>>=checklist.map(item=>{const related=docs.rows.filter((x:any)=>x.requirementCode===item.requirementCode);const validated=related.some((x:any)=>x.status==='validated');return {...item,validated,documentCount:related.length,missing:Boolean(item.required)&&!validated};});const blockers=next.filter(x=>x.missing).map(x=>String(x.requirementCode));const status=blockers.length||docs.rows.some(doc=>doc.status!=='validated')?'pending_documents':'ready_review';
    await this.db.query(`UPDATE corporate.cases SET checklist_payload=$3::jsonb,status=$4 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),caseId,JSON.stringify(next),status]);await this.db.query(`INSERT INTO corporate.case_events(tenant_id,case_id,event_type,description,actor_user_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[this.tenant(),caseId,`document.${decision}`,notes??`Documento ${decision}.`,userId,JSON.stringify({documentId,requirementCode:requiredRow(link).requirementCode,blockers})]);await this.audit(`corporate.document.${decision}`,'corporate_case',caseId,{documentId,blockers});return {caseId,documentId,decision,status,blockers};
  }
  async createFiscalDocumentBatch(userId:string,input:{establishmentId:string;competence:string;sourceCode?:'PORTAL'|'MANUAL'|'INTEGRATION'|'MIGRATION';documents:FiscalDocumentInput[]}){
    await this.openBooks(input.establishmentId,input.competence);
    let documents;
    try{documents=validateFiscalDocumentBatch(input.competence,input.documents);}
    catch(e){throw new BadRequestException(e instanceof Error?e.message:'Confira os documentos do lote.');}
    const closed=await this.db.query(`SELECT id FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),input.establishmentId,input.competence]);if(closed.rowCount)throw new ConflictException('Fiscal competence is closed.');
    const establishment=await this.db.query(`SELECT id,cnpj FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.establishmentId]);if(!establishment.rowCount)throw new NotFoundException('Active establishment not found.');
    const registration=String(requiredRow(establishment).cnpj).replace(/[^0-9a-z]/gi,'').toUpperCase();
    for(const doc of documents){
      const parties=[doc.issuerCnpj,doc.recipientCnpj].filter(Boolean).map(x=>String(x).replace(/[^0-9a-z]/gi,'').toUpperCase());
      if(parties.length===2&&!parties.includes(registration))throw new BadRequestException('O CNPJ da empresa não consta como emitente ou destinatário.');
    }
    const sourceIds=[...new Set(documents.map(x=>x.sourceDocumentId))];const sourceDocs=await this.db.query(`SELECT id,sha256 FROM docs.documents WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND status='active' AND scan_status='clean' FOR SHARE`,[this.tenant(),sourceIds]);if(sourceDocs.rowCount!==sourceIds.length)throw new NotFoundException('One or more source documents are missing, inactive or belong to another tenant.');
    const hashes=new Map(sourceDocs.rows.map(row=>[row.id,row.sha256]));
    if(documents.some(doc=>doc.contentHash.toLowerCase()!==hashes.get(doc.sourceDocumentId)))
      throw new ConflictException('O arquivo de origem não corresponde ao documento no GED.');
    const batch=await this.db.query(`INSERT INTO tax.fiscal_document_batches(tenant_id,establishment_id,competence,source_code,status,received_count,accepted_count,created_by) VALUES($1,$2,$3,$4,'received',$5,0,$6) RETURNING id,status,received_count AS "receivedCount"`,[this.tenant(),input.establishmentId,input.competence,input.sourceCode??'PORTAL',documents.length,userId]);
    await insertFiscalDocuments(this.db, this.tenant(), requiredRow(batch).id, input.establishmentId, userId, documents);
    await this.audit('fiscal.document_batch.created','fiscal_document_batch',requiredRow(batch).id,{competence:input.competence,count:documents.length,sourceCode:input.sourceCode??'PORTAL'});return batch.rows[0];
  }
  async listFiscalBatches(input:{establishmentId?:string;competence?:string}){const r=await this.db.query(`SELECT b.id,b.establishment_id AS "establishmentId",b.competence,b.source_code AS "sourceCode",b.status,b.received_count AS "receivedCount",b.accepted_count AS "acceptedCount",b.rejected_count AS "rejectedCount",b.created_at AS "createdAt" FROM tax.fiscal_document_batches b WHERE b.tenant_id=$1 AND ($2::uuid IS NULL OR b.establishment_id=$2) AND ($3::text IS NULL OR b.competence=$3) ORDER BY b.created_at DESC LIMIT 200`,[this.tenant(),input.establishmentId??null,input.competence??null]);return r.rows;}
  async listFiscalDocuments(input:{establishmentId?:string;competence?:string;batchId?:string}){const r=await this.db.query(`SELECT id,batch_id AS "batchId",establishment_id AS "establishmentId",source_document_id AS "sourceDocumentId",document_type AS "documentType",document_key AS "documentKey",integration.sieg_cancelled(tenant_id,establishment_id,document_key) AS cancelled,document_number AS "documentNumber",series,issued_at AS "issuedAt",competence,issuer_cnpj AS "issuerCnpj",recipient_cnpj AS "recipientCnpj",gross_amount_cents AS "grossAmountCents",tax_amount_cents AS "taxAmountCents",status,validation_message AS "validationMessage",created_at AS "createdAt" FROM tax.fiscal_documents WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2) AND ($3::text IS NULL OR competence=$3) AND ($4::uuid IS NULL OR batch_id=$4) ORDER BY issued_at DESC,created_at DESC LIMIT 500`,[this.tenant(),input.establishmentId??null,input.competence??null,input.batchId??null]);return r.rows;}
  async reviewFiscalDocument(userId:string,id:string,decision:'validated'|'rejected',message?:string,corrections?:unknown,siegReview?:unknown,remember?:unknown){if(!['validated','rejected'].includes(decision))throw new BadRequestException('Invalid fiscal document review decision.');
    const scope=await this.db.query('SELECT establishment_id,competence FROM tax.fiscal_documents WHERE tenant_id=$1 AND id=$2',[this.tenant(),id]);
    if(!scope.rowCount)throw new NotFoundException('Fiscal document not found.');
    await this.openBooks(requiredRow(scope).establishment_id,requiredRow(scope).competence);
    const doc=await this.db.query(`SELECT d.id,d.validation_message AS previous_message,d.document_type AS model,d.issued_at::text AS day,d.document_key AS key,EXISTS(SELECT 1 FROM integration.sieg_files s
      WHERE s.tenant_id=d.tenant_id AND s.establishment_id=d.establishment_id AND s.source_id=d.source_document_id
        AND s.document_key=d.document_key AND s.outcome='received') AS synced,
      d.normalized_payload AS payload,d.gross_amount_cents::text AS gross,d.batch_id AS "batchId",d.status,b.establishment_id AS "establishmentId",b.competence FROM tax.fiscal_documents d JOIN tax.fiscal_document_batches b ON b.tenant_id=d.tenant_id AND b.id=d.batch_id WHERE d.tenant_id=$1 AND d.id=$2 FOR UPDATE OF d`,[this.tenant(),id]);if(!doc.rowCount)throw new NotFoundException('Fiscal document not found.');
    let repeat=false,reopened=false;
    if(requiredRow(doc).status!=='received'){
      const previous=requiredRow(doc);
      if(previous.synced&&previous.status==='validated'&&decision==='validated'){
        const classify=await this.siegCatalog(previous.establishmentId,previous.competence);
        const now=classify(previous.model,previous.payload,previous.gross,previous.day,previous.key);
        repeat=!!now.pack&&!!now.version&&!!now.regime&&!currentReview(previous.payload.siegReview?.analysis,now.pack,now.version,now.regime);
      }
      const afterValidation=decision==='rejected'&&requiredRow(doc).status==='validated'&&await this.db.query(
        'SELECT 1 FROM tax.fiscal_documents WHERE tenant_id=$1 AND id=$2 AND integration.sieg_cancelled(tenant_id,establishment_id,document_key)',
        [this.tenant(),id]);
      // A person can correct a note already decided, with a reason, while the month is open and has no assessment.
      reopened=!repeat&&(!afterValidation||!afterValidation.rowCount);
      if(reopened){
        if(previous.status!=='validated'&&(previous.status!=='rejected'||decision!=='validated'))throw new ConflictException('Este documento não pode ser reaberto nesta situação.');
        if(!message?.trim())throw new ConflictException('O documento já foi conferido. Informe a justificativa para corrigir ou mudar a decisão.');
        if(previous.status==='validated'&&decision==='validated'&&corrections===undefined)throw new ConflictException('O documento já está validado. Altere algum dado antes de validar novamente.');
      }
      const used=await this.db.query("SELECT 1 FROM tax.assessments WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status<>'cancelled' LIMIT 1",
        [this.tenant(),requiredRow(doc).establishmentId,requiredRow(doc).competence]);
      if(used.rowCount)throw new ConflictException('Há apurações nesta competência. Devolva as apurações para correção antes de alterar o documento.');
      if(reopened)await this.audit('fiscal.document.reopened','fiscal_document',id,{from:previous.status,to:decision,previousMessage:previous.previous_message,reason:message,userId});
    }
    const closed=await this.db.query(`SELECT id FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),requiredRow(doc).establishmentId,requiredRow(doc).competence]);if(closed.rowCount)throw new ConflictException('Fiscal competence is closed.');if(decision==='rejected'&&!message?.trim())throw new BadRequestException('A rejection reason is required.');
    const lines=rememberInput.safeParse(remember??[]);
    if(!lines.success||(lines.data.length&&decision!=='validated'))throw new BadRequestException('Confira os itens que devem ser lembrados.');
    let remembered:{created:number;existing:number}|undefined;
    if(decision==='validated'){
      const event=await this.db.query('SELECT 1 FROM tax.fiscal_documents WHERE tenant_id=$1 AND id=$2 AND integration.sieg_cancelled(tenant_id,establishment_id,document_key)',[this.tenant(),id]);
      if(event.rowCount)throw new ConflictException('O SIEG registrou um cancelamento. Confira a origem e rejeite a nota cancelada.');
      const record=requiredRow(doc);
      const correction=corrections===undefined?undefined:applyCorrections(record.payload,corrections,message);
      const payload=correction?.payload??record.payload;
      const detail=documentItems(payload,String(record.gross));
      if(detail.cancelled||!detail.balanced)throw new ConflictException('Confira o cancelamento e o total dos itens antes de validar.');
      if(record.synced||lines.data.length){
        const classify=await this.siegCatalog(record.establishmentId,record.competence);
        const analysis=classify(record.model,record.payload,record.gross,record.day,record.key);
        const final=classify(record.model,payload,record.gross,record.day,record.key);
        const decisions=record.synced?confirmSieg(analysis,record.model,payload,record.gross,
          // The reason given to reopen the note also justifies each item.
          reopened?{key:analysis.key,reasons:Object.fromEntries(analysis.items.map(i=>[String(i.index),message!.trim().slice(0,1000)]))}:siegReview,final):[];
        if(lines.data.length){
          remembered=await proposeDecisions(this.db,this.tenant(),userId,lines.data,{id,establishmentId:record.establishmentId,model:record.model,key:record.key,
            day:record.day.slice(0,10),gross:record.gross,before:record.payload,after:payload,analysis,final,message,
            reasons:(siegReview as {reasons?:Record<string,string>}|undefined)?.reasons??{}});
          await this.audit('fiscal.product_decision.proposed','fiscal_document',id,remembered);
        }
        if(record.synced){
        if(record.status==='validated')await this.audit('fiscal.sieg.previous_review','fiscal_document',id,{review:record.payload.siegReview,message:record.previous_message});
        payload.siegReview={analysis,decisions,userId};
        await this.audit('fiscal.sieg.reviewed','fiscal_document',id,{analysisKey:analysis.key,version:analysis.version,pack:analysis.pack,decisions});
        }
      }
      if(correction||record.synced)await this.db.query('UPDATE tax.fiscal_documents SET normalized_payload=$3::jsonb WHERE tenant_id=$1 AND id=$2 AND status=$4',
        [this.tenant(),id,JSON.stringify(payload),record.status]);
      if(correction)await this.audit('fiscal.document.codes_corrected','fiscal_document',id,{changes:correction.changes,reason:message,userId});
    }
    await this.db.query(`UPDATE tax.fiscal_documents SET status=$3,validation_message=$4 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),id,decision,message??null]);const counts=await this.db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE status='validated')::int AS valid,count(*) FILTER(WHERE status='rejected')::int AS rejected,count(*) FILTER(WHERE status='received')::int AS pending FROM tax.fiscal_documents WHERE tenant_id=$1 AND batch_id=$2`,[this.tenant(),requiredRow(doc).batchId]);const c=requiredRow(counts);const batchStatus=Number(c.pending)>0?'received':Number(c.rejected)>0?(Number(c.valid)>0?'partially_rejected':'rejected'):'validated';await this.db.query(`UPDATE tax.fiscal_document_batches SET status=$3,accepted_count=$4,rejected_count=$5 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),requiredRow(doc).batchId,batchStatus,c.valid,c.rejected]);await this.audit(`fiscal.document.${decision}`,'fiscal_document',id,{batchId:requiredRow(doc).batchId,message:message??null});return {id,decision,batchStatus,counts:c,...(remembered?{remembered}:{})};}
  async createTaxObligation(userId:string,input:{establishmentId:string;competence:string;obligationCode:string;jurisdictionType:'FEDERAL'|'STATE'|'MUNICIPAL'|'OTHER';dueDate:string}){await this.openBooks(input.establishmentId,input.competence);assertValidCompetence(input.competence);if(!input.obligationCode?.trim()||!this.validDate(input.dueDate))throw new BadRequestException('Obligation code and a real due date are required.');const establishment=await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.establishmentId]);if(!establishment.rowCount)throw new NotFoundException('Active establishment not found.');const closed=await this.db.query(`SELECT id FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),input.establishmentId,input.competence]);if(closed.rowCount)throw new ConflictException('Fiscal competence is closed.');const r=await this.db.query(`INSERT INTO tax.obligations(tenant_id,establishment_id,competence,obligation_code,jurisdiction_type,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,establishment_id AS "establishmentId",competence,obligation_code AS "obligationCode",jurisdiction_type AS "jurisdictionType",due_date AS "dueDate",status`,[this.tenant(),input.establishmentId,input.competence,input.obligationCode.trim().toUpperCase(),input.jurisdictionType,input.dueDate,userId]);await this.audit('fiscal.obligation.created','tax_obligation',requiredRow(r).id,{});return r.rows[0];}
  async listTaxObligations(input:{establishmentId?:string;competence?:string;status?:string}){const r=await this.db.query(`SELECT id,establishment_id AS "establishmentId",competence,obligation_code AS "obligationCode",jurisdiction_type AS "jurisdictionType",due_date AS "dueDate",status,external_protocol AS "externalProtocol",prepared_document_id AS "preparedDocumentId",receipt_document_id AS "receiptDocumentId" FROM tax.obligations WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2) AND ($3::text IS NULL OR competence=$3) AND ($4::text IS NULL OR status=$4) ORDER BY due_date,id LIMIT 500`,[this.tenant(),input.establishmentId??null,input.competence??null,input.status??null]);return r.rows;}
  async transitionTaxObligation(userId:string,id:string,input:{status:'in_progress'|'prepared'|'reviewed'|'approved'|'transmitted'|'cancelled';preparedDocumentId?:string;receiptDocumentId?:string;externalProtocol?:string}){const row=await this.db.query(`SELECT id,status,created_by AS "createdBy",reviewed_by AS "reviewedBy",approved_by AS "approvedBy",establishment_id AS "establishmentId",competence FROM tax.obligations WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);if(!row.rowCount)throw new NotFoundException('Tax obligation not found.');const current=String(requiredRow(row).status);const closedPeriod=await this.db.query(`SELECT id FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`,[this.tenant(),requiredRow(row).establishmentId,requiredRow(row).competence]);if(closedPeriod.rowCount&&!(current==='approved'&&input.status==='transmitted'))throw new ConflictException('Fiscal competence is closed.');if(input.preparedDocumentId&&input.status!=='prepared')throw new BadRequestException('Prepared evidence can only be linked during preparation.');if((input.receiptDocumentId||input.externalProtocol)&&input.status!=='transmitted')throw new BadRequestException('A receipt and protocol belong to the transmission step.');const allowed:Record<string,string[]>={pending:['in_progress','cancelled'],in_progress:['prepared','cancelled'],prepared:['reviewed','in_progress','cancelled'],reviewed:['approved','in_progress'],approved:['transmitted'],overdue:['in_progress','cancelled']};if(!allowed[current]?.includes(input.status))throw new ConflictException(`Invalid tax obligation transition ${current} -> ${input.status}.`);if(input.status==='prepared'&&!input.preparedDocumentId)throw new BadRequestException('A prepared document is required for the prepared state.');if(input.status==='transmitted'&&(!input.externalProtocol?.trim()||!input.receiptDocumentId))throw new BadRequestException('Official transmission requires an external protocol and a receipt document reference.');if(input.status==='reviewed'&&requiredRow(row).createdBy===userId)throw new ForbiddenException('The preparer cannot review their own obligation.');if(input.status==='approved'&&(requiredRow(row).reviewedBy===userId||requiredRow(row).createdBy===userId))throw new ForbiddenException('The preparer and reviewer cannot approve the same obligation.');if(input.status==='transmitted'&&requiredRow(row).approvedBy===userId)throw new ForbiddenException('The approver cannot transmit the same obligation.');const docIds=[input.preparedDocumentId,input.receiptDocumentId].filter(Boolean);if(docIds.length){const docs=await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND status='active'`,[this.tenant(),docIds]);if(docs.rowCount!==new Set(docIds).size)throw new NotFoundException('Prepared or receipt document does not exist in this tenant.');}const r=await this.db.query(`UPDATE tax.obligations SET status=$3,prepared_document_id=COALESCE($4,prepared_document_id),receipt_document_id=COALESCE($5,receipt_document_id),external_protocol=COALESCE($6,external_protocol),reviewed_by=CASE WHEN $3='reviewed' THEN $7 ELSE reviewed_by END,approved_by=CASE WHEN $3='approved' THEN $7 ELSE approved_by END,transmitted_by=CASE WHEN $3='transmitted' THEN $7 ELSE transmitted_by END,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,external_protocol AS "externalProtocol"`,[this.tenant(),id,input.status,input.preparedDocumentId??null,input.receiptDocumentId??null,input.externalProtocol??null,userId]);await this.audit('fiscal.obligation.transitioned','tax_obligation',id,{from:current,to:input.status});return r.rows[0];}
  async fiscalGaps(establishmentId:string,competence:string){
    const records=await this.db.query<{id:string;invalid:boolean;exceeded:boolean|null;covered:string[];rules:FiscalRulePack['rules']|null;docs:BatchDocument[];regime:string}>(`
      SELECT b.id,
        b.status NOT IN ('validated','partially_rejected') OR count(d.id)<>b.received_count
          OR count(g.id) FILTER(WHERE d.status='validated')<>b.received_count-b.rejected_count
          OR bool_or(d.status<>'validated' AND (d.status<>'rejected' OR nullif(trim(d.validation_message),'') IS NULL)) AS invalid,
        jsonb_agg(jsonb_build_object('id',d.id,'status',d.status,'gross',d.gross_amount_cents::text,'payload',d.normalized_payload)) FILTER(WHERE d.status='validated') AS docs,
        coalesce(c.codes,ARRAY[]::text[]) AS covered,c.rules,c.regime,c.exceeded
      FROM tax.fiscal_document_batches b
      JOIN tax.fiscal_documents d ON d.tenant_id=b.tenant_id AND d.batch_id=b.id
      LEFT JOIN docs.documents g ON g.tenant_id=d.tenant_id AND g.id=d.source_document_id
        AND g.status='active' AND g.scan_status='clean' AND lower(g.sha256)=lower(d.content_hash)
      LEFT JOIN LATERAL (
        SELECT array_agg(x.result_payload->>'taxCode') AS codes,
          bool_or(x.input_payload->>'sublimitStatus'='EXCEEDED') FILTER(WHERE x.result_payload->>'taxCode'='DAS') AS exceeded,
          (jsonb_agg(v.rules_json->'rules' ORDER BY x.created_at))->0 AS rules,min(a.regime_code) AS regime
        FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
        JOIN engine.rule_versions v ON v.tenant_id=x.tenant_id AND v.id=x.rule_version_id
        WHERE a.tenant_id=b.tenant_id AND a.establishment_id=b.establishment_id AND a.competence=b.competence
          AND a.status IN ('approved','transmitted') AND x.input_payload->>'useBatchItems'='true'
          AND (a.document_batch_id=b.id OR x.input_payload->'coveredBatchIds' ? b.id::text)
      ) c ON true
      WHERE b.tenant_id=$1 AND b.establishment_id=$2 AND b.competence=$3 AND b.status<>'rejected'
      GROUP BY b.id,b.status,b.received_count,b.rejected_count,c.codes,c.rules,c.regime,c.exceeded ORDER BY b.id`,[this.tenant(),establishmentId,competence]);
    const gaps:string[]=[];
    for(const batch of records.rows){
      const label='Lote '+batch.id.slice(0,8);
      if(batch.invalid){gaps.push(label+' com documentos pendentes ou inválidos no GED');continue;}
      if(!batch.covered.length){gaps.push(label+' sem apuração aprovada');continue;}
      let lines;
      try{lines=batchItems(batch.docs,{});}
      catch{gaps.push(label+' com dados fiscais incompletos ou inconsistentes');continue;}
      const missing=new Set<string>();
      // ICMS, ISS and DIFAL follow what the approved DAS says about the company.
      const status=batch.exceeded?'EXCEEDED':'WITHIN' as const;
      const opposite=batch.covered.includes('DAS')?batch.covered.filter(code=>{
        const same=(batch.rules??[]).filter(r=>r.taxCode===code);
        return same.length&&same.every(r=>!appliesTo(r,status));
      }):[];
      if(opposite.length)gaps.push(label+' com '+opposite.join(', ')+' incompatível com a situação de ICMS e ISS informada no DAS');
      for(const rule of batch.rules??[]){
        if(!appliesTo(rule,status))continue;
        // Presumed and actual profit are assessed for the whole period, never by lot. See profitGaps.
        if(!rule.taxCode||!rule.match||['PRESUMPTIVE','ACTUAL_PROFIT','NO_INCIDENCE'].includes(rule.method)||batch.covered.includes(rule.taxCode)||transitionIssue(competence,batch.regime,rule.taxCode))continue;
        // An invoice without the class of IBS and CBS, or without the regime of the supplier, still needs the assessment.
        const reform=['IBS','CBS'].includes(rule.taxCode);
        // Without the state of destination nobody knows which rule applies, so the lot cannot close.
        if(lines.some(line=>Object.entries(rule.match!).every(([key,v])=>reform&&key!=='operation'||key==='destination'&&!line.metadata?.destination||
          (key==='regimeCode'?batch.regime:line.metadata?.[rule.taxCode==='IS'&&key==='taxClass'?'isClass':key])===v)))missing.add(rule.taxCode);
      }
      if(missing.size)gaps.push(label+' sem apuração de '+[...missing].join(', '));
    }
    return [...gaps,...await this.profitGaps(establishmentId,competence)];
  }
  // Presumed profit is due by calendar quarter: the last month needs an approved assessment when the quarter had matching operations.
  private async profitGaps(establishmentId:string,competence:string){
    const month=Number(competence.slice(5));
    if(month%3)return [];
    const quarter=[2,1,0].map(n=>competence.slice(0,5)+String(month-n).padStart(2,'0')),args=[this.tenant(),establishmentId,quarter];
    const packs=await this.db.query<{rules:FiscalRulePack['rules'];regime:string}>(`SELECT DISTINCT v.rules_json->'rules' AS rules,a.regime_code AS regime
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      JOIN engine.rule_versions v ON v.tenant_id=x.tenant_id AND v.id=x.rule_version_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=ANY($3::text[]) AND a.status IN ('approved','transmitted')`,args);
    const rules=packs.rows.flatMap(({rules,regime})=>(rules??[]).filter(r=>r.method==='PRESUMPTIVE'&&r.taxCode&&r.match).map(rule=>({rule,regime})));
    if(!rules.length)return [];
    const done=await this.db.query<{code:string}>(`SELECT DISTINCT x.result_payload->>'taxCode' AS code FROM tax.assessments a
      JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status IN ('approved','transmitted')`,[this.tenant(),establishmentId,competence]);
    const docs=await this.db.query<BatchDocument>(`SELECT id,'validated' AS status,gross_amount_cents::text AS gross,normalized_payload AS payload
      FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2 AND competence=ANY($3::text[]) AND status IN ('validated','posted')`,args);
    if(!docs.rowCount)return [];
    let lines;
    try{lines=batchItems(docs.rows,{});}catch{return ['Documentos do trimestre com dados fiscais incompletos ou inconsistentes'];}
    const missing=new Set(rules.filter(({rule,regime})=>!done.rows.some(d=>d.code===rule.taxCode)&&
      lines.some(line=>Object.entries(rule.match!).every(([key,v])=>(key==='regimeCode'?regime:line.metadata?.[key])===v))).map(({rule})=>rule.taxCode));
    return [...missing].map(code=>'Trimestre sem apuração consolidada aprovada de '+code);
  }

  /** Credit carried between months. `previews` adds what is on the screen and not recorded yet. */
  async fiscalBalances(establishmentId:string,month:string,previews:Movement[]=[]):Promise<Balance[]>{
    const args:[string,string,string]=[this.tenant(),establishmentId,month];
    const rows=await this.db.query<Movement>(`SELECT a.competence,upper(x.result_payload->>'taxCode') AS code,sum(a.total_tax_cents)::text AS debits,
        sum(coalesce((x.result_payload->>'totalCreditsCents')::numeric,0))::text AS credits
      FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
      WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence<=$3 AND a.status<>'cancelled' AND upper(x.result_payload->>'taxCode')=ANY($4::text[])
      GROUP BY 1,2`,[...args,balanceTaxes]);
    const closures=await this.db.query<{competence:string;balances:Balance[]|null}>(`SELECT competence,summary->'balances' AS balances
      FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence<=$3`,args);
    const settings=await this.db.query<{preferences:Record<string,string>}>('SELECT preferences FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2',args.slice(0,2));
    return taxBalances(month,[...rows.rows,...await advanceMovements(this.db,args),...previews],settings.rows[0]?.preferences,new Map(closures.rows.map(c=>[c.competence,c.balances])));
  }

  advances(establishmentId:string,month:string){return listAdvances(this.db,[this.tenant(),establishmentId,month]);}
  /** The month of the payment receives the credit, so its fiscal and accounting periods must be open. */
  private async openPayment(establishmentId:string,month:string){
    await this.openBooks(establishmentId,month);
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':fiscal:'+establishmentId.toLowerCase()]);
    const closed=await this.db.query('SELECT 1 FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3',[this.tenant(),establishmentId,month]);
    if(closed.rowCount)throw new ConflictException('O Fiscal de '+month.slice(5)+'/'+month.slice(0,4)+' já foi fechado, e o crédito desse mês não pode mudar.');
  }
  async payAdvance(userId:string,id:string,body:unknown,today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Bahia'})){
    if(!isUUID(id))throw new BadRequestException('Selecione a apuração.');
    const first=await findAdvance(this.db,this.tenant(),id),{month}=checkPayment(first,body,today);
    await this.openPayment(first.establishmentId,month);
    // Read again under the lock: somebody else may have registered the same payment.
    const advance=await findAdvance(this.db,this.tenant(),id),{paidOn,paidCents}=checkPayment(advance,body,today);
    const saved=await this.persistExecution(userId,{departmentCode:'FISCAL',engineCode:paymentEngine,ruleVersionId:advance.version,competence:month,
      payload:{establishmentId:advance.establishmentId,assessmentId:id,paidOn,paidCents},result:{taxCode:'ICMS',creditCents:paidCents},status:'calculated'});
    await this.audit('fiscal.advance.paid','tax_assessment',id,{paymentId:saved.executionId,paidOn,paidCents});
    return {id:saved.executionId,assessmentId:id,competence:month,creditCents:paidCents};
  }
  async undoAdvance(userId:string,id:string,reason:unknown){
    if(!isUUID(id))throw new BadRequestException('Selecione o pagamento.');
    if(typeof reason!=='string'||reason.trim().length<5||reason.length>1000)throw new BadRequestException('Informe o motivo para desfazer o registro.');
    const found=await this.db.query<{competence:string;company:string}>(`SELECT competence,input_payload->>'establishmentId' AS company FROM engine.executions
      WHERE tenant_id=$1 AND id=$2 AND department_code='FISCAL' AND engine_code=$3`,[this.tenant(),id,paymentEngine]);
    if(!found.rowCount)throw new NotFoundException('Pagamento não encontrado.');
    const {company,competence}=requiredRow(found);
    await this.openPayment(company,competence);
    const booked=await this.db.query(`SELECT 1 ${journalOf('$1','$2')} LIMIT 1`,[this.tenant(),id]);
    if(booked.rowCount)throw new ConflictException('Este crédito já foi levado ao Contábil. Poste e estorne o lançamento antes de desfazer o registro.');
    const done=await this.db.query("UPDATE engine.executions SET status='superseded' WHERE tenant_id=$1 AND id=$2 AND status='calculated'",[this.tenant(),id]);
    if(!done.rowCount)throw new ConflictException('Este registro já foi desfeito.');
    await this.audit('fiscal.advance.undone','engine_execution',id,{reason:reason.trim(),userId});
    return {id,status:'superseded'};
  }

  /** Credit of the paid partial anticipation: recoverable ICMS against the account where the anticipation was recorded. */
  async createAdvanceJournalDraft(userId:string,id:string,input:{icmsCreditAccount?:unknown;anticipationAccount?:unknown}){
    if(!isUUID(id))throw new BadRequestException('Selecione o pagamento.');
    const code=(value:unknown)=>typeof value==='string'?value.trim():'',debit=code(input?.icmsCreditAccount),credit=code(input?.anticipationAccount);
    if(!debit||!credit)throw new BadRequestException('Selecione a conta de ICMS a recuperar e a conta em que a antecipação foi lançada.');
    if(debit===credit)throw new BadRequestException('Use contas diferentes no débito e no crédito.');
    const read=async()=>requiredRow(await this.db.query<{company:string;competence:string;status:string;paidOn:string;cents:string;booked:boolean}>(`SELECT input_payload->>'establishmentId' AS company,competence,status,
        input_payload->>'paidOn' AS "paidOn",result_payload->>'creditCents' AS cents,EXISTS(SELECT 1 ${journalOf('$1','$2')}) AS booked
      FROM engine.executions WHERE tenant_id=$1 AND id=$2::uuid AND department_code='FISCAL' AND engine_code=$3`,[this.tenant(),id,paymentEngine]).then(r=>{if(!r.rowCount)throw new NotFoundException('Pagamento não encontrado.');return r;}));
    await this.openBooks((await read()).company,(await read()).competence);
    // Read again under the lock: the payment may have been undone or booked meanwhile.
    const payment=await read();
    if(payment.status!=='calculated')throw new ConflictException('Este pagamento foi desfeito e não gera crédito.');
    if(payment.booked)throw new ConflictException('O crédito deste pagamento já tem lançamento contábil.');
    const result=await this.validateJournal(userId,{competence:payment.competence,entryDate:payment.paidOn,establishmentId:payment.company,
      description:`Crédito de ICMS da antecipação parcial paga — pagamento ${id}`,lines:buildFiscalJournalLines({amountCents:payment.cents,debitAccountCode:debit,creditAccountCode:credit})});
    await this.db.query('UPDATE accounting.journal_entries SET source_type=$3,source_reference=$4 WHERE tenant_id=$1 AND id=$2',[this.tenant(),result.journalEntry.id,creditJournal,id]);
    await this.audit('accounting.source_posting.created','source_posting',result.journalEntry.id,{sourceType:creditJournal,sourceId:id});
    return {...result,sourceType:creditJournal,sourceId:id};
  }

  async closeFiscalPeriod(userId:string,input:{establishmentId:string;competence:string}){
    await this.openBooks(input.establishmentId,input.competence);
    await this.checkSiegEvents(input.establishmentId,input.competence);
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':fiscal:'+input.establishmentId.toLowerCase()]);
    assertValidCompetence(input.competence);
    const gaps=await this.fiscalGaps(input.establishmentId,input.competence);
    if(gaps.length)throw new ConflictException(gaps.join('. ')+'. Revise os documentos e apure os lotes antes de fechar.');
    const blockers = await this.db.query<{ documents:number; assessments:number; obligations:number }>(
      `SELECT
        (SELECT count(*) FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status NOT IN ('validated','posted') AND NOT (status='rejected' AND nullif(trim(validation_message),'') IS NOT NULL))::int AS documents,
        (SELECT count(*) FROM tax.assessments WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status NOT IN ('approved','transmitted','cancelled'))::int AS assessments,
        (SELECT count(*) FROM tax.obligations WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status NOT IN ('approved','transmitted','cancelled'))::int AS obligations`,
      [this.tenant(),input.establishmentId,input.competence]
    );
    const b = blockers.rows[0];
    if (!b) throw new ConflictException("Could not verify period closure prerequisites.");
    if (b.documents !== 0 ||
        b.assessments !== 0 ||
        b.obligations !== 0) {
      throw new ConflictException(`Fiscal close blocked: ${b.documents} documents, ${b.assessments} assessments and ${b.obligations} obligations remain unresolved.`);
    }
    const balances=await this.fiscalBalances(input.establishmentId,input.competence);
    const open=balances.filter(row=>row.waiting.length);
    if(open.length)throw new ConflictException('O saldo credor de '+open.map(row=>row.code).join(', ')+' vem de mês ainda aberto. Feche antes: '+
      [...new Set(open.flatMap(row=>row.waiting))].sort().map(m=>m.slice(5)+'/'+m.slice(0,4)).join(', ')+'.');
    const r = await this.db.query(`INSERT INTO tax.period_closures(tenant_id,establishment_id,competence,summary,closed_by) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id,competence,status,closed_at AS "closedAt"`,[this.tenant(),input.establishmentId,input.competence,JSON.stringify({...b,balances}),userId]);
    await this.audit('fiscal.period.closed','tax_period',requiredRow(r).id,{establishmentId:input.establishmentId,competence:input.competence});
    return r.rows[0];
  }
  async closeAccountingPeriod(userId:string,input:{establishmentId:string;competence:string}){
    assertValidCompetence(input.competence);
    await this.openBooks(input.establishmentId,input.competence);
    const pending=await pendingSources(this.db,input);
    if(pending.fiscal||pending.payroll)throw new ConflictException('Antes do Contábil, confira e feche '+
      [pending.fiscal?'o Fiscal':'',pending.payroll?'a folha de Pessoal':''].filter(Boolean).join(' e ')+'.');
    const reports=await statementReviews(this.db,input);
    if(reports.some(r=>r.stale))throw new ConflictException('Demonstração desatualizada. Gere e aprove nova versão antes do fechamento.');
    if((await reconciliationReviews(this.db,input)).some(r=>r.stale))
      throw new ConflictException('Conciliação sem correspondência com o razão atual. Substitua e revise antes do fechamento.');
    const blockers = await this.db.query<{ journals:number; reconciliations:number; pendingDepreciations:number; unpostedDepreciations:number; unpostedFiscalAssessments:number; unpostedPayrollRuns:number; unpostedAdvanceCredits:number; pendingExecutions:number; debits:string; credits:string }>(
      `SELECT
        (SELECT count(*) FROM accounting.journal_entries WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status NOT IN ('posted','reversed'))::int AS journals,
        (SELECT count(*) FROM accounting.reconciliation_runs r JOIN engine.executions x ON x.tenant_id=r.tenant_id AND x.id=r.execution_id
          WHERE r.tenant_id=$1 AND r.establishment_id=$2 AND r.competence=$3 AND r.status='requires_review' AND x.status<>'superseded')::int AS reconciliations,
        (SELECT count(*) FROM accounting.depreciation_runs dr JOIN accounting.fixed_assets fa ON fa.tenant_id=dr.tenant_id AND fa.id=dr.asset_id WHERE dr.tenant_id=$1 AND fa.establishment_id=$2 AND dr.competence=$3 AND dr.status IN ('legacy_applied','requires_review'))::int AS "pendingDepreciations",
        (SELECT count(*) FROM accounting.depreciation_runs dr JOIN accounting.fixed_assets fa ON fa.tenant_id=dr.tenant_id AND fa.id=dr.asset_id WHERE dr.tenant_id=$1 AND fa.establishment_id=$2 AND dr.competence=$3 AND dr.status='approved' AND dr.depreciation_cents>0 AND NOT EXISTS(SELECT 1 FROM accounting.source_postings sp JOIN accounting.journal_entries je ON je.tenant_id=sp.tenant_id AND je.id=sp.journal_entry_id WHERE sp.tenant_id=dr.tenant_id AND sp.source_type='DEPRECIATION_RUN' AND sp.source_id=dr.id AND je.status='posted'))::int AS "unpostedDepreciations",
        (SELECT count(*) FROM tax.assessments a JOIN engine.executions ex ON ex.tenant_id=a.tenant_id AND ex.id=a.execution_id WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status='approved' AND COALESCE((ex.result_payload->>'netTaxCents')::bigint,a.total_tax_cents)<>0 AND NOT EXISTS(SELECT 1 FROM accounting.source_postings sp JOIN accounting.journal_entries je ON je.tenant_id=sp.tenant_id AND je.id=sp.journal_entry_id WHERE sp.tenant_id=a.tenant_id AND sp.source_type='FISCAL_ASSESSMENT' AND sp.source_id=a.id AND je.status='posted'))::int AS "unpostedFiscalAssessments",
        (SELECT count(*) FROM payroll.runs pr JOIN payroll.employers pe ON pe.tenant_id=pr.tenant_id AND pe.id=pr.employer_id JOIN engine.executions ex ON ex.tenant_id=pr.tenant_id AND ex.id=pr.execution_id WHERE pr.tenant_id=$1 AND pe.establishment_id=$2 AND pr.competence=$3 AND pr.status='closed' AND (pr.total_gross_cents+pr.total_deductions_cents+COALESCE((ex.result_payload->>'totalEmployerChargesCents')::bigint,0))>0 AND NOT EXISTS(SELECT 1 FROM accounting.source_postings sp JOIN accounting.journal_entries je ON je.tenant_id=sp.tenant_id AND je.id=sp.journal_entry_id WHERE sp.tenant_id=pr.tenant_id AND sp.source_type='PAYROLL_RUN' AND sp.source_id=pr.id AND je.status='posted'))::int AS "unpostedPayrollRuns",
        (SELECT count(*) ${creditSources} AND NOT EXISTS(SELECT 1 ${journalOf('p.tenant_id','p.id')} AND j.status='posted'))::int AS "unpostedAdvanceCredits",
        (SELECT count(*) FROM engine.executions x WHERE x.tenant_id=$1 AND x.department_code='ACCOUNTING' AND x.competence=$3 AND x.status='requires_review' AND (lower(x.input_payload->>'establishmentId')=$2::uuid::text OR x.work_item_id IN (SELECT id FROM ops.work_items WHERE tenant_id=$1 AND establishment_id=$2) OR EXISTS (SELECT 1 FROM accounting.depreciation_runs dr JOIN accounting.fixed_assets fa ON fa.tenant_id=dr.tenant_id AND fa.id=dr.asset_id WHERE dr.tenant_id=x.tenant_id AND dr.execution_id=x.id AND fa.establishment_id=$2)))::int AS "pendingExecutions",
        (SELECT COALESCE(sum(l.debit_cents),0)::text FROM accounting.journal_lines l JOIN accounting.journal_entries e ON e.tenant_id=l.tenant_id AND e.id=l.journal_entry_id WHERE l.tenant_id=$1 AND e.establishment_id=$2 AND e.competence=$3 AND e.status='posted') AS debits,
        (SELECT COALESCE(sum(l.credit_cents),0)::text FROM accounting.journal_lines l JOIN accounting.journal_entries e ON e.tenant_id=l.tenant_id AND e.id=l.journal_entry_id WHERE l.tenant_id=$1 AND e.establishment_id=$2 AND e.competence=$3 AND e.status='posted') AS credits`,
      [this.tenant(),input.establishmentId,input.competence]
    );
    const b = blockers.rows[0];
    if (!b) throw new ConflictException("Could not verify period closure prerequisites.");
    if (b.journals !== 0 ||
        b.reconciliations !== 0 ||
        b.pendingDepreciations !== 0 ||
        b.unpostedDepreciations !== 0 ||
        b.unpostedFiscalAssessments !== 0 ||
        b.unpostedPayrollRuns !== 0 ||
        b.unpostedAdvanceCredits !== 0 ||
        b.pendingExecutions !== 0 ||
        b.debits !== b.credits) {
      throw new ConflictException(`Accounting close blocked: ${b.journals} unposted journals, ${b.reconciliations} unresolved reconciliations, ${b.pendingExecutions} pending engine reviews, ${b.pendingDepreciations} depreciations awaiting approval, ${b.unpostedDepreciations} approved depreciations without posted journal, ${b.unpostedFiscalAssessments} approved fiscal assessments without posted journal, ${b.unpostedPayrollRuns} closed payroll runs without posted journal and ${b.unpostedAdvanceCredits} paid anticipation credits without posted journal; debits ${b.debits}, credits ${b.credits}.`);
    }
    const r = await this.db.query(`INSERT INTO accounting.period_closures(tenant_id,establishment_id,competence,summary,closed_by) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id,competence,status,closed_at AS "closedAt"`,[this.tenant(),input.establishmentId,input.competence,JSON.stringify(b),userId]);
    await this.audit('accounting.period.closed','accounting_period',requiredRow(r).id,{establishmentId:input.establishmentId,competence:input.competence});
    return r.rows[0];
  }
  async reverseJournal(userId:string,id:string,input:{entryDate:string;reason:string}){if(!this.validDate(input.entryDate)||!input.reason?.trim())throw new BadRequestException('A real reversal date and reason are required.');const original=await this.db.query(`SELECT id,entry_number AS "entryNumber",entry_date AS "entryDate",establishment_id AS "establishmentId",competence,description,status,total_debits_cents AS "debits",total_credits_cents AS "credits" FROM accounting.journal_entries WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);if(!original.rowCount)throw new NotFoundException('Journal entry not found.');if(requiredRow(original).status!=='posted')throw new ConflictException('Only posted journal entries can be reversed.');const exists=await this.db.query(`SELECT id FROM accounting.journal_reversals WHERE tenant_id=$1 AND original_entry_id=$2`,[this.tenant(),id]);if(exists.rowCount)throw new ConflictException('This journal entry already has a reversal.');const lines=await this.db.query<{ accountCode:string; description?:string; debitCents:string; creditCents:string; documentReference?:string }>(`SELECT account_code AS "accountCode",description,debit_cents AS "creditCents",credit_cents AS "debitCents",document_reference AS "documentReference" FROM accounting.journal_lines WHERE tenant_id=$1 AND journal_entry_id=$2 ORDER BY line_number`,[this.tenant(),id]);const result=await this.validateJournal(userId,{competence:input.entryDate.slice(0,7),entryDate:input.entryDate,description:`ESTORNO ${requiredRow(original).entryNumber}: ${input.reason.trim()}`,establishmentId:requiredRow(original).establishmentId,lines:lines.rows});const reversalId=result.journalEntry.id;await this.db.query(`UPDATE accounting.journal_entries SET source_type='reversal',source_reference=$3 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),reversalId,id]);await this.db.query(`INSERT INTO accounting.journal_reversals(tenant_id,original_entry_id,reversal_entry_id,reason,created_by) VALUES($1,$2,$3,$4,$5)`,[this.tenant(),id,reversalId,input.reason.trim(),userId]);await this.audit('accounting.journal.reversal_created','journal_entry',id,{reversalEntryId:reversalId,reason:input.reason.trim()});return {originalEntryId:id,reversalEntry:result.journalEntry,status:'validated',approvalRequired:true,postingRequired:true};}
  async createFiscalJournalDraft(userId:string,id:string,input:{entryDate:string;debitAccountCode:string;creditAccountCode:string;creditDebitAccountCode?:string;creditCreditAccountCode?:string}){const source=await this.db.query(`SELECT a.id,a.establishment_id AS "establishmentId",a.competence,a.total_tax_cents AS "grossTaxCents",COALESCE((e.result_payload->>'netTaxCents')::bigint,a.total_tax_cents)::text AS "netTaxCents",a.status FROM tax.assessments a JOIN engine.executions e ON e.tenant_id=a.tenant_id AND e.id=a.execution_id WHERE a.tenant_id=$1 AND a.id=$2`,[this.tenant(),id]);if(!source.rowCount)throw new NotFoundException('Fiscal assessment not found.');if(requiredRow(source).status!=='approved')throw new ConflictException('Only an approved fiscal assessment can be integrated into accounting.');if(!this.validDate(input.entryDate)||input.entryDate.slice(0,7)!==requiredRow(source).competence)throw new BadRequestException('The fiscal journal entry date must belong to the assessment competence.');await this.openBooks(requiredRow(source).establishmentId,requiredRow(source).competence);await this.checkSiegReview(requiredRow(source).establishmentId,requiredRow(source).competence);await this.checkSiegEvents(requiredRow(source).establishmentId,requiredRow(source).competence);const existing=await this.db.query(`SELECT journal_entry_id AS "journalEntryId" FROM accounting.source_postings WHERE tenant_id=$1 AND source_type='FISCAL_ASSESSMENT' AND source_id=$2`,[this.tenant(),id]);if(existing.rowCount)throw new ConflictException('Fiscal assessment already has an accounting journal draft.');const net=BigInt(requiredRow(source).netTaxCents);if(net===0n)throw new ConflictException('A zero net tax assessment does not require an accounting journal.');const abs=net<0n?-net:net;if(net<0n&&(!input.creditDebitAccountCode?.trim()||!input.creditCreditAccountCode?.trim()))throw new BadRequestException('A net tax credit requires explicit creditDebitAccountCode and creditCreditAccountCode mappings.');const lines=buildFiscalJournalLines({amountCents:abs.toString(),debitAccountCode:net>0n?input.debitAccountCode:input.creditDebitAccountCode!,creditAccountCode:net>0n?input.creditAccountCode:input.creditCreditAccountCode!});const result=await this.validateJournal(userId,{competence:requiredRow(source).competence,entryDate:input.entryDate,description:`Integração fiscal — apuração ${id} (${net>0n?'tributo líquido a recolher':'crédito fiscal líquido'})`,establishmentId:requiredRow(source).establishmentId,lines});await this.db.query(`UPDATE accounting.journal_entries SET source_type='FISCAL_ASSESSMENT',source_reference=$3 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),result.journalEntry.id,id]);await this.db.query(`INSERT INTO accounting.source_postings(tenant_id,source_type,source_id,journal_entry_id,created_by) VALUES($1,'FISCAL_ASSESSMENT',$2,$3,$4)`,[this.tenant(),id,result.journalEntry.id,userId]);await this.audit('accounting.source_posting.created','source_posting',result.journalEntry.id,{sourceType:'FISCAL_ASSESSMENT',sourceId:id});return {...result,sourceType:'FISCAL_ASSESSMENT',sourceId:id};}
  async createPayrollJournalDraft(userId:string,id:string,input:{entryDate:string;advanceAccount?:string;salaryExpenseAccount:string;employerChargeExpenseAccount:string;netPayableAccount:string;deductionsPayableAccount:string;employerChargesPayableAccount:string}){const source=await this.db.query(`SELECT pr.id,pr.competence,pr.status,
    (SELECT coalesce(sum(i.gross_cents),0)::text FROM payroll.run_items i WHERE i.tenant_id=pr.tenant_id AND i.payroll_run_id=pr.id
      AND pr.run_type='THIRTEENTH' AND i.result_payload->>'installment'='ADVANCE') AS "granted",
    (SELECT coalesce(sum((i.result_payload->>'advancePaidCents')::numeric),0)::text FROM payroll.run_items i
      WHERE i.tenant_id=pr.tenant_id AND i.payroll_run_id=pr.id) AS "settled",
    pr.total_gross_cents AS "grossCents",pr.total_deductions_cents AS "deductionsCents",pr.total_net_cents AS "netCents",e.result_payload->>'totalEmployerChargesCents' AS "employerChargesCents",employer.establishment_id AS "establishmentId" FROM payroll.runs pr JOIN payroll.employers employer ON employer.tenant_id=pr.tenant_id AND employer.id=pr.employer_id JOIN engine.executions e ON e.tenant_id=pr.tenant_id AND e.id=pr.execution_id WHERE pr.tenant_id=$1 AND pr.id=$2`,[this.tenant(),id]);if(!source.rowCount)throw new NotFoundException('Payroll run not found.');if(requiredRow(source).status!=='closed')throw new ConflictException('Only a closed payroll run can be integrated into accounting.');if(!this.validDate(input.entryDate)||input.entryDate.slice(0,7)!==requiredRow(source).competence)throw new BadRequestException('The payroll journal entry date must belong to the payroll competence.');const existing=await this.db.query(`SELECT journal_entry_id AS "journalEntryId" FROM accounting.source_postings WHERE tenant_id=$1 AND source_type='PAYROLL_RUN' AND source_id=$2`,[this.tenant(),id]);if(existing.rowCount)throw new ConflictException('Payroll run already has an accounting journal draft.');
    const {granted,settled}=requiredRow(source);
    if((BigInt(granted)||BigInt(settled))&&!input.advanceAccount?.trim())throw new BadRequestException('Informe a conta de adiantamentos.');
    const lines=buildPayrollJournalLines({...input,advanceGrantedCents:granted,advanceSettledCents:settled,grossCents:requiredRow(source).grossCents,deductionsCents:requiredRow(source).deductionsCents,netCents:requiredRow(source).netCents,employerChargesCents:requiredRow(source).employerChargesCents??'0'});const result=await this.validateJournal(userId,{competence:requiredRow(source).competence,entryDate:input.entryDate,description:`Integração da folha — processamento ${id}`,establishmentId:requiredRow(source).establishmentId,lines});await this.db.query(`UPDATE accounting.journal_entries SET source_type='PAYROLL_RUN',source_reference=$3 WHERE tenant_id=$1 AND id=$2`,[this.tenant(),result.journalEntry.id,id]);await this.db.query(`INSERT INTO accounting.source_postings(tenant_id,source_type,source_id,journal_entry_id,created_by) VALUES($1,'PAYROLL_RUN',$2,$3,$4)`,[this.tenant(),id,result.journalEntry.id,userId]);await this.audit('accounting.source_posting.created','source_posting',result.journalEntry.id,{sourceType:'PAYROLL_RUN',sourceId:id});return {...result,sourceType:'PAYROLL_RUN',sourceId:id};}
  async createTimeEntry(userId:string,employeeId:string,input:{workDate:string;rubricCode:string;quantityMilli:number;unitRateCents?:string|number;sourceDocumentId?:string;notes?:string}){validateTimeEntry(input);const employee=await this.db.query(`SELECT id,employer_id AS "employerId" FROM payroll.employees WHERE tenant_id=$1 AND id=$2 AND status IN ('active','leave')`,[this.tenant(),employeeId]);if(!employee.rowCount)throw new NotFoundException('Active employee not found.');const competence=input.workDate.slice(0,7);
    await this.openEmployerBooks(requiredRow(employee).employerId,competence);
    const closed=await this.db.query(`SELECT id FROM payroll.period_closures WHERE tenant_id=$1 AND employer_id=$2 AND competence=$3`,[this.tenant(),requiredRow(employee).employerId,competence]);if(closed.rowCount)throw new ConflictException('Payroll competence is closed.');if(input.sourceDocumentId){const doc=await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.sourceDocumentId]);if(!doc.rowCount)throw new NotFoundException('Source document not found.');}const r=await this.db.query(`INSERT INTO payroll.time_entries(tenant_id,employee_id,work_date,rubric_code,quantity_milli,unit_rate_cents,source_document_id,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,employee_id AS "employeeId",work_date AS "workDate",rubric_code AS "rubricCode",quantity_milli AS "quantityMilli",unit_rate_cents AS "unitRateCents",status`,[this.tenant(),employeeId,input.workDate,input.rubricCode,input.quantityMilli,input.unitRateCents??null,input.sourceDocumentId??null,input.notes??null,userId]);await this.audit('payroll.time_entry.created','payroll_time_entry',requiredRow(r).id,{});return r.rows[0];}
  async listTimeEntries(input:{employeeId?:string;employerId?:string;competence?:string;status?:string}){const r=await this.db.query(`SELECT te.id,te.employee_id AS "employeeId",e.employer_id AS "employerId",te.work_date AS "workDate",te.rubric_code AS "rubricCode",te.quantity_milli AS "quantityMilli",te.unit_rate_cents AS "unitRateCents",te.status,te.payroll_run_id AS "payrollRunId",te.created_at AS "createdAt" FROM payroll.time_entries te JOIN payroll.employees e ON e.tenant_id=te.tenant_id AND e.id=te.employee_id WHERE te.tenant_id=$1 AND ($2::uuid IS NULL OR te.employee_id=$2) AND ($3::uuid IS NULL OR e.employer_id=$3) AND ($4::text IS NULL OR to_char(te.work_date,'YYYY-MM')=$4) AND ($5::text IS NULL OR te.status=$5) ORDER BY te.work_date DESC,te.id LIMIT 500`,[this.tenant(),input.employeeId??null,input.employerId??null,input.competence??null,input.status??null]);return r.rows;}
  async approveTimeEntry(userId:string,id:string,decision:'approved'|'rejected'){if(!['approved','rejected'].includes(decision))throw new BadRequestException('Invalid payroll review decision.');const r=await this.db.query(`SELECT te.id,te.created_by AS "createdBy",te.status,e.employer_id AS "employerId",te.work_date AS "workDate" FROM payroll.time_entries te JOIN payroll.employees e ON e.tenant_id=te.tenant_id AND e.id=te.employee_id WHERE te.tenant_id=$1 AND te.id=$2 FOR UPDATE`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Time entry not found.');if(requiredRow(r).status!=='pending')throw new ConflictException('Only pending time entries can be reviewed.');if(requiredRow(r).createdBy===userId)throw new ForbiddenException('The creator cannot approve their own time entry.');const closed=await this.db.query(`SELECT id FROM payroll.period_closures WHERE tenant_id=$1 AND employer_id=$2 AND competence=$3`,[this.tenant(),requiredRow(r).employerId,String(requiredRow(r).workDate).slice(0,7)]);if(closed.rowCount)throw new ConflictException('Payroll competence is closed.');const updated=await this.db.query(`UPDATE payroll.time_entries SET status=$3,approved_by=CASE WHEN $3='approved' THEN $4::uuid ELSE NULL END,reviewed_by=$4,approved_at=CASE WHEN $3='approved' THEN now() ELSE NULL END WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy",reviewed_by AS "reviewedBy"`,[this.tenant(),id,decision,userId]);await this.audit(`payroll.time_entry.${decision}`,'payroll_time_entry',id,{});return updated.rows[0];}
  async createLeavePeriod(userId:string,employeeId:string,input:{leaveType:'VACATION'|'SICK_LEAVE'|'MATERNITY'|'PATERNITY'|'UNPAID'|'OTHER';startsOn:string;endsOn:string;requestedDays:number;sourceDocumentId?:string}){if(!['VACATION','UNPAID','SICK_LEAVE','MATERNITY','PATERNITY','OTHER'].includes(input.leaveType)||!this.validDate(input.startsOn)||!this.validDate(input.endsOn)||input.endsOn<input.startsOn||!Number.isSafeInteger(input.requestedDays)||input.requestedDays<1)throw new BadRequestException('Leave period requires valid dates and a positive requestedDays.');const employee=await this.db.query(`SELECT id,admission_date::text AS "admissionDate",employer_id AS "employerId" FROM payroll.employees WHERE tenant_id=$1 AND id=$2`,[this.tenant(),employeeId]);if(!employee.rowCount)throw new NotFoundException('Employee not found.');
    const employer=requiredRow(employee);
    const first=input.startsOn.slice(0,7);
    await this.openEmployerBooks(employer.employerId,first);
    const overlapsBooks=await this.db.query(`SELECT 1 FROM accounting.period_closures c
      JOIN payroll.employers e ON e.tenant_id=c.tenant_id AND e.establishment_id=c.establishment_id
      WHERE c.tenant_id=$1 AND e.id=$2 AND c.competence>$3 AND c.competence<=$4 LIMIT 1`,
      [this.tenant(),employer.employerId,first,input.endsOn.slice(0,7)]);
    if(overlapsBooks.rowCount)throw new ConflictException('O afastamento alcança uma competência contábil já fechada.');
    if(input.startsOn<employer.admissionDate)throw new BadRequestException('Afastamento anterior à admissão.');
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':payroll:'+employer.employerId]);
    {
      if(input.requestedDays!==1+(Date.parse(input.endsOn)-Date.parse(input.startsOn))/86400000)
        throw new BadRequestException('A duração do afastamento deve corresponder ao intervalo inclusive.');
      const used=await this.db.query(`SELECT 1 FROM payroll.run_items i JOIN payroll.runs r
        ON r.tenant_id=i.tenant_id AND r.id=i.payroll_run_id WHERE i.tenant_id=$1 AND i.employee_id=$2
        AND (r.run_type IN ('MONTHLY','TERMINATION') OR ($5='VACATION' AND r.run_type='VACATION')) AND r.status<>'cancelled'
        AND r.competence BETWEEN $3 AND $4 LIMIT 1`,[this.tenant(),employeeId,input.startsOn.slice(0,7),input.endsOn.slice(0,7),input.leaveType]);
      if(used.rowCount)throw new ConflictException('Já existe cálculo de folha ou férias para o período solicitado.');
    }
    const closed=await this.db.query(`SELECT id FROM payroll.period_closures WHERE tenant_id=$1 AND employer_id=$2 AND daterange((competence||'-01')::date,((competence||'-01')::date+interval '1 month - 1 day')::date,'[]') && daterange($3::date,$4::date,'[]') LIMIT 1`,[this.tenant(),requiredRow(employee).employerId,input.startsOn,input.endsOn]);if(closed.rowCount)throw new ConflictException('The requested leave period overlaps a closed payroll competence.');if(input.sourceDocumentId){const doc=await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.sourceDocumentId]);if(!doc.rowCount)throw new NotFoundException('Source document not found.');}const overlap=await this.db.query(`SELECT id FROM payroll.leave_periods WHERE tenant_id=$1 AND employee_id=$2 AND status IN ('requested','approved') AND daterange(starts_on,ends_on,'[]') && daterange($3::date,$4::date,'[]') LIMIT 1`,[this.tenant(),employeeId,input.startsOn,input.endsOn]);if(overlap.rowCount)throw new ConflictException('The employee already has an overlapping requested or approved leave period.');const r=await this.db.query(`INSERT INTO payroll.leave_periods(tenant_id,employee_id,leave_type,starts_on,ends_on,requested_days,source_document_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,employee_id AS "employeeId",leave_type AS "leaveType",starts_on AS "startsOn",ends_on AS "endsOn",requested_days AS "requestedDays",status`,[this.tenant(),employeeId,input.leaveType,input.startsOn,input.endsOn,input.requestedDays,input.sourceDocumentId??null,userId]);await this.audit('payroll.leave_period.created','payroll_leave_period',requiredRow(r).id,{});return r.rows[0];}
  async reviewLeavePeriod(userId:string,id:string,decision:'approved'|'rejected'){if(!['approved','rejected'].includes(decision))throw new BadRequestException('Invalid payroll review decision.');const r=await this.db.query(`SELECT lp.id,lp.created_by AS "createdBy",lp.employee_id AS "employeeId",e.employer_id AS "employerId",lp.starts_on AS "startsOn",lp.ends_on AS "endsOn",lp.status FROM payroll.leave_periods lp JOIN payroll.employees e ON e.tenant_id=lp.tenant_id AND e.id=lp.employee_id WHERE lp.tenant_id=$1 AND lp.id=$2 FOR UPDATE OF lp`,[this.tenant(),id]);if(!r.rowCount)throw new NotFoundException('Leave period not found.');if(requiredRow(r).status!=='requested')throw new ConflictException('Only requested leave periods can be reviewed.');if(requiredRow(r).createdBy===userId)throw new ForbiddenException('The requester cannot approve their own leave period.');const closed=await this.db.query(`SELECT id FROM payroll.period_closures WHERE tenant_id=$1 AND employer_id=$2 AND daterange((competence||'-01')::date,((competence||'-01')::date+interval '1 month - 1 day')::date,'[]') && daterange($3::date,$4::date,'[]') LIMIT 1`,[this.tenant(),requiredRow(r).employerId,requiredRow(r).startsOn,requiredRow(r).endsOn]);if(closed.rowCount)throw new ConflictException('The leave period overlaps a closed payroll competence.');if(decision==='approved'){const overlap=await this.db.query(`SELECT id FROM payroll.leave_periods WHERE tenant_id=$1 AND employee_id=$2 AND id<>$3 AND status='approved' AND daterange(starts_on,ends_on,'[]') && daterange($4::date,$5::date,'[]') LIMIT 1`,[this.tenant(),requiredRow(r).employeeId,id,requiredRow(r).startsOn,requiredRow(r).endsOn]);if(overlap.rowCount)throw new ConflictException('Another approved leave period overlaps this request.');}const updated=await this.db.query(`UPDATE payroll.leave_periods SET status=$3,reviewed_by=$4,reviewed_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,reviewed_by AS "reviewedBy"`,[this.tenant(),id,decision,userId]);await this.audit(`payroll.leave_period.${decision}`,'payroll_leave_period',id,{});return updated.rows[0];}
  async listLeavePeriods(input:{employeeId?:string;employerId?:string;status?:string}){const r=await this.db.query(`SELECT lp.id,lp.employee_id AS "employeeId",e.employer_id AS "employerId",lp.leave_type AS "leaveType",lp.starts_on AS "startsOn",lp.ends_on AS "endsOn",lp.requested_days AS "requestedDays",lp.status,lp.source_document_id AS "sourceDocumentId",lp.reviewed_by AS "reviewedBy",lp.created_at AS "createdAt" FROM payroll.leave_periods lp JOIN payroll.employees e ON e.tenant_id=lp.tenant_id AND e.id=lp.employee_id WHERE lp.tenant_id=$1 AND ($2::uuid IS NULL OR lp.employee_id=$2) AND ($3::uuid IS NULL OR e.employer_id=$3) AND ($4::text IS NULL OR lp.status=$4) ORDER BY lp.starts_on DESC,lp.id LIMIT 500`,[this.tenant(),input.employeeId??null,input.employerId??null,input.status??null]);return r.rows;}
  async closePayrollPeriod(userId:string,input:{employerId:string;competence:string}){
    await this.openEmployerBooks(input.employerId,input.competence);
    await this.db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[this.tenant()+':payroll:'+input.employerId.toLowerCase()]);
    assertValidCompetence(input.competence);
    const missing=await this.db.query(`SELECT e.employee_code AS code,l.leave_type AS kind FROM payroll.leave_periods l
      JOIN payroll.employees e ON e.tenant_id=l.tenant_id AND e.id=l.employee_id
      WHERE l.tenant_id=$1 AND e.employer_id=$2 AND l.status='approved'
        AND l.starts_on < (($3||'-01')::date + interval '1 month') AND l.ends_on>=($3||'-01')::date
        AND NOT EXISTS (
          SELECT 1 FROM payroll.runs r JOIN payroll.run_items i ON i.tenant_id=r.tenant_id AND i.payroll_run_id=r.id
          WHERE r.tenant_id=l.tenant_id AND r.employer_id=e.employer_id AND i.employee_id=e.id
            AND r.status='closed' AND r.competence=$3 AND r.run_type='MONTHLY'
            AND i.result_payload->'absencePeriods' @> jsonb_build_array(jsonb_build_object('id',l.id,'kind',l.leave_type))
        ) LIMIT 1`,[this.tenant(),input.employerId,input.competence]);
    if(missing.rowCount)throw new ConflictException('Afastamento sem memória na folha mensal de '+missing.rows[0]!.code+'. Confira o cálculo antes de fechar.');
    const blockers = await this.db.query<{ runs:number; time_entries:number; leaves:number; employmentEvents:number; salaryAdjustments:number; employeesWithoutClosedRun:number }>(
      `SELECT
        (SELECT count(*) FROM payroll.runs WHERE tenant_id=$1 AND employer_id=$2 AND competence=$3 AND status NOT IN ('closed','cancelled'))::int AS runs,
        (SELECT count(*) FROM payroll.time_entries te JOIN payroll.employees e ON e.tenant_id=te.tenant_id AND e.id=te.employee_id WHERE te.tenant_id=$1 AND e.employer_id=$2 AND to_char(te.work_date,'YYYY-MM')=$3 AND te.status IN ('pending','approved'))::int AS time_entries,
        (SELECT count(*) FROM payroll.leave_periods lp JOIN payroll.employees e ON e.tenant_id=lp.tenant_id AND e.id=lp.employee_id WHERE lp.tenant_id=$1 AND e.employer_id=$2 AND lp.status='requested' AND daterange(lp.starts_on,lp.ends_on,'[]') && daterange(($3||'-01')::date,(($3||'-01')::date + interval '1 month - 1 day')::date,'[]'))::int AS leaves,
        (SELECT count(*) FROM payroll.employment_events ev JOIN payroll.employees e ON e.tenant_id=ev.tenant_id AND e.id=ev.employee_id WHERE ev.tenant_id=$1 AND e.employer_id=$2 AND to_char(ev.effective_date,'YYYY-MM')=$3 AND ev.status NOT IN ('approved','transmitted','rejected'))::int AS "employmentEvents",
        (SELECT count(*) FROM payroll.salary_adjustments sa WHERE sa.tenant_id=$1 AND sa.employer_id=$2 AND to_char(sa.effective_date,'YYYY-MM')=$3 AND sa.status IN ('pending','approved'))::int AS "salaryAdjustments",
        (SELECT count(*) FROM payroll.employees e WHERE e.tenant_id=$1 AND e.employer_id=$2 AND e.status IN ('active','leave','terminated') AND e.admission_date<=((($3||'-01')::date + interval '1 month - 1 day')::date) AND (e.termination_date IS NULL OR e.termination_date>=($3||'-01')::date) AND NOT EXISTS(SELECT 1 FROM payroll.run_items ri JOIN payroll.runs pr ON pr.tenant_id=ri.tenant_id AND pr.id=ri.payroll_run_id WHERE ri.tenant_id=e.tenant_id AND ri.employee_id=e.id AND pr.competence=$3 AND (pr.run_type='MONTHLY' OR pr.run_type='PRO_LABORE' OR (pr.run_type='TERMINATION' AND e.termination_date IS NOT NULL AND to_char(e.termination_date,'YYYY-MM')=$3)) AND pr.status='closed'))::int AS "employeesWithoutClosedRun"`,
      [this.tenant(),input.employerId,input.competence]
    );
    const b = blockers.rows[0];
    if (!b) throw new ConflictException("Could not verify period closure prerequisites.");
    if (b.runs !== 0 ||
        b.time_entries !== 0 ||
        b.leaves !== 0 ||
        b.employmentEvents !== 0 ||
        b.salaryAdjustments !== 0 ||
        b.employeesWithoutClosedRun !== 0) {
      throw new ConflictException(`Payroll close blocked: ${b.runs} unclosed runs, ${b.time_entries} pending time entries, ${b.leaves} unreviewed leave requests, ${b.employmentEvents} unapproved employment events, ${b.salaryAdjustments} unapplied salary adjustments and ${b.employeesWithoutClosedRun} active employees without a closed monthly payroll run.`);
    }
    const r = await this.db.query(`INSERT INTO payroll.period_closures(tenant_id,employer_id,competence,summary,closed_by) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id,competence,status,closed_at AS "closedAt"`,[this.tenant(),input.employerId,input.competence,JSON.stringify(b),userId]);
    await this.audit('payroll.period.closed','payroll_period',requiredRow(r).id,{employerId:input.employerId,competence:input.competence});
    return r.rows[0];
  }
  async listCorporateProtocols(caseId:string){const exists=await this.db.query(`SELECT id FROM corporate.cases WHERE tenant_id=$1 AND id=$2`,[this.tenant(),caseId]);if(!exists.rowCount)throw new NotFoundException('Corporate case not found.');const r=await this.db.query(`SELECT id,external_system AS "externalSystem",protocol_number AS "protocolNumber",protocol_status AS "protocolStatus",submitted_at AS "submittedAt",last_checked_at AS "lastCheckedAt",response_summary AS "responseSummary" FROM corporate.case_protocols WHERE tenant_id=$1 AND case_id=$2 ORDER BY created_at DESC`,[this.tenant(),caseId]);return r.rows;}
  async listAccountingSourcePostings(sourceType?:'FISCAL_ASSESSMENT'|'PAYROLL_RUN'|'DEPRECIATION_RUN'){const r=await this.db.query(`SELECT sp.id,sp.source_type AS "sourceType",sp.source_id AS "sourceId",sp.journal_entry_id AS "journalEntryId",je.entry_number AS "entryNumber",je.status AS "journalStatus",sp.created_at AS "createdAt" FROM accounting.source_postings sp JOIN accounting.journal_entries je ON je.tenant_id=sp.tenant_id AND je.id=sp.journal_entry_id WHERE sp.tenant_id=$1 AND ($2::text IS NULL OR sp.source_type=$2) ORDER BY sp.created_at DESC LIMIT 500`,[this.tenant(),sourceType??null]);return r.rows;}
  async transitionCorporateCase(userId:string,caseId:string,input:{status:'pending_documents'|'ready_review'|'protocolled'|'under_analysis'|'requirement'|'approved'|'rejected'|'closed'|'cancelled';externalProtocol?:string;externalSystem?:string;note?:string}){const r=await this.db.query(`SELECT id,status,external_protocol AS "externalProtocol" FROM corporate.cases WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),caseId]);if(!r.rowCount)throw new NotFoundException('Corporate case not found.');try{validateCorporateTransition(requiredRow(r).status,input.status,input.externalProtocol);}catch(error){throw new ConflictException(error instanceof Error?error.message:'Invalid corporate case transition.');}if(input.status!=='protocolled'&&input.externalProtocol&&input.externalProtocol!==requiredRow(r).externalProtocol)throw new BadRequestException('An external protocol can only be registered in the protocolled transition.');if(input.status==='protocolled'&&!input.externalSystem?.trim())throw new BadRequestException('externalSystem is required when registering a protocol.');if(['ready_review','protocolled','approved'].includes(input.status)){const pending=await this.db.query(`SELECT 1 FROM corporate.case_documents cd JOIN docs.documents d ON d.tenant_id=cd.tenant_id AND d.id=cd.document_id WHERE cd.tenant_id=$1 AND cd.case_id=$2 AND (cd.status<>'validated' OR d.status<>'active') LIMIT 1`,[this.tenant(),caseId]);const checklist=await this.db.query(`SELECT 1 FROM corporate.cases c CROSS JOIN LATERAL jsonb_array_elements(c.checklist_payload) item WHERE c.tenant_id=$1 AND c.id=$2 AND COALESCE((item->>'required')::boolean,false)=true AND COALESCE((item->>'validated')::boolean,false)=false LIMIT 1`,[this.tenant(),caseId]);if(pending.rowCount||checklist.rowCount)throw new ConflictException('All required corporate checklist items and linked documents must be validated before proceeding.');}await this.db.query(`UPDATE corporate.cases SET status=$3,external_protocol=COALESCE($4,external_protocol) WHERE tenant_id=$1 AND id=$2`,[this.tenant(),caseId,input.status,input.status==='protocolled'?input.externalProtocol!.trim():null]);if(input.status==='protocolled'){await this.db.query(`INSERT INTO corporate.case_protocols(tenant_id,case_id,external_system,protocol_number,recorded_by) VALUES($1,$2,$3,$4,$5)`,[this.tenant(),caseId,input.externalSystem!.trim().toUpperCase(),input.externalProtocol!.trim(),userId]);}else if(['under_analysis','requirement','approved','rejected','closed'].includes(input.status)){await this.db.query(`UPDATE corporate.case_protocols SET protocol_status=$3,last_checked_at=now(),response_summary=COALESCE($4,response_summary) WHERE tenant_id=$1 AND id=(SELECT id FROM corporate.case_protocols WHERE tenant_id=$1 AND case_id=$2 ORDER BY created_at DESC LIMIT 1)`,[this.tenant(),caseId,input.status,input.note??null]);}await this.db.query(`INSERT INTO corporate.case_events(tenant_id,case_id,event_type,description,actor_user_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[this.tenant(),caseId,`case.${input.status}`,input.note?.trim()||`Processo movimentado de ${requiredRow(r).status} para ${input.status}.`,userId,JSON.stringify({from:requiredRow(r).status,to:input.status,externalProtocol:input.externalProtocol??null,externalSystem:input.externalSystem??null})]);await this.audit('corporate.case.transitioned','corporate_case',caseId,{from:requiredRow(r).status,to:input.status});return {id:caseId,status:input.status,externalProtocol:input.status==='protocolled'?input.externalProtocol!.trim():requiredRow(r).externalProtocol};}
  private async getRuleVersion(id:string,departmentCode:string,competence:string,regimeCode?:string,jurisdictionType?:string,jurisdictionCode?:string):Promise<RuleVersionRow>{
    assertValidCompetence(competence);const year=Number(competence.slice(0,4)),month=Number(competence.slice(5));const start=`${competence}-01`;const end=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
    const r=await this.db.query(`SELECT rv.id,rv.rule_pack_id AS "rulePackId",p.code,p.department_code AS "departmentCode",rv.version_number AS "versionNumber",rv.rules_json AS "rulesJson",rv.valid_from AS "validFrom",rv.valid_to AS "validTo",rv.status,p.regime_code AS "regimeCode",p.jurisdiction_type AS "jurisdictionType",p.jurisdiction_code AS "jurisdictionCode" FROM engine.rule_versions rv JOIN engine.rule_packs p ON p.tenant_id=rv.tenant_id AND p.id=rv.rule_pack_id WHERE rv.tenant_id=$1 AND rv.id=$2 AND p.department_code=$3 AND p.status='active' AND rv.status IN ('active','retired') AND rv.valid_from<=$4::date AND (rv.valid_to IS NULL OR rv.valid_to>=$5::date) AND (p.regime_code=$6 OR p.regime_code='GENERAL') AND (p.jurisdiction_type=$7 OR p.jurisdiction_type='NATIONAL') AND (p.jurisdiction_code=$8 OR p.jurisdiction_code IN ('BR','*'))`,[this.tenant(),id,departmentCode,start,end,regimeCode??'GENERAL',jurisdictionType??'NATIONAL',jurisdictionCode??'BR']);if(!r.rowCount)throw new ConflictException('Rule version is not active for the requested department and competence.');return r.rows[0] as RuleVersionRow;
  }
}
