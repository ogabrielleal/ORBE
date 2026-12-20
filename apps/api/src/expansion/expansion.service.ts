import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { validateEngagementTransition, toCents } from './expansion.engines.js';

type ServiceType = 'tax_consulting' | 'business_consulting' | 'audit' | 'expert_accounting' | 'specialized_project' | 'irpf';
type EngagementStatus = 'draft' | 'scoped' | 'awaiting_documents' | 'in_progress' | 'in_review' | 'awaiting_approval' | 'delivered' | 'closed' | 'cancelled';

const SERVICE_CODES: Record<ServiceType, string> = {
  tax_consulting: 'TAX_CONSULTING',
  business_consulting: 'BUSINESS_CONSULTING',
  audit: 'AUDIT',
  expert_accounting: 'ACCOUNTING_EXPERT',
  specialized_project: 'SPECIAL_PROJECT',
  irpf: 'IRPF'
};
const CHECKLISTS: Record<ServiceType, Array<[string, string]>> = {
  tax_consulting: [['SCOPE', 'Escopo e objetivo aprovados'], ['DOCUMENTS', 'Documentos e dados recebidos'], ['ANALYSIS', 'Análise técnica concluída'], ['REVIEW', 'Revisão técnica realizada'], ['DELIVERABLE', 'Entregável aprovado']],
  business_consulting: [['SCOPE', 'Escopo e indicadores definidos'], ['BASELINE', 'Dados-base validados'], ['ANALYSIS', 'Diagnóstico concluído'], ['ACTION_PLAN', 'Plano de ação revisado'], ['DELIVERABLE', 'Relatório aprovado']],
  audit: [['INDEPENDENCE', 'Independência e competência avaliadas'], ['PLANNING', 'Planejamento e riscos documentados'], ['EVIDENCE', 'Evidências e testes concluídos'], ['FINDINGS', 'Achados revisados'], ['REPORT', 'Relatório aprovado']],
  expert_accounting: [['APPOINTMENT', 'Nomeação ou contratação validada'], ['QUESTIONS', 'Quesitos recebidos e classificados'], ['DOCUMENTS', 'Documentos e evidências recebidos'], ['CALCULATIONS', 'Cálculos e análises revisados'], ['REPORT', 'Laudo ou parecer aprovado']],
  specialized_project: [['SCOPE', 'Escopo aprovado'], ['PLAN', 'Plano de execução aprovado'], ['EXECUTION', 'Execução concluída'], ['REVIEW', 'Revisão técnica concluída'], ['DELIVERABLE', 'Entregáveis aprovados']],
  irpf: [['IDENTITY', 'Identificação do declarante validada'], ['DOCUMENTS', 'Documentação recebida'], ['ITEMS', 'Rendimentos e deduções classificados'], ['CALCULATION', 'Cálculo revisado'], ['APPROVAL', 'Declaração aprovada pelo responsável']]
};

@Injectable()
export class ExpansionService {
  constructor(private readonly db: TenantDatabaseService) {}
  private tenant(): string { return this.db.currentTenantId(); }

  private async audit(userId: string, action: string, entityType: string, entityId: string, details: Record<string, unknown> = {}) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [this.tenant(), userId, action, entityType, entityId, JSON.stringify(details)]);
  }

  private async emit(eventType: string, aggregateType: string, aggregateId: string, payload: Record<string, unknown>) {
    await this.db.query(`INSERT INTO integration.outbox_events(tenant_id,event_type,aggregate_type,aggregate_id,payload) VALUES($1,$2,$3,$4,$5::jsonb)`, [this.tenant(), eventType, aggregateType, aggregateId, JSON.stringify(payload)]);
  }

  async dashboard() {
    const [engagements, bpo, irpf, hours] = await Promise.all([
      this.db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE status NOT IN ('closed','cancelled'))::int AS open,count(*) FILTER(WHERE status='in_review')::int AS in_review,count(*) FILTER(WHERE due_date<current_date AND status NOT IN ('closed','cancelled','delivered'))::int AS overdue FROM expansion.engagements WHERE tenant_id=$1`, [this.tenant()]),
      this.db.query(`SELECT (SELECT count(*)::int FROM expansion.bpo_payables WHERE tenant_id=$1 AND status NOT IN ('paid','cancelled','rejected')) AS open_payables,(SELECT coalesce(sum(amount_cents-amount_paid_cents),0)::text FROM expansion.bpo_payables WHERE tenant_id=$1 AND status NOT IN ('paid','cancelled','rejected')) AS payable_balance_cents,(SELECT count(*)::int FROM expansion.bpo_receivables WHERE tenant_id=$1 AND status NOT IN ('received','cancelled')) AS open_receivables,(SELECT coalesce(sum(amount_cents-amount_received_cents),0)::text FROM expansion.bpo_receivables WHERE tenant_id=$1 AND status NOT IN ('received','cancelled')) AS receivable_balance_cents,(SELECT count(*)::int FROM expansion.bpo_bank_transactions WHERE tenant_id=$1 AND status='unmatched') AS unmatched_bank_transactions`, [this.tenant()]),
      this.db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE status NOT IN ('filed','closed','cancelled'))::int AS open,count(*) FILTER(WHERE status='in_review')::int AS in_review FROM expansion.irpf_cases WHERE tenant_id=$1`, [this.tenant()]),
      this.db.query(`SELECT coalesce(sum(minutes),0)::int AS minutes_pending FROM expansion.time_entries WHERE tenant_id=$1 AND status='pending_approval'`, [this.tenant()])
    ]);
    return { engagements: engagements.rows[0], bpo: bpo.rows[0], irpf: irpf.rows[0], pendingTimeMinutes: hours.rows[0]?.minutes_pending ?? 0 };
  }

  async listEngagements(filters: { serviceType?: string; status?: string; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(Number.isInteger(filters.limit) ? Number(filters.limit) : 50, 200));
    const r = await this.db.query(`SELECT e.id,e.engagement_code AS "engagementCode",e.service_type AS "serviceType",e.service_code AS "serviceCode",e.title,e.client_name AS "clientName",e.establishment_id AS "establishmentId",s.legal_name AS "establishmentName",e.status,e.priority,e.competence,e.due_date AS "dueDate",e.fee_cents::text AS "feeCents",e.budget_cents::text AS "budgetCents",e.actual_cost_cents::text AS "actualCostCents",e.owner_user_id AS "ownerUserId",e.created_at AS "createdAt",e.updated_at AS "updatedAt" FROM expansion.engagements e LEFT JOIN core.establishments s ON s.tenant_id=e.tenant_id AND s.id=e.establishment_id WHERE e.tenant_id=$1 AND ($2::text IS NULL OR e.service_type=$2) AND ($3::text IS NULL OR e.status=$3) ORDER BY e.created_at DESC LIMIT $4`, [this.tenant(), filters.serviceType ?? null, filters.status ?? null, limit]);
    return r.rows;
  }

  async getEngagement(id: string) {
    const r = await this.db.query(`SELECT e.*,e.engagement_code AS "engagementCode",e.service_type AS "serviceType",e.service_code AS "serviceCode",e.client_name AS "clientName",e.client_reference AS "clientReference",e.establishment_id AS "establishmentId",e.contract_id AS "contractId",e.work_item_id AS "workItemId",e.scope_json AS "scope",e.fee_cents::text AS "feeCents",e.budget_cents::text AS "budgetCents",e.actual_cost_cents::text AS "actualCostCents",e.owner_user_id AS "ownerUserId",e.due_date AS "dueDate",e.created_at AS "createdAt" FROM expansion.engagements e WHERE e.tenant_id=$1 AND e.id=$2`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Projeto ou contratação especializada não encontrado.');
    const [checklist, workpapers, findings, recommendations, deliverables, timeEntries, auditProcedures, events] = await Promise.all([
      this.db.query(`SELECT id,item_code AS "itemCode",title,required,status,notes,completed_at AS "completedAt" FROM expansion.engagement_checklist_items WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at`, [this.tenant(), id]),
      this.db.query(`SELECT id,workpaper_code AS "workpaperCode",version_number AS "versionNumber",workpaper_type AS "workpaperType",title,status,owner_user_id AS "ownerUserId",reviewer_user_id AS "reviewerUserId" FROM expansion.workpapers WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,finding_code AS "findingCode",severity,title,status,due_date AS "dueDate" FROM expansion.findings WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,title,priority,expected_benefit_cents::text AS "expectedBenefitCents",estimated_cost_cents::text AS "estimatedCostCents",effort_days AS "effortDays",status,due_date AS "dueDate" FROM expansion.recommendations WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,deliverable_code AS "deliverableCode",deliverable_type AS "deliverableType",title,status,document_id AS "documentId" FROM expansion.deliverables WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,user_id AS "userId",work_date AS "workDate",minutes,amount_cents::text AS "amountCents",billable,status,approved_by AS "approvedBy" FROM expansion.time_entries WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY work_date DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,procedure_code AS "procedureCode",title,sample_size AS "sampleSize",exception_count AS "exceptionCount",status FROM expansion.audit_procedures WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at`, [this.tenant(), id]),
      this.db.query(`SELECT id,event_type AS "eventType",from_status AS "fromStatus",to_status AS "toStatus",description,metadata,actor_user_id AS "actorUserId",occurred_at AS "occurredAt" FROM expansion.engagement_events WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY occurred_at DESC LIMIT 100`, [this.tenant(), id])
    ]);
    return { ...r.rows[0], checklist: checklist.rows, workpapers: workpapers.rows, findings: findings.rows, recommendations: recommendations.rows, deliverables: deliverables.rows, timeEntries: timeEntries.rows, auditProcedures: auditProcedures.rows, events: events.rows };
  }

  async createEngagement(userId: string, input: {
    serviceType: ServiceType; title: string; description?: string; clientName?: string; clientReference?: string;
    establishmentId?: string; contractId?: string; workItemId?: string; competence?: string; priority?: string;
    scope?: Record<string, unknown>; feeCents?: string | number; budgetCents?: string | number; ownerUserId?: string; dueDate?: string;
  }) {
    if (!input || !Object.hasOwn(SERVICE_CODES, input.serviceType)) throw new BadRequestException('Tipo de serviço especializado inválido.');
    if (typeof input.title !== 'string' || input.title.trim().length < 3 || input.title.length > 240) throw new BadRequestException('Informe um título entre 3 e 240 caracteres.');
    const fee = parseCents(input.feeCents ?? 0, 'feeCents');
    const budget = parseCents(input.budgetCents ?? 0, 'budgetCents');
    if (fee < 0n || budget < 0n) throw new BadRequestException('Honorários e orçamento não podem ser negativos.');
    if (input.competence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('Competência inválida. Use AAAA-MM.');
    const serviceCode = SERVICE_CODES[input.serviceType];
    if (input.establishmentId) {
      const est = await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), input.establishmentId]);
      if (!est.rowCount) throw new NotFoundException('Estabelecimento ativo não encontrado nesta carteira.');
    }
    if (input.contractId) {
      const contract = await this.db.query(`SELECT c.id FROM core.contracts c JOIN core.contract_services cs ON cs.tenant_id=c.tenant_id AND cs.contract_id=c.id WHERE c.tenant_id=$1 AND c.id=$2 AND c.status='active' AND cs.service_code=$3 AND cs.active=true`, [this.tenant(), input.contractId, serviceCode]);
      if (!contract.rowCount) throw new ConflictException('O contrato informado não está ativo ou não contempla este serviço.');
    }
    if (input.workItemId) {
      const task = await this.db.query(`SELECT id,establishment_id AS "establishmentId" FROM ops.work_items WHERE tenant_id=$1 AND id=$2`, [this.tenant(), input.workItemId]);
      if (!task.rowCount || (input.establishmentId && requiredRow(task).establishmentId !== input.establishmentId)) throw new NotFoundException('A tarefa vinculada não existe nesta carteira ou pertence a outro estabelecimento.');
    }
    const code = `EXP-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const row = await this.db.query(`INSERT INTO expansion.engagements(tenant_id,engagement_code,service_type,service_code,title,description,client_name,client_reference,establishment_id,contract_id,work_item_id,competence,priority,scope_json,fee_cents,budget_cents,owner_user_id,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19) RETURNING id,engagement_code AS "engagementCode",service_type AS "serviceType",service_code AS "serviceCode",title,status,created_at AS "createdAt"`, [this.tenant(), code, input.serviceType, serviceCode, input.title.trim(), input.description ?? null, input.clientName ?? null, input.clientReference ?? null, input.establishmentId ?? null, input.contractId ?? null, input.workItemId ?? null, input.competence ?? null, input.priority ?? 'normal', JSON.stringify(input.scope ?? {}), fee.toString(), budget.toString(), input.ownerUserId ?? null, input.dueDate ?? null, userId]);
    const engagementId = requiredRow(row).id as string;
    for (const [itemCode, title] of CHECKLISTS[input.serviceType]) {
      await this.db.query(`INSERT INTO expansion.engagement_checklist_items(tenant_id,engagement_id,item_code,title) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [this.tenant(), engagementId, itemCode, title]);
    }
    await this.db.query(`INSERT INTO expansion.engagement_events(tenant_id,engagement_id,event_type,to_status,description,metadata,actor_user_id) VALUES($1,$2,'engagement.created','draft','Projeto de expansão criado.',$3::jsonb,$4)`, [this.tenant(), engagementId, JSON.stringify({ serviceType: input.serviceType, serviceCode }), userId]);
    await this.audit(userId, 'expansion.engagement.created', 'engagement', engagementId, { serviceType: input.serviceType, serviceCode });
    await this.emit('expansion.engagement.created', 'engagement', engagementId, { serviceType: input.serviceType, serviceCode, title: input.title });
    return requiredRow(row);
  }

  async transitionEngagement(userId: string, id: string, toStatus: EngagementStatus, reason?: string) {
    const current = await this.db.query(`SELECT status,service_type AS "serviceType" FROM expansion.engagements WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Projeto não encontrado.');
    try { validateEngagementTransition(requiredRow(current).status, toStatus); } catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Transição inválida.'); }
    if (toStatus === 'in_review') {
      const pending = await this.db.query(`SELECT count(*)::int AS total FROM expansion.engagement_checklist_items WHERE tenant_id=$1 AND engagement_id=$2 AND required=true AND status='pending'`, [this.tenant(), id]);
      if ((pending.rows[0]?.total ?? 0) > 0) throw new ConflictException('Conclua ou marque como não aplicável todos os itens obrigatórios do checklist antes da revisão.');
    }
    if (toStatus === 'delivered') {
      const deliverable = await this.db.query(`SELECT count(*)::int AS total FROM expansion.deliverables WHERE tenant_id=$1 AND engagement_id=$2 AND status IN ('approved','delivered') AND document_id IS NOT NULL`, [this.tenant(), id]);
      if ((deliverable.rows[0]?.total ?? 0) < 1) throw new ConflictException('A entrega exige ao menos um entregável aprovado e vinculado ao GED.');
    }
    if (toStatus === 'closed') {
      const pending = await this.db.query(`SELECT count(*)::int AS total FROM expansion.deliverables WHERE tenant_id=$1 AND engagement_id=$2 AND status NOT IN ('delivered')`, [this.tenant(), id]);
      const unapprovedHours = await this.db.query(`SELECT count(*)::int AS total FROM expansion.time_entries WHERE tenant_id=$1 AND engagement_id=$2 AND status='pending_approval'`, [this.tenant(), id]);
      if ((pending.rows[0]?.total ?? 0) > 0 || (unapprovedHours.rows[0]?.total ?? 0) > 0) throw new ConflictException('Para encerrar, todos os entregáveis devem estar entregues e os apontamentos de horas precisam estar aprovados ou rejeitados.');
    }
    const update = await this.db.query(`UPDATE expansion.engagements SET status=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,updated_at AS "updatedAt"`, [this.tenant(), id, toStatus]);
    await this.db.query(`INSERT INTO expansion.engagement_events(tenant_id,engagement_id,event_type,from_status,to_status,description,actor_user_id) VALUES($1,$2,'engagement.status_changed',$3,$4,$5,$6)`, [this.tenant(), id, requiredRow(current).status, toStatus, reason ?? null, userId]);
    await this.audit(userId, 'expansion.engagement.status_changed', 'engagement', id, { from: requiredRow(current).status, to: toStatus, reason });
    await this.emit('expansion.engagement.status_changed', 'engagement', id, { from: requiredRow(current).status, to: toStatus });
    return update.rows[0];
  }

  async updateChecklistItem(userId: string, engagementId: string, itemId: string, input: { status: 'pending' | 'completed' | 'not_applicable'; notes?: string }) {
    if (!['pending', 'completed', 'not_applicable'].includes(input.status)) throw new BadRequestException('Status de checklist inválido.');
    const engagement = await this.assertEngagement(engagementId);
    if (['closed','cancelled'].includes(engagement.status)) throw new ConflictException('Projeto encerrado não aceita alterações no checklist.');
    const r = await this.db.query(`UPDATE expansion.engagement_checklist_items SET status=$4,notes=$5,completed_by=CASE WHEN $4='completed' THEN $3::uuid ELSE NULL END,completed_at=CASE WHEN $4='completed' THEN now() ELSE NULL END WHERE tenant_id=$1 AND engagement_id=$2 AND id=$6 RETURNING id,item_code AS "itemCode",title,status,notes,completed_at AS "completedAt"`, [this.tenant(), engagementId, userId, input.status, input.notes ?? null, itemId]);
    if (!r.rowCount) throw new NotFoundException('Item de checklist não encontrado.');
    await this.audit(userId, 'expansion.checklist.updated', 'engagement_checklist_item', itemId, { engagementId, status: input.status });
    return r.rows[0];
  }

  async listWorkpapers(engagementId: string) {
    const r = await this.db.query(`SELECT id,workpaper_code AS "workpaperCode",version_number AS "versionNumber",workpaper_type AS "workpaperType",title,objective,methodology,conclusion,status,source_document_id AS "sourceDocumentId",output_document_id AS "outputDocumentId",owner_user_id AS "ownerUserId",reviewer_user_id AS "reviewerUserId",reviewed_at AS "reviewedAt",created_at AS "createdAt" FROM expansion.workpapers WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), engagementId]);
    return r.rows;
  }

  async createWorkpaper(userId: string, engagementId: string, input: { code: string; title: string; type?: string; objective?: string; methodology?: string; sourceDocumentId?: string }) {
    const engagement = await this.db.query(`SELECT status FROM expansion.engagements WHERE tenant_id=$1 AND id=$2`, [this.tenant(), engagementId]);
    if (!engagement.rowCount) throw new NotFoundException('Projeto não encontrado.');
    if (!['scoped', 'awaiting_documents', 'in_progress', 'in_review'].includes(requiredRow(engagement).status)) throw new ConflictException('O projeto não está em uma etapa que permita criar papel de trabalho.');
    if (typeof input.code !== 'string' || !/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(input.code)) throw new BadRequestException('Código de papel de trabalho inválido.');
    if (input.sourceDocumentId) await this.assertDocument(input.sourceDocumentId);
    const r = await this.db.query(`INSERT INTO expansion.workpapers(tenant_id,engagement_id,workpaper_code,workpaper_type,title,objective,methodology,source_document_id,owner_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,workpaper_code AS "workpaperCode",title,status,owner_user_id AS "ownerUserId"`, [this.tenant(), engagementId, input.code, input.type ?? 'other', input.title, input.objective ?? null, input.methodology ?? null, input.sourceDocumentId ?? null, userId]);
    await this.audit(userId, 'expansion.workpaper.created', 'workpaper', requiredRow(r).id, { engagementId, code: input.code });
    return r.rows[0];
  }

  async submitWorkpaper(userId: string, id: string, input: { conclusion?: string; outputDocumentId?: string }) {
    if (input.outputDocumentId) await this.assertDocument(input.outputDocumentId);
    const r = await this.db.query(`UPDATE expansion.workpapers SET conclusion=$3,output_document_id=$4,status='ready_review',updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status IN ('draft','in_progress','rejected') RETURNING id,engagement_id AS "engagementId",owner_user_id AS "ownerUserId",status`, [this.tenant(), id, input.conclusion ?? null, input.outputDocumentId ?? null]);
    if (!r.rowCount) throw new ConflictException('Papel de trabalho inexistente ou em estado que não permite envio para revisão.');
    await this.audit(userId, 'expansion.workpaper.submitted', 'workpaper', id, { engagementId: requiredRow(r).engagementId });
    return r.rows[0];
  }

  async reviewWorkpaper(userId: string, id: string, decision: 'approved' | 'rejected', notes?: string) {
    if (!['approved', 'rejected'].includes(decision)) throw new BadRequestException('Decisão de revisão inválida.');
    const current = await this.db.query(`SELECT owner_user_id AS "ownerUserId",engagement_id AS "engagementId" FROM expansion.workpapers WHERE tenant_id=$1 AND id=$2 AND status='ready_review' FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Papel de trabalho não está aguardando revisão.');
    if (requiredRow(current).ownerUserId === userId) throw new ConflictException('O executor não pode revisar o próprio papel de trabalho.');
    const r = await this.db.query(`UPDATE expansion.workpapers SET status=$3,reviewer_user_id=$4,reviewed_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,reviewer_user_id AS "reviewerUserId",reviewed_at AS "reviewedAt"`, [this.tenant(), id, decision, userId]);
    await this.audit(userId, `expansion.workpaper.${decision}`, 'workpaper', id, { engagementId: requiredRow(current).engagementId, notes });
    return r.rows[0];
  }

  async listFindings(engagementId: string) {
    const r = await this.db.query(`SELECT id,finding_code AS "findingCode",severity,title,criteria,condition,cause,effect,recommendation,management_response AS "managementResponse",status,owner_user_id AS "ownerUserId",due_date AS "dueDate",created_at AS "createdAt" FROM expansion.findings WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), engagementId]);
    return r.rows;
  }

  async createFinding(userId: string, engagementId: string, input: { code: string; title: string; severity?: string; workpaperId?: string; criteria?: string; condition?: string; cause?: string; effect?: string; recommendation?: string; ownerUserId?: string; dueDate?: string }) {
    await this.assertEngagement(engagementId);
    if (input.workpaperId) {
      const wp = await this.db.query(`SELECT id FROM expansion.workpapers WHERE tenant_id=$1 AND engagement_id=$2 AND id=$3`, [this.tenant(), engagementId, input.workpaperId]);
      if (!wp.rowCount) throw new NotFoundException('Papel de trabalho não encontrado neste projeto.');
    }
    const r = await this.db.query(`INSERT INTO expansion.findings(tenant_id,engagement_id,workpaper_id,finding_code,severity,title,criteria,condition,cause,effect,recommendation,owner_user_id,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,finding_code AS "findingCode",severity,title,status`, [this.tenant(), engagementId, input.workpaperId ?? null, input.code, input.severity ?? 'medium', input.title, input.criteria ?? null, input.condition ?? null, input.cause ?? null, input.effect ?? null, input.recommendation ?? null, input.ownerUserId ?? null, input.dueDate ?? null, userId]);
    await this.audit(userId, 'expansion.finding.created', 'finding', requiredRow(r).id, { engagementId, severity: input.severity ?? 'medium' });
    return r.rows[0];
  }

  async updateFinding(userId: string, id: string, input: { status?: string; managementResponse?: string; ownerUserId?: string; dueDate?: string }) {
    const r = await this.db.query(`UPDATE expansion.findings SET status=coalesce($3,status),management_response=coalesce($4,management_response),owner_user_id=coalesce($5,owner_user_id),due_date=coalesce($6,due_date),closed_at=CASE WHEN $3='closed' THEN now() WHEN $3::text IS NOT NULL THEN NULL ELSE closed_at END,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND ($3::text IS NULL OR $3 IN ('open','action_planned','accepted','remediated','closed')) RETURNING id,engagement_id AS "engagementId",status,management_response AS "managementResponse",closed_at AS "closedAt"`, [this.tenant(), id, input.status ?? null, input.managementResponse ?? null, input.ownerUserId ?? null, input.dueDate ?? null]);
    if (!r.rowCount) throw new NotFoundException('Achado não encontrado ou status inválido.');
    await this.audit(userId, 'expansion.finding.updated', 'finding', id, input);
    return r.rows[0];
  }

  async createRecommendation(userId: string, engagementId: string, input: { findingId?: string; title: string; description: string; priority?: string; expectedBenefitCents?: string | number; estimatedCostCents?: string | number; effortDays?: number; ownerUserId?: string; dueDate?: string }) {
    const engagement = await this.assertEngagement(engagementId);
    if (['closed','cancelled'].includes(engagement.status)) throw new ConflictException('Projeto encerrado não aceita novas recomendações.');
    const benefit = parseCents(input.expectedBenefitCents ?? 0, 'expectedBenefitCents');
    const cost = parseCents(input.estimatedCostCents ?? 0, 'estimatedCostCents');
    if (benefit < 0n || cost < 0n) throw new BadRequestException('Benefício e custo estimado não podem ser negativos.');
    if (input.findingId) {
      const finding = await this.db.query(`SELECT id FROM expansion.findings WHERE tenant_id=$1 AND engagement_id=$2 AND id=$3`, [this.tenant(), engagementId, input.findingId]);
      if (!finding.rowCount) throw new NotFoundException('O achado informado não pertence a este projeto.');
    }
    const r = await this.db.query(`INSERT INTO expansion.recommendations(tenant_id,engagement_id,finding_id,priority,title,description,expected_benefit_cents,estimated_cost_cents,effort_days,owner_user_id,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,title,priority,status,expected_benefit_cents::text AS "expectedBenefitCents",estimated_cost_cents::text AS "estimatedCostCents"`, [this.tenant(), engagementId, input.findingId ?? null, input.priority ?? 'medium', input.title, input.description, benefit.toString(), cost.toString(), input.effortDays ?? 0, input.ownerUserId ?? null, input.dueDate ?? null, userId]);
    await this.audit(userId, 'expansion.recommendation.created', 'recommendation', requiredRow(r).id, { engagementId });
    return r.rows[0];
  }

  async updateRecommendation(userId: string, id: string, input: { status?: string; ownerUserId?: string; dueDate?: string }) {
    const allowed = ['proposed','approved','in_progress','implemented','rejected'];
    if (input.status && !allowed.includes(input.status)) throw new BadRequestException('Status de recomendação inválido.');
    const r = await this.db.query(`UPDATE expansion.recommendations SET status=coalesce($3,status),owner_user_id=coalesce($4,owner_user_id),due_date=coalesce($5,due_date),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,engagement_id AS \"engagementId\",status,title`, [this.tenant(), id, input.status ?? null, input.ownerUserId ?? null, input.dueDate ?? null]);
    if (!r.rowCount) throw new NotFoundException('Recomendação não encontrada.');
    await this.audit(userId, 'expansion.recommendation.updated', 'recommendation', id, input);
    return r.rows[0];
  }

  async listRecommendations(engagementId: string) {
    const r = await this.db.query(`SELECT id,title,description,priority,expected_benefit_cents::text AS "expectedBenefitCents",estimated_cost_cents::text AS "estimatedCostCents",effort_days AS "effortDays",owner_user_id AS "ownerUserId",due_date AS "dueDate",status FROM expansion.recommendations WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at DESC`, [this.tenant(), engagementId]);
    return r.rows;
  }

  async createDeliverable(userId: string, engagementId: string, input: { code: string; type: string; title: string; description?: string; documentId?: string }) {
    const engagement = await this.assertEngagement(engagementId);
    if (['closed','cancelled'].includes(engagement.status)) throw new ConflictException('Projeto encerrado não aceita novos entregáveis.');
    if (input.documentId) await this.assertDocument(input.documentId);
    const r = await this.db.query(`INSERT INTO expansion.deliverables(tenant_id,engagement_id,deliverable_code,deliverable_type,title,description,document_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,deliverable_code AS "deliverableCode",deliverable_type AS "deliverableType",title,status,document_id AS "documentId"`, [this.tenant(), engagementId, input.code, input.type, input.title, input.description ?? null, input.documentId ?? null, userId]);
    await this.audit(userId, 'expansion.deliverable.created', 'deliverable', requiredRow(r).id, { engagementId });
    return r.rows[0];
  }

  async submitDeliverable(userId: string, id: string, documentId: string) {
    await this.assertDocument(documentId);
    const r = await this.db.query(`UPDATE expansion.deliverables SET document_id=$3,status='submitted',updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status IN ('draft','rejected') RETURNING id,engagement_id AS "engagementId",status`, [this.tenant(), id, documentId]);
    if (!r.rowCount) throw new ConflictException('Entregável não encontrado ou não pode ser submetido.');
    await this.audit(userId, 'expansion.deliverable.submitted', 'deliverable', id, { documentId });
    return r.rows[0];
  }

  async approveDeliverable(userId: string, id: string, decision: 'approved' | 'rejected', notes?: string) {
    const current = await this.db.query(`SELECT created_by AS "createdBy",document_id AS "documentId",engagement_id AS "engagementId" FROM expansion.deliverables WHERE tenant_id=$1 AND id=$2 AND status='submitted' FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Entregável não está aguardando aprovação.');
    if (requiredRow(current).createdBy === userId) throw new ConflictException('O autor do entregável não pode aprová-lo.');
    if (decision === 'approved' && !requiredRow(current).documentId) throw new ConflictException('O entregável precisa estar vinculado a um documento do GED.');
    const r = await this.db.query(`UPDATE expansion.deliverables SET status=$3,approved_by=CASE WHEN $3='approved' THEN $4::uuid ELSE NULL END,approved_at=CASE WHEN $3='approved' THEN now() ELSE NULL END,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy",approved_at AS "approvedAt"`, [this.tenant(), id, decision, userId]);
    await this.audit(userId, `expansion.deliverable.${decision}`, 'deliverable', id, { engagementId: requiredRow(current).engagementId, notes });
    return r.rows[0];
  }

  async markDeliverableDelivered(userId: string, id: string) {
    const r = await this.db.query(`UPDATE expansion.deliverables SET status='delivered',delivered_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status='approved' RETURNING id,engagement_id AS "engagementId",status,delivered_at AS "deliveredAt"`, [this.tenant(), id]);
    if (!r.rowCount) throw new ConflictException('Somente entregáveis aprovados podem ser liberados.');
    await this.audit(userId, 'expansion.deliverable.delivered', 'deliverable', id, {});
    await this.emit('expansion.deliverable.delivered', 'deliverable', id, { engagementId: requiredRow(r).engagementId });
    return r.rows[0];
  }

  async recordTimeEntry(userId: string, engagementId: string, input: { workpaperId?: string; workDate: string; minutes: number; hourlyRateCents: string | number; billable?: boolean; description: string }) {
    const engagement = await this.assertEngagement(engagementId);
    if (!['scoped','awaiting_documents','in_progress'].includes(engagement.status)) throw new ConflictException('O projeto precisa estar em execução para receber apontamentos de horas.');
    const rate = parseCents(input.hourlyRateCents, 'hourlyRateCents');
    if (rate < 0n || !Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440) throw new BadRequestException('Tempo ou valor-hora inválido.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.workDate)) throw new BadRequestException('Data de apontamento inválida.');
    if (input.workpaperId) {
      const wp = await this.db.query(`SELECT id FROM expansion.workpapers WHERE tenant_id=$1 AND engagement_id=$2 AND id=$3`, [this.tenant(), engagementId, input.workpaperId]);
      if (!wp.rowCount) throw new NotFoundException('Papel de trabalho não encontrado.');
    }
    const r = await this.db.query(`INSERT INTO expansion.time_entries(tenant_id,engagement_id,workpaper_id,user_id,work_date,minutes,hourly_rate_cents,billable,description) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,work_date AS "workDate",minutes,hourly_rate_cents::text AS "hourlyRateCents",amount_cents::text AS "amountCents",billable,status`, [this.tenant(), engagementId, input.workpaperId ?? null, userId, input.workDate, input.minutes, rate.toString(), input.billable ?? true, input.description]);
    await this.audit(userId, 'expansion.time_entry.created', 'time_entry', requiredRow(r).id, { engagementId, minutes: input.minutes });
    return r.rows[0];
  }

  async listTimeEntries(engagementId: string) {
    const r = await this.db.query(`SELECT id,user_id AS "userId",work_date AS "workDate",minutes,hourly_rate_cents::text AS "hourlyRateCents",amount_cents::text AS "amountCents",billable,description,status,approved_by AS "approvedBy" FROM expansion.time_entries WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY work_date DESC,created_at DESC`, [this.tenant(), engagementId]);
    return r.rows;
  }

  async approveTimeEntry(userId: string, id: string, decision: 'approved' | 'rejected') {
    const current = await this.db.query(`SELECT user_id AS "userId",engagement_id AS "engagementId",amount_cents::text AS "amountCents" FROM expansion.time_entries WHERE tenant_id=$1 AND id=$2 AND status='pending_approval' FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Apontamento não está pendente de aprovação.');
    if (requiredRow(current).userId === userId) throw new ConflictException('O autor do apontamento não pode aprová-lo.');
    const r = await this.db.query(`UPDATE expansion.time_entries SET status=$3,approved_by=CASE WHEN $3='approved' THEN $4::uuid ELSE NULL END,approved_at=CASE WHEN $3='approved' THEN now() ELSE NULL END WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy"`, [this.tenant(), id, decision, userId]);
    if (decision === 'approved') await this.db.query(`UPDATE expansion.engagements SET actual_cost_cents=actual_cost_cents+$3,updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), requiredRow(current).engagementId, requiredRow(current).amountCents]);
    await this.audit(userId, `expansion.time_entry.${decision}`, 'time_entry', id, { engagementId: requiredRow(current).engagementId });
    return r.rows[0];
  }

  async createAuditProcedure(userId: string, engagementId: string, input: { code: string; title: string; objective: string; criteria?: string; method?: string; populationDescription?: string; populationSize?: number; sampleSize?: number; evidenceDocumentId?: string }) {
    const engagement = await this.assertEngagement(engagementId);
    if (engagement.service_type !== 'audit') throw new ConflictException('Procedimentos de auditoria só podem ser cadastrados em um projeto de auditoria.');
    const sampleSize = input.sampleSize ?? 0;
    if (!Number.isInteger(sampleSize) || sampleSize < 0 || (input.populationSize != null && sampleSize > input.populationSize)) throw new BadRequestException('A amostra deve ser inteira e não pode superar a população informada.');
    if (input.evidenceDocumentId) await this.assertDocument(input.evidenceDocumentId);
    const r = await this.db.query(`INSERT INTO expansion.audit_procedures(tenant_id,engagement_id,procedure_code,title,objective,criteria,method,population_description,population_size,sample_size,evidence_document_id,performed_by,performed_at,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),'in_progress') RETURNING id,procedure_code AS "procedureCode",title,status,sample_size AS "sampleSize",exception_count AS "exceptionCount"`, [this.tenant(), engagementId, input.code, input.title, input.objective, input.criteria ?? null, input.method ?? 'inspection', input.populationDescription ?? null, input.populationSize ?? null, sampleSize, input.evidenceDocumentId ?? null, userId]);
    await this.audit(userId, 'expansion.audit_procedure.created', 'audit_procedure', requiredRow(r).id, { engagementId });
    return r.rows[0];
  }

  async listAuditProcedures(engagementId: string) {
    const r = await this.db.query(`SELECT id,procedure_code AS "procedureCode",title,objective,criteria,method,population_description AS "populationDescription",population_size AS "populationSize",sample_size AS "sampleSize",exception_count AS "exceptionCount",result,status,evidence_document_id AS "evidenceDocumentId",performed_by AS "performedBy",reviewed_by AS "reviewedBy" FROM expansion.audit_procedures WHERE tenant_id=$1 AND engagement_id=$2 ORDER BY created_at`, [this.tenant(), engagementId]);
    return r.rows;
  }

  async submitAuditProcedure(userId: string, id: string, input: { result: string; exceptionCount: number }) {
    if (!Number.isInteger(input.exceptionCount) || input.exceptionCount < 0) throw new BadRequestException('Quantidade de exceções inválida.');
    const current = await this.db.query(`SELECT engagement_id AS "engagementId",sample_size AS "sampleSize",performed_by AS "performedBy" FROM expansion.audit_procedures WHERE tenant_id=$1 AND id=$2 AND status IN ('planned','in_progress','rejected') FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Procedimento de auditoria não encontrado.');
    if (input.exceptionCount > requiredRow(current).sampleSize) throw new BadRequestException('A quantidade de exceções não pode superar o tamanho da amostra.');
    const r = await this.db.query(`UPDATE expansion.audit_procedures SET result=$3,exception_count=$4,status='ready_review',performed_by=$5,performed_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,exception_count AS "exceptionCount"`, [this.tenant(), id, input.result, input.exceptionCount, userId]);
    await this.audit(userId, 'expansion.audit_procedure.submitted', 'audit_procedure', id, { engagementId: requiredRow(current).engagementId });
    return r.rows[0];
  }

  async reviewAuditProcedure(userId: string, id: string, decision: 'approved' | 'rejected') {
    const current = await this.db.query(`SELECT performed_by AS "performedBy",engagement_id AS "engagementId" FROM expansion.audit_procedures WHERE tenant_id=$1 AND id=$2 AND status='ready_review' FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Procedimento não está aguardando revisão.');
    if (requiredRow(current).performedBy === userId) throw new ConflictException('O executor não pode revisar o próprio procedimento.');
    const r = await this.db.query(`UPDATE expansion.audit_procedures SET status=$3,reviewed_by=$4,reviewed_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,reviewed_by AS "reviewedBy"`, [this.tenant(), id, decision, userId]);
    await this.audit(userId, `expansion.audit_procedure.${decision}`, 'audit_procedure', id, { engagementId: requiredRow(current).engagementId });
    return r.rows[0];
  }

  async createExpertCase(userId: string, engagementId: string, input: { expertRole: string; courtName?: string; courtBranch?: string; caseNumber: string; subjectMatter: string; parties?: Record<string, unknown>; appointedAt?: string; inspectionDate?: string; deadline?: string; feeCents?: string | number }) {
    const engagement = await this.assertEngagement(engagementId);
    if (engagement.service_type !== 'expert_accounting') throw new ConflictException('O cadastro de perícia exige um projeto do tipo perícia contábil.');
    const fee = parseCents(input.feeCents ?? 0, 'feeCents');
    if (fee < 0n) throw new BadRequestException('Honorários não podem ser negativos.');
    const r = await this.db.query(`INSERT INTO expansion.expert_cases(tenant_id,engagement_id,expert_role,court_name,court_branch,case_number,subject_matter,parties_json,appointed_at,inspection_date,deadline,fee_cents,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13) RETURNING id,expert_role AS "expertRole",case_number AS "caseNumber",subject_matter AS "subjectMatter",status,deadline`, [this.tenant(), engagementId, input.expertRole, input.courtName ?? null, input.courtBranch ?? null, input.caseNumber, input.subjectMatter, JSON.stringify(input.parties ?? {}), input.appointedAt ?? null, input.inspectionDate ?? null, input.deadline ?? null, fee.toString(), userId]);
    await this.audit(userId, 'expansion.expert_case.created', 'expert_case', requiredRow(r).id, { engagementId });
    return r.rows[0];
  }

  async transitionExpertCase(userId: string, engagementId: string, toStatus: string, reportDocumentId?: string) {
    const allowed: Record<string, string[]> = { opened: ['documents_pending','analysis','cancelled'], documents_pending: ['analysis','cancelled'], analysis: ['inspection_scheduled','report_drafting','cancelled'], inspection_scheduled: ['analysis','report_drafting','cancelled'], report_drafting: ['report_review'], report_review: ['report_drafting','report_delivered'], report_delivered: ['closed'], closed: [], cancelled: [] };
    const current = await this.db.query(`SELECT id,status FROM expansion.expert_cases WHERE tenant_id=$1 AND engagement_id=$2 FOR UPDATE`, [this.tenant(), engagementId]);
    if (!current.rowCount) throw new NotFoundException('Dossiê pericial não encontrado.');
    if (!(allowed[requiredRow(current).status] ?? []).includes(toStatus)) throw new ConflictException(`Transição pericial inválida: ${requiredRow(current).status} -> ${toStatus}.`);
    if (toStatus === 'report_delivered') {
      const pendingQuestions = await this.db.query(`SELECT count(*)::int AS total FROM expansion.expert_questions WHERE tenant_id=$1 AND expert_case_id=$2 AND status IN ('pending','draft_answer')`, [this.tenant(), requiredRow(current).id]);
      if ((pendingQuestions.rows[0]?.total ?? 0) > 0) throw new ConflictException('Responda ou classifique todos os quesitos antes de entregar o laudo.');
      if (!reportDocumentId) throw new BadRequestException('Vincule o laudo ou parecer final no GED antes da entrega.');
      await this.assertDocument(reportDocumentId);
    }
    const r = await this.db.query(`UPDATE expansion.expert_cases SET status=$3,report_document_id=coalesce($4,report_document_id),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,report_document_id AS \"reportDocumentId\"`, [this.tenant(), requiredRow(current).id, toStatus, reportDocumentId ?? null]);
    await this.audit(userId, 'expansion.expert_case.status_changed', 'expert_case', requiredRow(r).id, { engagementId, from: requiredRow(current).status, to: toStatus });
    return r.rows[0];
  }

  async getExpertCase(engagementId: string) {
    const r = await this.db.query(`SELECT id,expert_role AS "expertRole",court_name AS "courtName",court_branch AS "courtBranch",case_number AS "caseNumber",subject_matter AS "subjectMatter",parties_json AS parties,appointed_at AS "appointedAt",inspection_date AS "inspectionDate",deadline,fee_cents::text AS "feeCents",status,report_document_id AS "reportDocumentId" FROM expansion.expert_cases WHERE tenant_id=$1 AND engagement_id=$2`, [this.tenant(), engagementId]);
    if (!r.rowCount) throw new NotFoundException('Dossiê pericial não encontrado.');
    const q = await this.db.query(`SELECT id,question_number AS "questionNumber",submitted_by AS "submittedBy",question_text AS "questionText",answer_text AS "answerText",status,answered_by AS "answeredBy",answered_at AS "answeredAt" FROM expansion.expert_questions WHERE tenant_id=$1 AND expert_case_id=$2 ORDER BY question_number`, [this.tenant(), requiredRow(r).id]);
    return { ...r.rows[0], questions: q.rows };
  }

  async addExpertQuestion(userId: string, engagementId: string, input: { questionNumber: string; submittedBy: string; questionText: string }) {
    const expert = await this.db.query(`SELECT id,status FROM expansion.expert_cases WHERE tenant_id=$1 AND engagement_id=$2`, [this.tenant(), engagementId]);
    if (!expert.rowCount) throw new NotFoundException('Dossiê pericial não encontrado.');
    if (['report_delivered','closed','cancelled'].includes(requiredRow(expert).status)) throw new ConflictException('O dossiê pericial já foi entregue ou encerrado.');
    const r = await this.db.query(`INSERT INTO expansion.expert_questions(tenant_id,expert_case_id,question_number,submitted_by,question_text) VALUES($1,$2,$3,$4,$5) RETURNING id,question_number AS "questionNumber",submitted_by AS "submittedBy",question_text AS "questionText",status`, [this.tenant(), requiredRow(expert).id, input.questionNumber, input.submittedBy, input.questionText]);
    await this.audit(userId, 'expansion.expert_question.created', 'expert_question', requiredRow(r).id, { engagementId });
    return r.rows[0];
  }

  async answerExpertQuestion(userId: string, id: string, input: { answerText: string; status?: 'draft_answer' | 'answered' | 'not_applicable' }) {
    const status = input.status ?? 'answered';
    if (!['draft_answer', 'answered', 'not_applicable'].includes(status)) throw new BadRequestException('Status de resposta inválido.');
    const r = await this.db.query(`UPDATE expansion.expert_questions SET answer_text=$3,status=$4,answered_by=$5,answered_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,question_number AS "questionNumber",answer_text AS "answerText",status,answered_at AS "answeredAt"`, [this.tenant(), id, input.answerText, status, userId]);
    if (!r.rowCount) throw new NotFoundException('Quesito não encontrado.');
    await this.audit(userId, 'expansion.expert_question.answered', 'expert_question', id, { status });
    return r.rows[0];
  }

  private async assertEngagement(id: string) {
    const r = await this.db.query(`SELECT id,service_type,status FROM expansion.engagements WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Projeto não encontrado.');
    return r.rows[0] as { id: string; service_type: ServiceType; status: EngagementStatus };
  }

  private async assertDocument(id: string) {
    const r = await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Documento ativo não encontrado no GED deste escritório.');
  }
}

function parseCents(value: string | number | bigint, field = 'amountCents'): bigint {
  try { return toCents(value, field); }
  catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Valor monetário inválido.'); }
}

function isIsoDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4)), month = Number(value.slice(5, 7)), day = Number(value.slice(8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
