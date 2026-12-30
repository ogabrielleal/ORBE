import { requiredRow } from '../database/required-row.js';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, PayloadTooLargeException
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import type { DocumentStoragePort } from './storage/document-storage.port.js';
import { DOCUMENT_STORAGE } from './storage/document-storage.factory.js';
import { Inject } from '@nestjs/common';
import { ClamAvScannerService } from './antivirus/clamav-scanner.service.js';
import { env } from '../config/env.js';

import { WORKFLOW_TRANSITIONS, canTransition } from './workflow-rules.js';

const allowedMime = new Map<string,string>([
  ['application/pdf','pdf'],['text/plain','txt'],['text/csv','csv'],
  ['application/xml','xml'],['text/xml','xml'],['application/json','json'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx'],
  ['application/vnd.ms-excel','xls'],['application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx'],['application/msword','doc'],['application/zip','zip'],
  ['image/png','png'],['image/jpeg','jpg']
]);

@Injectable()
export class ProductionService {
  constructor(private readonly db: TenantDatabaseService, @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStoragePort, private readonly antivirus: ClamAvScannerService) {}
  private tenant() { return this.db.currentTenantId(); }
  private async ensureTaskDepartmentAccess(taskId:string) {
    const access=await this.db.query(`SELECT 1 FROM ops.work_items w JOIN ops.process_versions v ON v.id=w.process_version_id JOIN ops.process_definitions p ON p.id=v.process_definition_id
      WHERE w.tenant_id=$1 AND w.id=$2 AND (w.visibility='partner' OR EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND r.code IN ('orbe-manager','orbe-coordinator','orbe-analyst','orbe-reviewer'))) AND EXISTS(SELECT 1 FROM core.membership_roles mr WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND (mr.department_code IN ('ALL','ADMIN') OR mr.department_code=p.department_code))`,[this.tenant(),taskId]);
    if(!access.rowCount) throw new NotFoundException('Tarefa não encontrada ou fora do departamento autorizado.');
  }
  private async ensureDocumentAccess(documentId:string,departmentCode?:string) {
    const access=await this.db.query(`SELECT 1 FROM docs.documents d WHERE d.tenant_id=$1 AND d.id=$2 AND d.status='active' AND d.scan_status='clean'
      AND (d.department_code='GENERAL' OR $3::text IS NULL OR d.department_code=$3)
      AND EXISTS(SELECT 1 FROM core.membership_roles mr WHERE mr.tenant_id=d.tenant_id AND mr.user_id=core.current_user_id() AND (mr.department_code IN ('ALL','ADMIN') OR mr.department_code=d.department_code OR d.department_code='GENERAL'))
      AND (d.classification<>'sensitive' OR EXISTS(SELECT 1 FROM core.membership_roles sm JOIN core.roles sr ON sr.id=sm.role_id WHERE sm.tenant_id=d.tenant_id AND sm.user_id=core.current_user_id() AND (sr.code IN ('partner-admin','orbe-manager','orbe-coordinator') OR (sm.department_code='PAYROLL' AND sr.code IN ('orbe-analyst','orbe-reviewer')))))`,[this.tenant(),documentId,departmentCode??null]);
    if(!access.rowCount) throw new NotFoundException('Documento não encontrado ou fora do escopo autorizado.');
  }
  private async audit(action: string, type: string, id: string, details: Record<string,unknown> = {}) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details)
      VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)`,[this.tenant(),action,type,id,JSON.stringify(details)]);
  }
  /** Holds simultaneous requests for the same subject until this transaction ends. */
  private async lock(subject: string) {
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[this.tenant()+':'+subject]);
  }
  private code(prefix: string) { return `${prefix}-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomUUID().slice(0,8).toUpperCase()}`; }

  async listProcesses() {
    const r = await this.db.query(`SELECT p.code,p.name,p.department_code AS "departmentCode",v.id AS "processVersionId",v.version_number AS "versionNumber",v.process_config AS config
      FROM ops.process_definitions p JOIN ops.process_versions v ON v.process_definition_id=p.id
      WHERE p.active=true AND v.published_at IS NOT NULL ORDER BY p.department_code,p.name`);
    return r.rows;
  }

  async intakeOptions(){
    const result=await this.db.query(`WITH services AS (
      SELECT DISTINCT ce.establishment_id AS id,sc.department_code,sc.code,sc.name
        FROM core.contracts c
        JOIN core.contract_establishments ce ON ce.tenant_id=c.tenant_id AND ce.contract_id=c.id
        JOIN core.contract_services cs ON cs.tenant_id=c.tenant_id AND cs.contract_id=c.id
        JOIN core.service_catalog sc ON sc.code=cs.service_code
       WHERE c.tenant_id=$1 AND c.status='active' AND c.signed_at IS NOT NULL AND cs.active
         AND (c.starts_on IS NULL OR c.starts_on<=CURRENT_DATE) AND (c.ends_on IS NULL OR c.ends_on>=CURRENT_DATE)
         AND ce.starts_on<=CURRENT_DATE AND (ce.ends_on IS NULL OR ce.ends_on>=CURRENT_DATE)
         AND sc.department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE')
         AND EXISTS (SELECT 1 FROM ops.process_definitions p JOIN ops.process_versions v ON v.process_definition_id=p.id
           WHERE p.code='PORTAL.'||sc.department_code||'.INTAKE' AND p.active AND v.published_at IS NOT NULL)
    ) SELECT e.id,e.cnpj,e.legal_name AS "legalName",
        COALESCE(jsonb_agg(jsonb_build_object('department',s.department_code,'code',s.code,'name',s.name)
          ORDER BY s.name,s.code) FILTER(WHERE s.id IS NOT NULL),'[]'::jsonb) AS services
      FROM core.establishments e LEFT JOIN services s ON e.id=s.id
      WHERE e.tenant_id=$1 AND e.status='active'
      GROUP BY e.id,e.legal_name,e.cnpj ORDER BY e.legal_name,e.cnpj`,[this.tenant()]);
    return result.rows;
  }

  async createIntake(userId: string, input: {
    establishmentId: string; departmentCode: string; serviceCode: string; competence?: string;
    subject: string; description?: string; priority?: string; documentIds?: string[]; idempotencyKey: string;
  }) {
    const tenantId=this.tenant();
    if (!input.establishmentId || !input.subject || input.subject.trim().length < 3 || input.subject.length > 180) throw new BadRequestException('Informe CNPJ e assunto com pelo menos 3 caracteres (máximo 180).');
    if (!input.serviceCode || input.serviceCode.length > 80) throw new BadRequestException('Código de serviço inválido.');
    if (!input.idempotencyKey || input.idempotencyKey.length > 120) throw new BadRequestException('Idempotency-Key obrigatório (máximo 120 caracteres).');
    if (!['FISCAL','ACCOUNTING','PAYROLL','CORPORATE','GENERAL'].includes(input.departmentCode)) throw new BadRequestException('Departamento inválido.');
    if (input.competence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('Competência inválida; use AAAA-MM.');
    await this.lock('intake:'+input.idempotencyKey);
    const existing=await this.db.query(`SELECT id,request_code AS "requestCode",status FROM ops.intake_requests WHERE tenant_id=$1 AND idempotency_key=$2`,[tenantId,input.idempotencyKey]);
    if(existing.rowCount) return {...existing.rows[0], idempotent:true};
    const establishment=await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[tenantId,input.establishmentId]);
    if(!establishment.rowCount) throw new NotFoundException('Estabelecimento não encontrado ou inativo.');
    const processCode = input.departmentCode==='GENERAL' ? 'PORTAL.GENERAL.REQUEST' : `PORTAL.${input.departmentCode}.INTAKE`;
    const process=await this.db.query(`SELECT v.id FROM ops.process_definitions p JOIN ops.process_versions v ON v.process_definition_id=p.id WHERE p.code=$1 AND p.active=true AND v.published_at IS NOT NULL ORDER BY v.version_number DESC LIMIT 1`,[processCode]);
    if(!process.rowCount) throw new ConflictException('Processo de entrada não publicado. Execute a migration 003.');
    let contractId: string | null = null;
    let slaHours = 72;
    if (input.departmentCode !== 'GENERAL') {
      const coverage = await this.db.query<{contract_id:string; sla_hours:number|null}>(`SELECT c.id AS contract_id,
          COALESCE(CASE WHEN c.sla_policy->>'defaultHours' ~ '^[0-9]{1,5}$' THEN (c.sla_policy->>'defaultHours')::int END, CASE WHEN cs.scope_config->>'slaHours' ~ '^[0-9]{1,5}$' THEN (cs.scope_config->>'slaHours')::int END, 72) AS sla_hours
        FROM core.contracts c
        JOIN core.contract_establishments ce ON ce.tenant_id=c.tenant_id AND ce.contract_id=c.id
        JOIN core.contract_services cs ON cs.tenant_id=c.tenant_id AND cs.contract_id=c.id
        JOIN core.service_catalog sc ON sc.code=cs.service_code AND sc.department_code=$4
        WHERE c.tenant_id=$1 AND ce.establishment_id=$2 AND c.status='active' AND c.signed_at IS NOT NULL
          AND (c.starts_on IS NULL OR c.starts_on<=CURRENT_DATE) AND (c.ends_on IS NULL OR c.ends_on>=CURRENT_DATE)
          AND ce.starts_on<=CURRENT_DATE AND (ce.ends_on IS NULL OR ce.ends_on>=CURRENT_DATE)
          AND cs.service_code=$3 AND cs.active=true
        ORDER BY c.starts_on DESC LIMIT 1`,[tenantId,input.establishmentId,input.serviceCode,input.departmentCode]);
      if (!coverage.rowCount) throw new ForbiddenException('Não existe contrato ativo cobrindo este CNPJ e serviço. Solicite ao administrador do escritório a regularização do escopo.');
      contractId=requiredRow(coverage).contract_id;
      slaHours=Math.min(Math.max(requiredRow(coverage).sla_hours??72,1),24*90);
    }
    const requestId=randomUUID(), requestCode=this.code('INT');
    const req=await this.db.query(`INSERT INTO ops.intake_requests(tenant_id,id,request_code,establishment_id,requested_by,department_code,service_code,competence,subject,description,priority,idempotency_key)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,request_code AS "requestCode",status,created_at AS "createdAt"`,
      [tenantId,requestId,requestCode,input.establishmentId,userId,input.departmentCode,input.serviceCode,input.competence??null,input.subject.trim(),input.description??null,input.priority??'normal',input.idempotencyKey]);
    const workId=randomUUID(), workCode=this.code('WRK');
    const due = new Date(Date.now()+slaHours*60*60*1000).toISOString();
    const work=await this.db.query(`INSERT INTO ops.work_items(tenant_id,id,establishment_id,contract_id,process_version_id,work_code,title,competence,status,priority,source_channel,due_at,sla_due_at,created_by,intake_request_id,metadata)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'received',$9,'portal',$10,$10,$11,$12,$13::jsonb)
      RETURNING id,work_code AS "workCode",status,due_at AS "dueAt"`,
      [tenantId,workId,input.establishmentId,contractId,requiredRow(process).id,workCode,input.subject.trim(),input.competence??null,input.priority??'normal',due,userId,requestId,JSON.stringify({departmentCode:input.departmentCode,serviceCode:input.serviceCode,slaHours})]);
    const checklistItems = [
      ['INTAKE.DOCS','Conferir documentação recebida',true],
      ['INTAKE.SCOPE','Validar escopo contratual e CNPJ',true],
      ['INTAKE.EXECUTION','Registrar execução técnica',true],
      ['INTAKE.REVIEW','Concluir revisão antes da entrega',true],
      ['INTAKE.DELIVERY','Conferir pacote e protocolo de entrega',false]
    ];
    for (const [itemCode,title,required] of checklistItems) {
      await this.db.query(`INSERT INTO ops.work_item_checklist_items(tenant_id,work_item_id,item_code,title,required) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[tenantId,workId,itemCode,title,required]);
    }
    for(const documentId of [...new Set(input.documentIds??[])]) {
      await this.ensureDocumentAccess(documentId,input.departmentCode);
      await this.db.query(`INSERT INTO ops.intake_request_documents(tenant_id,intake_request_id,document_id) VALUES($1,$2,$3)`,[tenantId,requestId,documentId]);
      await this.db.query(`INSERT INTO docs.work_item_documents(tenant_id,work_item_id,document_id,relation_type) VALUES($1,$2,$3,'input') ON CONFLICT DO NOTHING`,[tenantId,workId,documentId]);
    }
    await this.db.query(`INSERT INTO ops.work_item_status_history(tenant_id,work_item_id,old_status,new_status,changed_by,reason) VALUES($1,$2,NULL,'received',$3,'Solicitação recebida pelo portal')`,[tenantId,workId,userId]);
    await this.db.query(`INSERT INTO ops.sla_events(tenant_id,work_item_id,event_type,reason,actor_user_id) VALUES($1,$2,'started',$4,$3)`,[tenantId,workId,userId,`SLA calculado: ${slaHours} horas corridas, conforme política contratual ou fallback provisório.`]);
    await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'intake.created','Solicitação registrada',$3,'work_item',$4)`,[tenantId,userId,`Protocolo ${requestCode} criado e encaminhado para triagem.`,workId]);
    await this.audit('portal.intake.created','intake_request',requestId,{workItemId:workId,requestCode,departmentCode:input.departmentCode});
    return {...req.rows[0],workItem:work.rows[0]};
  }

  async listIntakes(limit=50) {
    const r=await this.db.query(`SELECT i.id,i.request_code AS "requestCode",i.department_code AS "departmentCode",i.service_code AS "serviceCode",i.competence,i.subject,i.priority,i.status,i.created_at AS "createdAt",e.cnpj,e.legal_name AS "establishmentName",w.id AS "workItemId",w.status AS "workStatus"
      FROM ops.intake_requests i JOIN core.establishments e ON e.tenant_id=i.tenant_id AND e.id=i.establishment_id
      LEFT JOIN ops.work_items w ON w.tenant_id=i.tenant_id AND w.intake_request_id=i.id
      WHERE i.tenant_id=$1 ORDER BY i.created_at DESC LIMIT $2`,[this.tenant(),Math.min(Math.max(limit||50,1),100)]);
    return r.rows;
  }

  async uploadDocument(userId:string,input:{fileName:string;mediaType:string;base64:string;classification?:string;retentionUntil?:string;departmentCode?:string}) {
    const extension=allowedMime.get(input.mediaType);
    if(!extension) throw new BadRequestException('Tipo de arquivo não permitido.');
    if(!input.fileName || input.fileName.length>180 || /[\\/\0]/.test(input.fileName)) throw new BadRequestException('Nome de arquivo inválido.');
    if(typeof input.base64!=='string' || input.base64.length>14_000_000) throw new PayloadTooLargeException('Arquivo excede o limite de 10 MB.');
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64)) throw new BadRequestException('Conteúdo base64 inválido.');
    const bytes=Buffer.from(input.base64,'base64');
    if(bytes.length===0 || bytes.length>10*1024*1024) throw new PayloadTooLargeException('Arquivo vazio ou maior que 10 MB.');
    if (bytes.toString('base64') !== input.base64) throw new BadRequestException('Conteúdo base64 deve estar em formato canônico.');
    await this.antivirus.assertClean(bytes);
    const hash=createHash('sha256').update(bytes).digest('hex');
    const tenantId=this.tenant();
    const departmentCode=input.departmentCode??'GENERAL';
    if(!['GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE'].includes(departmentCode)) throw new BadRequestException('Departamento documental inválido.');
    const scope=await this.db.query(`SELECT 1 FROM core.membership_roles WHERE tenant_id=$1 AND user_id=core.current_user_id() AND (department_code IN ('ALL','ADMIN') OR department_code=$2) LIMIT 1`,[tenantId,departmentCode]);
    if(!scope.rowCount) throw new ForbiddenException('Usuário sem acesso ao departamento documental selecionado.');
    const limits=await this.db.query<{max_storage_bytes:string}>(`SELECT max_storage_bytes FROM core.tenant_limits WHERE tenant_id=$1 FOR UPDATE`,[tenantId]);
    if(limits.rowCount) {
      const used=await this.db.query<{bytes:string}>('SELECT core.storage_used() AS bytes');
      if(BigInt(requiredRow(used).bytes)+BigInt(bytes.length)>BigInt(requiredRow(limits).max_storage_bytes)) throw new ConflictException('Limite de armazenamento do parceiro atingido.');
    }
    const duplicate=await this.db.query(`SELECT id,file_name AS "fileName",byte_size AS "byteSize",department_code AS "departmentCode" FROM docs.documents WHERE tenant_id=$1 AND sha256=$2 AND status='active' AND department_code IN ('GENERAL',$3)
      AND ($4<>'clamav' OR scan_status='clean') LIMIT 1`,[tenantId,hash,departmentCode,env.ORBE_ANTIVIRUS_MODE]);
    if(duplicate.rowCount) { if(requiredRow(duplicate).departmentCode!=='GENERAL' && requiredRow(duplicate).departmentCode!==departmentCode) throw new ConflictException('O mesmo arquivo já existe classificado em outro departamento.'); if(!(await this.db.query<{client:boolean}>('SELECT core.portal_restricted() AS client')).rows[0]?.client) await this.ensureDocumentAccess(requiredRow(duplicate).id,departmentCode); return {...duplicate.rows[0],duplicate:true}; }
    const classification=input.classification??'confidential';
    if(!['internal','confidential','sensitive'].includes(classification)) throw new BadRequestException('Classificação documental inválida.');
    if(classification==='sensitive') {
      const sensitiveAccess=await this.db.query(`SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND (r.code IN ('partner-admin','orbe-manager','orbe-coordinator') OR (mr.department_code='PAYROLL' AND r.code IN ('orbe-analyst','orbe-reviewer'))) LIMIT 1`,[tenantId]);
      if(!sensitiveAccess.rowCount) throw new ForbiddenException('Perfil sem autorização para classificar documentos como sensíveis.');
    }
    const storageKey=await this.storage.put(tenantId,extension,bytes);
    this.db.onRollback(()=>this.storage.delete(storageKey));
    const r=await this.db.query(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,classification,uploaded_by,retention_until,department_code,storage_driver,scan_status,scan_completed_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,CASE WHEN $12='clean' THEN now() ELSE NULL END) RETURNING id,file_name AS "fileName",media_type AS "mediaType",byte_size AS "byteSize",sha256,classification,uploaded_at AS "uploadedAt"`,
      [tenantId,storageKey,input.fileName,input.mediaType,bytes.length,hash,classification,userId,input.retentionUntil??null,departmentCode,this.storage.driver,env.ORBE_ANTIVIRUS_MODE==='clamav'?'clean':'not_configured']);
    await this.audit('documents.uploaded','document',requiredRow(r).id,{fileName:input.fileName,byteSize:bytes.length,sha256:hash});
    return requiredRow(r);
  }

  // The GED list may include archived records. Downloads and delivery items
  // use the same active-document, subscription, role and sensitivity checks.
  private async accessibleDocuments(ids: string[] | null, limit: number | null = null, editing=false) {
    const result = await this.db.query<{
      id: string; fileName: string; mediaType: string; storageKey: string;
      byteSize: string; sha256: string; classification: string; status: string;
      uploadedAt: Date; retentionUntil: string | null; departmentCode: string
    }>(`
      SELECT d.id,d.file_name AS "fileName",d.media_type AS "mediaType",d.storage_key AS "storageKey",
             d.byte_size AS "byteSize",d.sha256,d.classification,d.status,d.uploaded_at AS "uploadedAt",
             d.retention_until AS "retentionUntil",d.department_code AS "departmentCode"
      FROM docs.documents d
      WHERE d.tenant_id=$1
        AND ((($2::uuid[] IS NULL OR ($4 AND d.id=ANY($2))) AND d.status IN ('active','archived'))
          OR (d.id=ANY($2::uuid[]) AND d.status='active' AND d.scan_status='clean' AND saas.has_feature('documents.storage')))
        AND EXISTS (
          SELECT 1 FROM core.membership_roles mr
          JOIN core.roles r ON r.id=mr.role_id
          JOIN core.role_permissions rp ON rp.role_id=r.id
          JOIN core.permissions p ON p.id=rp.permission_id
          WHERE mr.tenant_id=d.tenant_id AND mr.user_id=core.current_user_id()
            AND p.code=CASE WHEN $4 THEN 'documents.write' WHEN $2::uuid[] IS NULL THEN 'documents.read' ELSE 'documents.download' END
            AND (mr.department_code IN ('ALL','ADMIN') OR d.department_code='GENERAL' OR mr.department_code=d.department_code)
            AND (r.code<>'partner-operator' OR d.uploaded_by=core.current_user_id() OR EXISTS (
              SELECT 1 FROM ops.delivery_items di
              JOIN ops.deliveries dl ON dl.tenant_id=di.tenant_id AND dl.id=di.delivery_id
              JOIN ops.work_items w ON w.tenant_id=di.tenant_id AND w.id=di.work_item_id
              JOIN ops.intake_requests i ON i.tenant_id=w.tenant_id AND i.id=w.intake_request_id
              WHERE di.tenant_id=d.tenant_id AND di.document_id=d.id
                AND dl.status IN ('delivered','acknowledged') AND i.requested_by=core.current_user_id()
            ))
        )
        AND (d.classification<>'sensitive' OR EXISTS (
          SELECT 1 FROM core.membership_roles sm JOIN core.roles sr ON sr.id=sm.role_id
          WHERE sm.tenant_id=d.tenant_id AND sm.user_id=core.current_user_id()
            AND (sr.code IN ('partner-admin','orbe-manager','orbe-coordinator')
              OR (sm.department_code='PAYROLL' AND sr.code IN ('orbe-analyst','orbe-reviewer')))
        ))
      ORDER BY d.uploaded_at DESC LIMIT $3`, [this.tenant(), ids, limit, editing]);
    return result.rows;
  }
  async changeDocument(id:string,body:Record<string,unknown>){
    const params=[this.tenant(),id];
    const locked=await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2
      AND status IN ('active','archived') AND (uploaded_by=core.current_user_id() OR EXISTS(
        SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
        WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND r.code IN ('partner-admin','orbe-manager','orbe-coordinator')
      )) FOR UPDATE`,params);
    if(!locked.rowCount)throw new NotFoundException('Documento indisponível para edição.');
    const [doc]=await this.accessibleDocuments([id],1,true);
    if(!doc)throw new NotFoundException('Documento indisponível para edição.');
    const name=typeof body?.fileName==='string'?body.fileName.trim():doc.fileName;
    const status=body?.status??doc.status;
    if(!name||name.length>180||/[\\/\x00-\x1f]/.test(name)||name.split('.').pop()?.toLowerCase()!==doc.fileName.split('.').pop()?.toLowerCase())
      throw new BadRequestException('Informe um nome válido e mantenha a extensão do arquivo.');
    if(status!=='active'&&status!=='archived')throw new BadRequestException('Situação inválida.');
    if(status==='archived'&&doc.status==='active'){
      const links=await this.db.query(`SELECT 1 FROM docs.work_item_documents WHERE tenant_id=$1 AND document_id=$2
        UNION ALL SELECT 1 FROM tax.fiscal_documents WHERE tenant_id=$1 AND source_document_id=$2
        UNION ALL SELECT 1 FROM ops.delivery_items WHERE tenant_id=$1 AND document_id=$2
        UNION ALL SELECT 1 FROM government.submission_packages WHERE tenant_id=$1 AND source_document_id=$2
        UNION ALL SELECT 1 FROM payroll.employment_events WHERE tenant_id=$1 AND source_document_id=$2
        UNION ALL SELECT 1 FROM corporate.case_documents WHERE tenant_id=$1 AND document_id=$2`,params);
      if(links.rowCount)throw new ConflictException('Documento vinculado. Preserve o arquivo ativo.');
    }
    await this.db.query('UPDATE docs.documents SET file_name=$3,status=$4 WHERE tenant_id=$1 AND id=$2',[...params,name,status]);
    await this.audit('documents.updated','document',id,{previous:doc.status,status,renamed:name!==doc.fileName});
    return {id,status,fileName:name};
  }
  async listDocuments(limit=50) {
    const rows = await this.accessibleDocuments(null, Math.min(Math.max(limit || 50,1),100));
    return rows.map(({storageKey, ...record}) => record);
  }
  async downloadDocument(id:string) {
    const [document] = await this.accessibleDocuments([id]);
    if (!document) throw new NotFoundException('Documento não encontrado.');
    const bytes = await this.storage.get(document.storageKey);
    await this.audit('documents.downloaded','document',id,{fileName:document.fileName});
    return {bytes,fileName:document.fileName,mediaType:document.mediaType};
  }
  async linkDocument(workItemId:string,documentId:string,relationType='supporting') {
    await this.ensureTaskDepartmentAccess(workItemId);
    await this.ensureDocumentAccess(documentId);
    const match=await this.db.query(`SELECT p.department_code AS "departmentCode",d.department_code AS "documentDepartment" FROM ops.work_items w JOIN ops.process_versions v ON v.id=w.process_version_id JOIN ops.process_definitions p ON p.id=v.process_definition_id JOIN docs.documents d ON d.tenant_id=w.tenant_id WHERE w.tenant_id=$1 AND w.id=$2 AND d.id=$3 AND d.status='active'`,[this.tenant(),workItemId,documentId]);
    if(!match.rowCount) throw new NotFoundException('Tarefa ou documento não encontrado.');
    if(requiredRow(match).documentDepartment!=='GENERAL' && requiredRow(match).documentDepartment!==requiredRow(match).departmentCode) throw new ForbiddenException('Documento pertence a outro departamento.');
    const r=await this.db.query(`INSERT INTO docs.work_item_documents(tenant_id,work_item_id,document_id,relation_type)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING work_item_id AS "workItemId",document_id AS "documentId",relation_type AS "relationType"`,[this.tenant(),workItemId,documentId,relationType]);
    if(!r.rowCount) {
      const exists=await this.db.query(`SELECT 1 FROM ops.work_items WHERE tenant_id=$1 AND id=$2`,[this.tenant(),workItemId]);
      const doc=await this.db.query(`SELECT 1 FROM docs.documents WHERE tenant_id=$1 AND id=$2`,[this.tenant(),documentId]);
      if(!exists.rowCount||!doc.rowCount) throw new NotFoundException('Tarefa ou documento não encontrado neste escritório.');
    }
    await this.db.query(`INSERT INTO ops.intake_request_documents(tenant_id,intake_request_id,document_id)
      SELECT tenant_id,intake_request_id,$3 FROM ops.work_items WHERE tenant_id=$1 AND id=$2 AND intake_request_id IS NOT NULL ON CONFLICT DO NOTHING`,[this.tenant(),workItemId,documentId]);
    return r.rows[0]??{workItemId,documentId,relationType};
  }

  async listTasks(filters:{status?:string;establishmentId?:string;competence?:string;limit?:number;offset?:number}) {
    const {limit=50,offset=0}=filters;
    if(!Number.isSafeInteger(limit)||!Number.isSafeInteger(offset)||offset<0){
      throw new BadRequestException('Paginação de tarefas inválida.');
    }
    const r=await this.db.query(`SELECT w.id,w.work_code AS "workCode",w.title,w.competence,w.status,w.priority,w.due_at AS "dueAt",w.created_at AS "createdAt",e.cnpj,e.legal_name AS "establishmentName",p.department_code AS "departmentCode",p.name AS "processName"
      FROM ops.work_items w JOIN core.establishments e ON e.tenant_id=w.tenant_id AND e.id=w.establishment_id
      JOIN ops.process_versions v ON v.id=w.process_version_id JOIN ops.process_definitions p ON p.id=v.process_definition_id
      WHERE w.tenant_id=$1 AND (w.visibility='partner' OR EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND r.code IN ('orbe-manager','orbe-coordinator','orbe-analyst','orbe-reviewer'))) AND EXISTS(SELECT 1 FROM core.membership_roles mr WHERE mr.tenant_id=$1 AND mr.user_id=core.current_user_id() AND (mr.department_code IN ('ALL','ADMIN') OR mr.department_code=p.department_code)) AND ($2::text IS NULL OR w.status=$2) AND ($3::uuid IS NULL OR w.establishment_id=$3) AND ($4::text IS NULL OR w.competence=$4)
      ORDER BY w.due_at NULLS LAST,w.created_at DESC,w.id LIMIT $5 OFFSET $6`,[this.tenant(),filters.status??null,filters.establishmentId??null,filters.competence??null,Math.min(Math.max(limit,1),100),offset]);
    return r.rows;
  }
  async getTask(id:string) {
    await this.ensureTaskDepartmentAccess(id);
    const r=await this.db.query(`SELECT w.*,w.work_code AS "workCode",w.due_at AS "dueAt",w.created_at AS "createdAt",e.cnpj,e.legal_name AS "establishmentName",p.department_code AS "departmentCode",p.name AS "processName"
      FROM ops.work_items w JOIN core.establishments e ON e.tenant_id=w.tenant_id AND e.id=w.establishment_id
      JOIN ops.process_versions v ON v.id=w.process_version_id JOIN ops.process_definitions p ON p.id=v.process_definition_id
      WHERE w.tenant_id=$1 AND w.id=$2`,[this.tenant(),id]);
    if(!r.rowCount) throw new NotFoundException('Tarefa não encontrada.');
    const [checklist,comments,history,documents,dependencies]=await Promise.all([
      this.db.query(`SELECT id,item_code AS "itemCode",title,required,status,notes FROM ops.work_item_checklist_items WHERE tenant_id=$1 AND work_item_id=$2 ORDER BY created_at`,[this.tenant(),id]),
      this.db.query(`SELECT id,author_user_id AS "authorUserId",visibility,message,created_at AS "createdAt" FROM ops.work_item_comments WHERE tenant_id=$1 AND work_item_id=$2 AND visibility='partner' ORDER BY created_at`,[this.tenant(),id]),
      this.db.query(`SELECT old_status AS "oldStatus",new_status AS "newStatus",reason,changed_at AS "changedAt" FROM ops.work_item_status_history WHERE tenant_id=$1 AND work_item_id=$2 ORDER BY changed_at`,[this.tenant(),id]),
      this.db.query(`SELECT d.id,d.file_name AS "fileName",d.media_type AS "mediaType",d.byte_size AS "byteSize",l.relation_type AS "relationType" FROM docs.work_item_documents l JOIN docs.documents d ON d.tenant_id=l.tenant_id AND d.id=l.document_id WHERE l.tenant_id=$1 AND l.work_item_id=$2 AND d.status='active' AND (d.classification<>'sensitive' OR EXISTS(SELECT 1 FROM core.membership_roles sm JOIN core.roles sr ON sr.id=sm.role_id WHERE sm.tenant_id=d.tenant_id AND sm.user_id=core.current_user_id() AND (sr.code IN ('partner-admin','orbe-manager','orbe-coordinator') OR (sm.department_code='PAYROLL' AND sr.code IN ('orbe-analyst','orbe-reviewer')))))`,[this.tenant(),id]),
      this.db.query(`SELECT depends_on_work_item_id AS "dependsOnWorkItemId" FROM ops.work_item_dependencies WHERE tenant_id=$1 AND work_item_id=$2`,[this.tenant(),id])
    ]);
    return {...r.rows[0],nextStatuses:WORKFLOW_TRANSITIONS[String(r.rows[0]?.status)]??[],checklist:checklist.rows,comments:comments.rows,history:history.rows,documents:documents.rows,dependencies:dependencies.rows};
  }
  async transitionTask(userId:string,id:string,toStatus:string,reason?:string) {
    await this.ensureTaskDepartmentAccess(id);
    if(!Object.hasOwn(WORKFLOW_TRANSITIONS,toStatus)) throw new BadRequestException('Status desconhecido.');
    const q=await this.db.query<{status:string;work_code:string}>(`SELECT status,work_code FROM ops.work_items WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[this.tenant(),id]);
    if(!q.rowCount) throw new NotFoundException('Tarefa não encontrada.');
    const from=requiredRow(q).status;
    if(!canTransition(from,toStatus)) throw new ConflictException(`Transição ${from} → ${toStatus} não permitida.`);
    if(toStatus==='in_progress') {
      const blockers=await this.db.query(`SELECT 1 FROM ops.work_item_dependencies d JOIN ops.work_items w ON w.tenant_id=d.tenant_id AND w.id=d.depends_on_work_item_id WHERE d.tenant_id=$1 AND d.work_item_id=$2 AND w.status NOT IN ('completed','delivered','approved') LIMIT 1`,[this.tenant(),id]);
      if(blockers.rowCount) throw new ConflictException('Existem tarefas predecessoras ainda não concluídas.');
    }
    if(toStatus==='approved') {
      const pendingApprovals=await this.db.query(`SELECT 1 FROM ops.work_item_approvals WHERE tenant_id=$1 AND work_item_id=$2 AND approval_type='technical_release' AND status='pending' LIMIT 1`,[this.tenant(),id]);
      if(pendingApprovals.rowCount) throw new ConflictException('Existe aprovação técnica pendente.');
      const pending=await this.db.query(`SELECT 1 FROM ops.work_item_checklist_items WHERE tenant_id=$1 AND work_item_id=$2 AND required=true AND status='pending' LIMIT 1`,[this.tenant(),id]);
      if(pending.rowCount) throw new ConflictException('Há itens obrigatórios de checklist pendentes.');
    }
    const update=await this.db.query(`UPDATE ops.work_items SET status=$3,
      started_at=CASE WHEN $3='in_progress' THEN COALESCE(started_at,now()) ELSE started_at END,
      delivered_at=CASE WHEN $3='delivered' THEN now() ELSE delivered_at END,
      completed_at=CASE WHEN $3='completed' THEN now() ELSE completed_at END,
      sla_remaining_seconds=CASE WHEN $3='waiting_partner' THEN GREATEST(COALESCE(EXTRACT(EPOCH FROM (due_at-now()))::int,0),0) WHEN $4='waiting_partner' THEN NULL ELSE sla_remaining_seconds END,
      sla_paused_at=CASE WHEN $3='waiting_partner' THEN now() WHEN $4='waiting_partner' THEN NULL ELSE sla_paused_at END,
      due_at=CASE WHEN $3='waiting_partner' THEN NULL WHEN $4='waiting_partner' THEN now()+make_interval(secs=>COALESCE(sla_remaining_seconds,0)::double precision) ELSE due_at END,
      sla_due_at=CASE WHEN $3='waiting_partner' THEN NULL WHEN $4='waiting_partner' THEN now()+make_interval(secs=>COALESCE(sla_remaining_seconds,0)::double precision) ELSE sla_due_at END,
      updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,updated_at AS "updatedAt"`,[this.tenant(),id,toStatus,from]);
    await this.db.query(`INSERT INTO ops.work_item_status_history(tenant_id,work_item_id,old_status,new_status,changed_by,reason) VALUES($1,$2,$3,$4,$5,$6)`,[this.tenant(),id,from,toStatus,userId,reason??null]);
    const event=toStatus==='waiting_partner'?'paused':from==='waiting_partner'?'resumed':toStatus==='completed'?'completed':null;
    if(event) await this.db.query(`INSERT INTO ops.sla_events(tenant_id,work_item_id,event_type,reason,actor_user_id) VALUES($1,$2,$3,$4,$5)`,[this.tenant(),id,event,reason??null,userId]);
    await this.audit('workflow.task.transitioned','work_item',id,{from,to:toStatus,reason});
    const requestor=await this.db.query<{requested_by:string;request_code:string}>(`SELECT i.requested_by,i.request_code FROM ops.intake_requests i JOIN ops.work_items w ON w.tenant_id=i.tenant_id AND w.intake_request_id=i.id WHERE w.tenant_id=$1 AND w.id=$2`,[this.tenant(),id]);
    if(requestor.rowCount && ['waiting_partner','approved','delivered','completed','correction'].includes(toStatus)) {
      const message=`A solicitação ${requiredRow(requestor).request_code} foi atualizada para ${toStatus}${reason?`: ${reason}`:''}.`;
      await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'workflow.status.changed','Atualização da solicitação',$3,'work_item',$4)`,[this.tenant(),requiredRow(requestor).requested_by,message,id]);
    }
    return update.rows[0];
  }
  async addComment(userId:string,id:string,message:string) {
    await this.ensureTaskDepartmentAccess(id);
    if(typeof message!=='string'||!message.trim()||message.length>5000) throw new BadRequestException('Comentário inválido.');
    const r=await this.db.query(`INSERT INTO ops.work_item_comments(tenant_id,work_item_id,author_user_id,visibility,message)
      VALUES($1,$2,$3,'partner',$4) RETURNING id,message,created_at AS "createdAt"`,[this.tenant(),id,userId,message.trim()]);
    if(!r.rowCount) throw new NotFoundException('Tarefa não encontrada.');
    const requestor=await this.db.query<{requested_by:string}>(`SELECT i.requested_by FROM ops.intake_requests i JOIN ops.work_items w ON w.tenant_id=i.tenant_id AND w.intake_request_id=i.id WHERE w.tenant_id=$1 AND w.id=$2`,[this.tenant(),id]);
    if(requestor.rowCount && requiredRow(requestor).requested_by!==userId) await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'workflow.comment.created','Novo comentário na solicitação',$3,'work_item',$4)`,[this.tenant(),requiredRow(requestor).requested_by,'A equipe adicionou um comentário à sua solicitação.',id]);
    await this.audit('workflow.comment.created','work_item',id,{});
    return requiredRow(r);
  }
  async updateChecklist(userId:string,taskId:string,itemId:string,status:string,notes?:string) {
    await this.ensureTaskDepartmentAccess(taskId);
    if(!['completed','not_applicable','pending'].includes(status)) throw new BadRequestException('Status de checklist inválido.');
    const r=await this.db.query(`UPDATE ops.work_item_checklist_items SET status=$4,completed_by=CASE WHEN $4='pending' THEN NULL ELSE $3::uuid END,completed_at=CASE WHEN $4='pending' THEN NULL ELSE now() END,notes=$5
      WHERE tenant_id=$1 AND work_item_id=$2 AND id=$6 RETURNING id,item_code AS "itemCode",title,status,completed_at AS "completedAt"`,[this.tenant(),taskId,userId,status,notes??null,itemId]);
    if(!r.rowCount) throw new NotFoundException('Item de checklist não encontrado.');
    await this.audit('workflow.checklist.updated','work_item',taskId,{itemId,status});
    return requiredRow(r);
  }
  async assignTask(userId:string,taskId:string,assigneeId:string,type:string) {
    await this.ensureTaskDepartmentAccess(taskId);
    if(!['executor','reviewer','approver','observer'].includes(type)) throw new BadRequestException('Tipo de atribuição inválido.');
    const compatible=await this.db.query(`SELECT 1 FROM ops.work_items w JOIN ops.process_versions v ON v.id=w.process_version_id JOIN ops.process_definitions p ON p.id=v.process_definition_id
      WHERE w.tenant_id=$1 AND w.id=$2 AND EXISTS(SELECT 1 FROM core.membership_roles mr WHERE mr.tenant_id=$1 AND mr.user_id=$3 AND (mr.department_code IN ('ALL','ADMIN') OR mr.department_code=p.department_code))`,[this.tenant(),taskId,assigneeId]);
    if(!compatible.rowCount) throw new BadRequestException('O usuário designado não pertence ao departamento da tarefa ou não é membro ativo deste escritório.');
    const r=await this.db.query(`INSERT INTO ops.task_assignments(tenant_id,work_item_id,user_id,assignment_type,assigned_by)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING tenant_id,work_item_id AS "workItemId",user_id AS "userId",assignment_type AS "assignmentType"`,[this.tenant(),taskId,assigneeId,type,userId]);
    if(!r.rowCount) return {taskId,userId:assigneeId,assignmentType:type,alreadyAssigned:true};
    await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'workflow.assigned','Nova tarefa atribuída','Uma tarefa foi atribuída a você. Consulte sua fila de produção.','work_item',$3)`,[this.tenant(),assigneeId,taskId]);
    await this.audit('workflow.task.assigned','work_item',taskId,{assigneeId,type});
    return requiredRow(r);
  }
  async addDependency(taskId:string,dependsOnId:string) {
    await this.ensureTaskDepartmentAccess(taskId); await this.ensureTaskDepartmentAccess(dependsOnId);
    await this.lock('dependencies');
    const cycle=await this.db.query(`WITH RECURSIVE reach(id) AS (SELECT depends_on_work_item_id FROM ops.work_item_dependencies WHERE tenant_id=$1 AND work_item_id=$2 UNION SELECT d.depends_on_work_item_id FROM ops.work_item_dependencies d JOIN reach r ON d.work_item_id=r.id WHERE d.tenant_id=$1) SELECT 1 FROM reach WHERE id=$3 LIMIT 1`,[this.tenant(),dependsOnId,taskId]);
    if(taskId===dependsOnId||cycle.rowCount) throw new ConflictException('Dependência criaria ciclo no workflow.');
    const r=await this.db.query(`INSERT INTO ops.work_item_dependencies(tenant_id,work_item_id,depends_on_work_item_id) VALUES($1,$2,$3) RETURNING work_item_id AS "workItemId",depends_on_work_item_id AS "dependsOnWorkItemId"`,[this.tenant(),taskId,dependsOnId]);
    return requiredRow(r);
  }
  async createApproval(userId:string,taskId:string,type:string,approverId?:string) {
    await this.ensureTaskDepartmentAccess(taskId);
    if(!['partner_acceptance','technical_release','delivery_acceptance'].includes(type)) throw new BadRequestException('Tipo de aprovação inválido.');
    const r=await this.db.query(`INSERT INTO ops.work_item_approvals(tenant_id,work_item_id,requested_by,approver_user_id,approval_type) VALUES($1,$2,$3,$4,$5) RETURNING id,status,approval_type AS "approvalType",requested_at AS "requestedAt"`,[this.tenant(),taskId,userId,approverId??null,type]);
    if(approverId) await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'workflow.approval.requested','Aprovação solicitada','Há uma tarefa aguardando sua aprovação.','work_item_approval',$3)`,[this.tenant(),approverId,requiredRow(r).id]);
    await this.audit('workflow.approval.created','work_item_approval',requiredRow(r).id,{taskId,type});
    return requiredRow(r);
  }
  async decideApproval(userId:string,approvalId:string,decision:string,notes?:string) {
    const approvalTask=await this.db.query<{work_item_id:string}>(`SELECT work_item_id FROM ops.work_item_approvals WHERE tenant_id=$1 AND id=$2`,[this.tenant(),approvalId]);
    if(!approvalTask.rowCount) throw new NotFoundException('Aprovação não encontrada.');
    await this.ensureTaskDepartmentAccess(requiredRow(approvalTask).work_item_id);
    if(!['approved','rejected'].includes(decision)) throw new BadRequestException('Decisão inválida.');
    const r=await this.db.query(`UPDATE ops.work_item_approvals SET status=$3,approver_user_id=$2,decision_notes=$4,decided_at=now()
      WHERE tenant_id=$1 AND id=$5 AND status='pending' AND (approver_user_id IS NULL OR approver_user_id=$2) RETURNING id,work_item_id AS "workItemId",status,approval_type AS "approvalType"`,[this.tenant(),userId,decision,notes??null,approvalId]);
    if(!r.rowCount) throw new ConflictException('Aprovação inexistente, já decidida ou atribuída a outro usuário.');
    const requestor=await this.db.query<{requested_by:string}>(`SELECT a.requested_by FROM ops.work_item_approvals a WHERE a.tenant_id=$1 AND a.id=$2`,[this.tenant(),approvalId]);
    if(requestor.rowCount) await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'workflow.approval.decided','Aprovação decidida',$3,'work_item_approval',$4)`,[this.tenant(),requiredRow(requestor).requested_by,`Sua solicitação de aprovação foi ${decision}.`,approvalId]);
    await this.audit('workflow.approval.decided','work_item_approval',approvalId,{decision});
    return requiredRow(r);
  }
  async listApprovals(taskId:string) {
    await this.ensureTaskDepartmentAccess(taskId);
    const r=await this.db.query(`SELECT id,work_item_id AS "workItemId",approval_type AS "approvalType",status,decision_notes AS "decisionNotes",requested_at AS "requestedAt",decided_at AS "decidedAt" FROM ops.work_item_approvals WHERE tenant_id=$1 AND work_item_id=$2 ORDER BY requested_at DESC`,[this.tenant(),taskId]);
    return r.rows;
  }
  async createDelivery(userId:string,input:{establishmentId:string;competence?:string;departmentCode:string;items:{documentId:string;workItemId:string;label:string}[]}) {
    if(!input.items?.length) throw new BadRequestException('Entrega precisa conter ao menos um documento.');
    if(!['FISCAL','ACCOUNTING','PAYROLL','CORPORATE','GENERAL'].includes(input.departmentCode)) throw new BadRequestException('Departamento da entrega inválido.');
    if(input.competence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('Competência da entrega inválida.');
    const tenant=this.tenant(), id=randomUUID(), code=this.code('DEL');
    const establishment=await this.db.query(`SELECT 1 FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[tenant,input.establishmentId]);
    if(!establishment.rowCount) throw new NotFoundException('Estabelecimento não encontrado.');
    if(input.items.some(item=>!item.workItemId)) throw new BadRequestException('Cada documento de entrega deve estar vinculado a uma tarefa aprovada.');
    // Same order in every request, so two deliveries never wait for each other.
    const items=[...input.items as {documentId:string;workItemId:string;label:string}[]].sort((a,b)=>a.workItemId.localeCompare(b.workItemId));
    for (const item of items) {
      await this.ensureDocumentAccess(item.documentId,input.departmentCode);
      await this.ensureTaskDepartmentAccess(item.workItemId);
      const task=await this.db.query(`SELECT w.status,w.establishment_id,p.department_code FROM ops.work_items w JOIN ops.process_versions v ON v.id=w.process_version_id JOIN ops.process_definitions p ON p.id=v.process_definition_id WHERE w.tenant_id=$1 AND w.id=$2 FOR UPDATE OF w`,[tenant,item.workItemId]);
      if(!task.rowCount || requiredRow(task).establishment_id!==input.establishmentId || requiredRow(task).department_code!==input.departmentCode || !['approved','delivered','completed'].includes(requiredRow(task).status)) throw new ConflictException('A entrega só pode incluir documentos de tarefas aprovadas do mesmo CNPJ e departamento.');
    }
    await this.db.query(`INSERT INTO ops.deliveries(tenant_id,id,delivery_code,establishment_id,competence,department_code,status,created_by) VALUES($1,$2,$3,$4,$5,$6,'ready',$7)`,[tenant,id,code,input.establishmentId,input.competence??null,input.departmentCode,userId]);
    for(const item of items) {
      await this.db.query(`INSERT INTO ops.delivery_items(tenant_id,delivery_id,document_id,work_item_id,item_label) VALUES($1,$2,$3,$4,$5)`,[tenant,id,item.documentId,item.workItemId,item.label]);
      await this.db.query(`UPDATE ops.work_item_checklist_items SET status='completed',completed_by=$3,completed_at=now(),notes='Concluído pela geração do pacote de entrega.' WHERE tenant_id=$1 AND work_item_id=$2 AND item_code='INTAKE.DELIVERY'`,[tenant,item.workItemId,userId]);
      await this.db.query(`INSERT INTO docs.work_item_documents(tenant_id,work_item_id,document_id,relation_type) VALUES($1,$2,$3,'output') ON CONFLICT DO NOTHING`,[tenant,item.workItemId,item.documentId]);
      const moved=await this.db.query<{id:string}>(`UPDATE ops.work_items SET status='delivered',delivered_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status='approved' RETURNING id`,[tenant,item.workItemId]);
      if(moved.rowCount) {
        await this.db.query(`INSERT INTO ops.work_item_status_history(tenant_id,work_item_id,old_status,new_status,changed_by,reason) VALUES($1,$2,'approved','delivered',$3,'Incluída em pacote de entrega')`,[tenant,item.workItemId,userId]);
        await this.db.query(`INSERT INTO ops.sla_events(tenant_id,work_item_id,event_type,reason,actor_user_id) VALUES($1,$2,'delivered','Entrega disponibilizada ao parceiro.',$3)`,[tenant,item.workItemId,userId]);
      }
    }
    await this.audit('portal.delivery.created','delivery',id,{deliveryCode:code,itemCount:input.items.length});
    const requestors=await this.db.query<{requested_by:string}>(`SELECT DISTINCT i.requested_by FROM ops.delivery_items di JOIN ops.work_items w ON w.tenant_id=di.tenant_id AND w.id=di.work_item_id JOIN ops.intake_requests i ON i.tenant_id=w.tenant_id AND i.id=w.intake_request_id WHERE di.tenant_id=$1 AND di.delivery_id=$2`,[tenant,id]);
    for(const requestor of requestors.rows) await this.db.query(`INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id) VALUES($1,$2,'portal.delivery.created','Nova entrega disponível',$3,'delivery',$4)`,[tenant,requestor.requested_by,`O pacote ${code} está disponível para consulta e confirmação.`,id]);
    return this.db.query(`UPDATE ops.deliveries SET status='delivered',delivered_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,delivery_code AS "deliveryCode",status,delivered_at AS "deliveredAt"`,[tenant,id]).then(r=>r.rows[0]);
  }
  async listDeliveries(limit=50) {
    const r = await this.db.query<{id: string; documentIds: string[]}>(`
      SELECT d.id,d.delivery_code AS "deliveryCode",d.establishment_id AS "establishmentId",
             d.competence,d.department_code AS "departmentCode",d.status,d.delivered_at AS "deliveredAt",
             array_agg(i.document_id ORDER BY i.item_label,i.document_id) AS "documentIds"
      FROM ops.deliveries d JOIN ops.delivery_items i ON i.tenant_id=d.tenant_id AND i.delivery_id=d.id
      WHERE d.tenant_id=$1 AND d.status IN ('delivered','acknowledged')
        AND EXISTS (
          SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
          JOIN core.role_permissions rp ON rp.role_id=r.id JOIN core.permissions p ON p.id=rp.permission_id
          WHERE mr.tenant_id=d.tenant_id AND mr.user_id=core.current_user_id() AND p.code='portal.delivery.read'
            AND (mr.department_code IN ('ALL','ADMIN') OR mr.department_code=d.department_code)
            AND (r.code<>'partner-operator' OR EXISTS (
              SELECT 1 FROM ops.work_items w
              JOIN ops.intake_requests ir ON ir.tenant_id=w.tenant_id AND ir.id=w.intake_request_id
              WHERE w.tenant_id=i.tenant_id AND w.id=i.work_item_id AND ir.requested_by=core.current_user_id()
            ))
        )
      GROUP BY d.tenant_id,d.id ORDER BY d.created_at DESC LIMIT $2`,
      [this.tenant(), Math.min(Math.max(limit || 50,1),100)]);
    const ids = [...new Set(r.rows.flatMap(row => row.documentIds))];
    if (!ids.length) return [];
    const documents = await this.accessibleDocuments(ids);
    const byId = new Map(documents.map(({id, fileName}) => [id, {id, fileName}]));
    return r.rows.map(({documentIds, ...delivery}) => {
      const items = documentIds.flatMap(id => byId.get(id) ?? []);
      return {...delivery, documentCount: items.length, items};
    });
  }
  async acknowledgeDelivery(userId:string,id:string) {
    const r=await this.db.query(`UPDATE ops.deliveries SET status='acknowledged',acknowledged_at=now() WHERE tenant_id=$1 AND id=$2 AND status='delivered' RETURNING id,delivery_code AS "deliveryCode",status,acknowledged_at AS "acknowledgedAt"`,[this.tenant(),id]);
    if(!r.rowCount) throw new ConflictException('Entrega não encontrada ou já confirmada.');
    const tasks=await this.db.query<{work_item_id:string}>(`SELECT DISTINCT work_item_id FROM ops.delivery_items WHERE tenant_id=$1 AND delivery_id=$2 AND work_item_id IS NOT NULL`,[this.tenant(),id]);
    for(const task of tasks.rows) {
      const done=await this.db.query(`UPDATE ops.work_items SET status='completed',completed_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status='delivered' RETURNING id`,[this.tenant(),task.work_item_id]);
      if(done.rowCount) await this.db.query(`INSERT INTO ops.work_item_status_history(tenant_id,work_item_id,old_status,new_status,changed_by,reason) VALUES($1,$2,'delivered','completed',$3,'Recebimento da entrega confirmado pelo parceiro')`,[this.tenant(),task.work_item_id,userId]);
    }
    await this.audit('portal.delivery.acknowledged','delivery',id,{userId,completedTasks:tasks.rowCount});
    return requiredRow(r);
  }
  async listNotifications(limit=50) {
    const r=await this.db.query(`SELECT id,notification_type AS type,title,body,entity_type AS "entityType",entity_id AS "entityId",read_at AS "readAt",created_at AS "createdAt" FROM ops.portal_notifications WHERE tenant_id=$1 AND recipient_user_id=core.current_user_id() ORDER BY created_at DESC LIMIT $2`,[this.tenant(),Math.min(Math.max(limit,1),100)]);
    return r.rows;
  }
  async markNotificationRead(id:string) {
    const r=await this.db.query(`UPDATE ops.portal_notifications SET read_at=now() WHERE tenant_id=$1 AND id=$2 AND recipient_user_id=core.current_user_id() RETURNING id,read_at AS "readAt"`,[this.tenant(),id]);
    if(!r.rowCount) throw new NotFoundException('Notificação não encontrada.'); return requiredRow(r);
  }
}
