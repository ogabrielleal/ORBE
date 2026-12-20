import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { hashJson, calculateIrpf, toCents, validateIrpfRules, type IrpfItemInput, type IrpfRules } from './expansion.engines.js';
import { ExpansionCryptoService } from './expansion-crypto.service.js';
import { ExpansionService } from './expansion.service.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

@Injectable()
export class IrpfService {
  constructor(private readonly db: TenantDatabaseService, private readonly crypto: ExpansionCryptoService, private readonly engagements: ExpansionService) {}
  private tenant(): string { return this.db.currentTenantId(); }

  private async audit(userId: string, action: string, entityType: string, entityId: string, details: Record<string, unknown> = {}) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [this.tenant(), userId, action, entityType, entityId, JSON.stringify(details)]);
  }

  private async emit(eventType: string, aggregateType: string, aggregateId: string, payload: Record<string, unknown>) {
    await this.db.query(`INSERT INTO integration.outbox_events(tenant_id,event_type,aggregate_type,aggregate_id,payload) VALUES($1,$2,$3,$4,$5::jsonb)`, [this.tenant(), eventType, aggregateType, aggregateId, JSON.stringify(payload)]);
  }

  private async event(userId: string, caseId: string, eventType: string, description: string, metadata: Record<string, unknown> = {}) {
    await this.db.query(`INSERT INTO expansion.irpf_case_events(tenant_id,case_id,event_type,description,metadata,actor_user_id) VALUES($1,$2,$3,$4,$5::jsonb,$6)`, [this.tenant(), caseId, eventType, description, JSON.stringify(metadata), userId]);
  }

  async listRuleVersions(taxYear?: number) {
    const r = await this.db.query(`SELECT id,tax_year AS "taxYear",version_number AS "versionNumber",rules_json AS rules,source_references AS "sourceReferences",status,created_by AS "createdBy",approved_by AS "approvedBy",approved_at AS "approvedAt",activated_by AS "activatedBy",activated_at AS "activatedAt",created_at AS "createdAt" FROM expansion.irpf_rule_versions WHERE tenant_id=$1 AND ($2::int IS NULL OR tax_year=$2) ORDER BY tax_year DESC,version_number DESC`, [this.tenant(), taxYear ?? null]);
    return r.rows;
  }

  async createRuleVersion(userId: string, input: { taxYear: number; rules: IrpfRules; sourceReferences?: unknown[] }) {
    if (!Number.isInteger(input.taxYear) || input.taxYear < 2000 || input.taxYear > 2200) throw new BadRequestException('Ano-calendário inválido.');
    if (!Array.isArray(input.sourceReferences) || input.sourceReferences.length === 0 || input.sourceReferences.some((source: any) => !source || typeof source.title !== 'string' || source.title.trim().length < 4 || typeof source.url !== 'string' || !/^https:\/\//.test(source.url) || typeof source.checkedAt !== 'string' || !isIsoDate(source.checkedAt))) throw new BadRequestException('Inclua fontes normativas específicas com título, URL HTTPS e data de conferência (AAAA-MM-DD).');
    try { validateIrpfRules(input.rules); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Pacote de regras inválido.'); }
    const current = await this.db.query(`SELECT coalesce(max(version_number),0)::int AS version FROM expansion.irpf_rule_versions WHERE tenant_id=$1 AND tax_year=$2`, [this.tenant(), input.taxYear]);
    const version = (current.rows[0]?.version ?? 0) + 1;
    const r = await this.db.query(`INSERT INTO expansion.irpf_rule_versions(tenant_id,tax_year,version_number,rules_json,source_references,created_by) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6) RETURNING id,tax_year AS "taxYear",version_number AS "versionNumber",status,created_at AS "createdAt"`, [this.tenant(), input.taxYear, version, JSON.stringify(input.rules), JSON.stringify(input.sourceReferences ?? []), userId]);
    await this.audit(userId, 'expansion.irpf.rule_version.created', 'irpf_rule_version', requiredRow(r).id, { taxYear: input.taxYear, version });
    return r.rows[0];
  }

  async approveRuleVersion(userId: string, id: string) {
    const current = await this.db.query(`SELECT created_by AS "createdBy",tax_year AS "taxYear",rules_json AS rules FROM expansion.irpf_rule_versions WHERE tenant_id=$1 AND id=$2 AND status IN ('draft','in_review') FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Versão de regras não encontrada ou fora da etapa de aprovação.');
    if (requiredRow(current).createdBy === userId) throw new ConflictException('O autor do pacote de regras não pode aprová-lo.');
    try { validateIrpfRules(requiredRow(current).rules as IrpfRules); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Pacote de regras inválido.'); }
    const r = await this.db.query(`UPDATE expansion.irpf_rule_versions SET status='approved',approved_by=$3,approved_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy",approved_at AS "approvedAt"`, [this.tenant(), id, userId]);
    await this.audit(userId, 'expansion.irpf.rule_version.approved', 'irpf_rule_version', id, { taxYear: requiredRow(current).taxYear });
    return r.rows[0];
  }

  async activateRuleVersion(userId: string, id: string) {
    const current = await this.db.query(`SELECT tax_year AS "taxYear",status,created_by AS "createdBy",approved_by AS "approvedBy" FROM expansion.irpf_rule_versions WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Versão de regras não encontrada.');
    if (requiredRow(current).status !== 'approved') throw new ConflictException('Somente uma versão aprovada pode ser ativada.');
    if (requiredRow(current).createdBy === userId || requiredRow(current).approvedBy === userId) throw new ConflictException('A ativação deve ser feita por uma terceira pessoa, diferente do autor e do aprovador.');
    await this.db.query(`UPDATE expansion.irpf_rule_versions SET status='retired' WHERE tenant_id=$1 AND tax_year=$2 AND status='active'`, [this.tenant(), requiredRow(current).taxYear]);
    const r = await this.db.query(`UPDATE expansion.irpf_rule_versions SET status='active',activated_by=$3,activated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,tax_year AS "taxYear",version_number AS "versionNumber",status,activated_at AS "activatedAt"`, [this.tenant(), id, userId]);
    await this.audit(userId, 'expansion.irpf.rule_version.activated', 'irpf_rule_version', id, { taxYear: requiredRow(current).taxYear });
    await this.emit('expansion.irpf.rule_version.activated', 'irpf_rule_version', id, { taxYear: requiredRow(current).taxYear });
    return r.rows[0];
  }

  async listCases(filters: { taxYear?: number; status?: string; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(Number.isInteger(filters.limit) ? Number(filters.limit) : 50, 200));
    const r = await this.db.query(`SELECT c.id,c.engagement_id AS "engagementId",c.tax_year AS "taxYear",c.declarant_name AS "declarantName",c.cpf_last4 AS "cpfLast4",c.client_reference AS "clientReference",c.deduction_method AS "deductionMethod",c.status,c.filing_protocol AS "filingProtocol",c.filed_at AS "filedAt",c.approved_by AS "approvedBy",c.created_at AS "createdAt",e.engagement_code AS "engagementCode",e.title AS "engagementTitle" FROM expansion.irpf_cases c JOIN expansion.engagements e ON e.tenant_id=c.tenant_id AND e.id=c.engagement_id WHERE c.tenant_id=$1 AND ($2::int IS NULL OR c.tax_year=$2) AND ($3::text IS NULL OR c.status=$3) ORDER BY c.created_at DESC LIMIT $4`, [this.tenant(), filters.taxYear ?? null, filters.status ?? null, limit]);
    return r.rows;
  }

  async createCase(userId: string, input: { taxYear: number; declarantName: string; cpf: string; clientReference?: string; establishmentId?: string; contractId?: string; dueDate?: string }) {
    if (!Number.isInteger(input.taxYear) || input.taxYear < 2000 || input.taxYear > 2200) throw new BadRequestException('Ano-calendário inválido.');
    if (typeof input.declarantName !== 'string' || input.declarantName.trim().length < 3 || input.declarantName.length > 200) throw new BadRequestException('Informe o nome completo do declarante.');
    let blindIndex: string;
    let encrypted: Buffer;
    try { blindIndex = this.crypto.blindIndexCpf(input.cpf); encrypted = this.crypto.encrypt(input.cpf.replace(/\D/g, '')); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'CPF inválido ou chave de criptografia ausente.'); }
    const duplicate = await this.db.query(`SELECT id FROM expansion.irpf_cases WHERE tenant_id=$1 AND tax_year=$2 AND cpf_blind_index=$3`, [this.tenant(), input.taxYear, blindIndex]);
    if (duplicate.rowCount) throw new ConflictException('Já existe uma declaração deste CPF para o mesmo ano-calendário nesta carteira.');
    const engagement = await this.engagements.createEngagement(userId, {
      serviceType: 'irpf', title: `IRPF ${input.taxYear} - ${input.declarantName.trim()}`, clientName: input.declarantName.trim(),
      clientReference: input.clientReference ?? `CPF final ${input.cpf.replace(/\D/g, '').slice(-4)}`,
      establishmentId: input.establishmentId, contractId: input.contractId, dueDate: input.dueDate,
      scope: { taxYear: input.taxYear, dataPrivacy: 'cpf_encrypted_and_blind_indexed' }
    });
    const r = await this.db.query(`INSERT INTO expansion.irpf_cases(tenant_id,engagement_id,tax_year,declarant_name,cpf_ciphertext,cpf_blind_index,cpf_last4,client_reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,engagement_id AS "engagementId",tax_year AS "taxYear",declarant_name AS "declarantName",cpf_last4 AS "cpfLast4",status,created_at AS "createdAt"`, [this.tenant(), engagement.id, input.taxYear, input.declarantName.trim(), encrypted, blindIndex, input.cpf.replace(/\D/g, '').slice(-4), input.clientReference ?? null, userId]);
    await this.event(userId, requiredRow(r).id, 'case.created', 'Caso de IRPF criado; CPF armazenado criptografado e sem exposição em respostas.', { engagementId: engagement.id, taxYear: input.taxYear });
    await this.audit(userId, 'expansion.irpf.case.created', 'irpf_case', requiredRow(r).id, { taxYear: input.taxYear, cpfLast4: requiredRow(r).cpfLast4 });
    return r.rows[0];
  }

  async getCase(id: string) {
    const r = await this.db.query(`SELECT c.id,c.engagement_id AS "engagementId",c.tax_year AS "taxYear",c.declarant_name AS "declarantName",c.cpf_last4 AS "cpfLast4",c.client_reference AS "clientReference",c.deduction_method AS "deductionMethod",c.status,c.filing_protocol AS "filingProtocol",c.filed_at AS "filedAt",c.filing_receipt_document_id AS "filingReceiptDocumentId",c.approved_by AS "approvedBy",c.approved_at AS "approvedAt",c.created_at AS "createdAt",e.engagement_code AS "engagementCode",e.title AS "engagementTitle" FROM expansion.irpf_cases c JOIN expansion.engagements e ON e.tenant_id=c.tenant_id AND e.id=c.engagement_id WHERE c.tenant_id=$1 AND c.id=$2`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Caso de IRPF não encontrado.');
    const [items, documents, calculations, events] = await Promise.all([
      this.db.query(`SELECT id,item_type AS "itemType",category_code AS "categoryCode",description,source_name AS "sourceName",amount_cents::text AS "amountCents",tax_withheld_cents::text AS "taxWithheldCents",taxable,deductible,supporting_document_id AS "supportingDocumentId",details_json AS details FROM expansion.irpf_items WHERE tenant_id=$1 AND case_id=$2 ORDER BY created_at`, [this.tenant(), id]),
      this.db.query(`SELECT d.id,d.file_name AS "fileName",d.media_type AS "mediaType",cd.document_type AS "documentType",cd.linked_at AS "linkedAt" FROM expansion.irpf_case_documents cd JOIN docs.documents d ON d.tenant_id=cd.tenant_id AND d.id=cd.document_id WHERE cd.tenant_id=$1 AND cd.case_id=$2 ORDER BY cd.linked_at DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,rule_version_id AS "ruleVersionId",input_hash AS "inputHash",result_json AS result,taxable_income_cents::text AS "taxableIncomeCents",deduction_cents::text AS "deductionCents",taxable_base_cents::text AS "taxableBaseCents",tax_due_cents::text AS "taxDueCents",refund_cents::text AS "refundCents",status,created_by AS "createdBy",approved_by AS "approvedBy",created_at AS "createdAt" FROM expansion.irpf_calculations WHERE tenant_id=$1 AND case_id=$2 ORDER BY created_at DESC`, [this.tenant(), id]),
      this.db.query(`SELECT id,event_type AS "eventType",description,metadata,actor_user_id AS "actorUserId",occurred_at AS "occurredAt" FROM expansion.irpf_case_events WHERE tenant_id=$1 AND case_id=$2 ORDER BY occurred_at DESC LIMIT 100`, [this.tenant(), id])
    ]);
    return { ...r.rows[0], items: items.rows, documents: documents.rows, calculations: calculations.rows, events: events.rows };
  }

  async addItem(userId: string, caseId: string, input: { itemType: string; categoryCode: string; description: string; sourceName?: string; amountCents: string | number; taxWithheldCents?: string | number; taxable?: boolean; deductible?: boolean; supportingDocumentId?: string; details?: Record<string, unknown> }) {
    const validTypes = ['income', 'deduction', 'asset', 'debt', 'tax_paid', 'dependent'];
    if (!validTypes.includes(input.itemType)) throw new BadRequestException('Tipo de item de IRPF inválido.');
    const amount = parseCents(input.amountCents);
    const withheld = parseCents(input.taxWithheldCents ?? 0, 'taxWithheldCents');
    if (amount < 0n || withheld < 0n) throw new BadRequestException('Valores não podem ser negativos.');
    if (input.itemType !== 'income' && withheld !== 0n) throw new BadRequestException('Imposto retido só pode ser informado em itens de rendimento.');
    if (input.itemType !== 'income' && input.taxable) throw new BadRequestException('Somente rendimentos podem ser marcados como tributáveis.');
    if (input.itemType !== 'deduction' && input.deductible) throw new BadRequestException('Somente despesas dedutíveis podem ser marcadas como dedutíveis.');
    if (containsSensitiveIdentifier(input.details ?? {}) || /(?:^|\D)\d{11}(?:\D|$)/.test(input.description)) throw new BadRequestException('Não inclua CPF completo ou identificadores pessoais em texto livre. Use os campos protegidos do dossiê.');
    const current = await this.db.query(`SELECT status FROM expansion.irpf_cases WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), caseId]);
    if (!current.rowCount) throw new NotFoundException('Caso de IRPF não encontrado.');
    if (['approved', 'filed', 'closed', 'cancelled'].includes(requiredRow(current).status)) throw new ConflictException('O caso foi aprovado ou encerrado e não aceita alteração de itens.');
    if (input.supportingDocumentId) await this.assertDocument(input.supportingDocumentId);
    const r = await this.db.query(`INSERT INTO expansion.irpf_items(tenant_id,case_id,item_type,category_code,description,source_name,amount_cents,tax_withheld_cents,taxable,deductible,supporting_document_id,details_json,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13) RETURNING id,item_type AS "itemType",category_code AS "categoryCode",description,amount_cents::text AS "amountCents",tax_withheld_cents::text AS "taxWithheldCents",taxable,deductible,supporting_document_id AS "supportingDocumentId"`, [this.tenant(), caseId, input.itemType, input.categoryCode, input.description, input.sourceName ?? null, amount.toString(), withheld.toString(), input.taxable ?? false, input.deductible ?? false, input.supportingDocumentId ?? null, JSON.stringify(input.details ?? {}), userId]);
    await this.db.query(`UPDATE expansion.irpf_cases SET status='collecting',updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status IN ('calculated','in_review')`, [this.tenant(), caseId]);
    await this.event(userId, caseId, 'item.added', 'Item fiscal adicionado ao dossiê.', { itemId: requiredRow(r).id, itemType: input.itemType });
    await this.audit(userId, 'expansion.irpf.item.created', 'irpf_item', requiredRow(r).id, { caseId, itemType: input.itemType });
    return r.rows[0];
  }

  async linkDocument(userId: string, caseId: string, input: { documentId: string; documentType: string }) {
    const c = await this.db.query(`SELECT id,status FROM expansion.irpf_cases WHERE tenant_id=$1 AND id=$2`, [this.tenant(), caseId]);
    if (!c.rowCount) throw new NotFoundException('Caso de IRPF não encontrado.');
    if (['filed', 'closed', 'cancelled'].includes(requiredRow(c).status)) throw new ConflictException('O caso foi encerrado e não aceita novos documentos.');
    await this.assertDocument(input.documentId);
    const r = await this.db.query(`INSERT INTO expansion.irpf_case_documents(tenant_id,case_id,document_id,document_type,linked_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING case_id AS "caseId",document_id AS "documentId",document_type AS "documentType",linked_at AS "linkedAt"`, [this.tenant(), caseId, input.documentId, input.documentType, userId]);
    await this.event(userId, caseId, 'document.linked', 'Documento vinculado ao dossiê IRPF.', { documentId: input.documentId, documentType: input.documentType });
    return r.rows[0] ?? { caseId, documentId: input.documentId, alreadyLinked: true };
  }

  async calculateCase(userId: string, caseId: string, input?: { deductionMethod?: 'auto' | 'legal' | 'simplified' }) {
    const current = await this.db.query(`SELECT tax_year AS "taxYear",deduction_method AS "deductionMethod",status FROM expansion.irpf_cases WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), caseId]);
    if (!current.rowCount) throw new NotFoundException('Caso de IRPF não encontrado.');
    if (['approved', 'filed', 'closed', 'cancelled'].includes(requiredRow(current).status)) throw new ConflictException('O caso está aprovado ou encerrado. Reabra formalmente o caso antes de recalcular.');
    const rules = await this.db.query(`SELECT id,version_number AS "versionNumber",rules_json AS rules FROM expansion.irpf_rule_versions WHERE tenant_id=$1 AND tax_year=$2 AND status='active'`, [this.tenant(), requiredRow(current).taxYear]);
    if (!rules.rowCount) throw new ConflictException(`Não existe pacote de regras IRPF aprovado e ativo para o ano-calendário ${requiredRow(current).taxYear}. Cadastre, revise e ative uma versão antes de calcular.`);
    const items = await this.db.query<IrpfItemInput>(`SELECT item_type AS "itemType",amount_cents::text AS "amountCents",tax_withheld_cents::text AS "taxWithheldCents",taxable,deductible FROM expansion.irpf_items WHERE tenant_id=$1 AND case_id=$2 ORDER BY created_at,id`, [this.tenant(), caseId]);
    if (!items.rowCount) throw new ConflictException('Inclua e classifique os rendimentos, deduções e pagamentos antes de calcular.');
    const method = input?.deductionMethod ?? requiredRow(current).deductionMethod;
    if (!['auto','legal','simplified'].includes(method)) throw new BadRequestException('Método de dedução inválido.');
    let result: ReturnType<typeof calculateIrpf>;
    try { result = calculateIrpf(items.rows, requiredRow(rules).rules as IrpfRules, method); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Não foi possível calcular a declaração.'); }
    const inputHash = hashJson({ caseId, taxYear: requiredRow(current).taxYear, ruleVersionId: requiredRow(rules).id, method, items: items.rows });
    await this.db.query(`UPDATE expansion.irpf_calculations SET status='superseded' WHERE tenant_id=$1 AND case_id=$2 AND status='calculated'`, [this.tenant(), caseId]);
    const saved = await this.db.query(`INSERT INTO expansion.irpf_calculations(tenant_id,case_id,rule_version_id,input_hash,result_json,taxable_income_cents,deduction_cents,taxable_base_cents,tax_due_cents,refund_cents,created_by) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11) RETURNING id,status,rule_version_id AS "ruleVersionId",taxable_income_cents::text AS "taxableIncomeCents",deduction_cents::text AS "deductionCents",taxable_base_cents::text AS "taxableBaseCents",tax_due_cents::text AS "taxDueCents",refund_cents::text AS "refundCents",created_at AS "createdAt"`, [this.tenant(), caseId, requiredRow(rules).id, inputHash, JSON.stringify(result), result.taxableIncomeCents, result.selectedDeductionCents, result.taxableBaseCents, result.taxDueCents, result.refundCents, userId]);
    await this.db.query(`UPDATE expansion.irpf_cases SET status='calculated',deduction_method=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), caseId, method]);
    await this.event(userId, caseId, 'calculation.completed', 'Cálculo determinístico concluído com versão de regras ativa; exige revisão técnica e aprovação do declarante.', { calculationId: requiredRow(saved).id, ruleVersionId: requiredRow(rules).id, inputHash });
    await this.audit(userId, 'expansion.irpf.calculated', 'irpf_case', caseId, { calculationId: requiredRow(saved).id, ruleVersionId: requiredRow(rules).id, inputHash });
    await this.emit('expansion.irpf.calculated', 'irpf_case', caseId, { calculationId: requiredRow(saved).id, ruleVersionId: requiredRow(rules).id, inputHash });
    return { calculation: saved.rows[0], result, ruleVersion: { id: requiredRow(rules).id, versionNumber: requiredRow(rules).versionNumber, taxYear: requiredRow(current).taxYear } };
  }

  async approveCalculation(userId: string, caseId: string, calculationId: string, notes?: string) {
    const current = await this.db.query(`SELECT c.created_by AS "caseCreator",c.status AS "caseStatus",x.created_by AS "calculationCreator",x.status AS "calculationStatus" FROM expansion.irpf_cases c JOIN expansion.irpf_calculations x ON x.tenant_id=c.tenant_id AND x.case_id=c.id WHERE c.tenant_id=$1 AND c.id=$2 AND x.id=$3 FOR UPDATE`, [this.tenant(), caseId, calculationId]);
    if (!current.rowCount) throw new NotFoundException('Cálculo não encontrado para este caso.');
    if (requiredRow(current).calculationStatus !== 'calculated' || !['calculated', 'in_review'].includes(requiredRow(current).caseStatus)) throw new ConflictException('Somente o cálculo vigente pode ser aprovado.');
    if (requiredRow(current).caseCreator === userId || requiredRow(current).calculationCreator === userId) throw new ConflictException('A aprovação deve ser realizada por pessoa diferente de quem abriu o caso e executou o cálculo.');
    await this.db.query(`UPDATE expansion.irpf_calculations SET status='approved',approved_by=$4,approved_at=now() WHERE tenant_id=$1 AND case_id=$2 AND id=$3`, [this.tenant(), caseId, calculationId, userId]);
    await this.db.query(`UPDATE expansion.irpf_cases SET status='approved',approved_by=$3,approved_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), caseId, userId]);
    await this.event(userId, caseId, 'calculation.approved', 'Cálculo aprovado tecnicamente. A transmissão continua dependendo de autorização e operação no canal oficial.', { calculationId, notes });
    await this.audit(userId, 'expansion.irpf.calculation.approved', 'irpf_case', caseId, { calculationId, notes });
    return { caseId, calculationId, status: 'approved', approvedBy: userId };
  }

  async recordFiling(userId: string, caseId: string, input: { filingProtocol: string; filedAt: string; receiptDocumentId?: string }) {
    if (!input.filingProtocol || input.filingProtocol.trim().length < 3 || input.filingProtocol.length > 160) throw new BadRequestException('Informe o protocolo oficial de transmissão.');
    if (!isIsoDate(input.filedAt)) throw new BadRequestException('Data de transmissão inválida.');
    if (input.receiptDocumentId) await this.assertDocument(input.receiptDocumentId);
    const r = await this.db.query(`UPDATE expansion.irpf_cases SET status='filed',filing_protocol=$3,filed_at=$4,filing_receipt_document_id=$5,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status='approved' RETURNING id,status,filing_protocol AS "filingProtocol",filed_at AS "filedAt",filing_receipt_document_id AS "filingReceiptDocumentId"`, [this.tenant(), caseId, input.filingProtocol.trim(), input.filedAt, input.receiptDocumentId ?? null]);
    if (!r.rowCount) throw new ConflictException('O caso precisa estar aprovado antes de registrar a transmissão.');
    await this.event(userId, caseId, 'filing.recorded', 'Protocolo oficial de transmissão registrado. A ORBE não transmite diretamente à Receita Federal nesta versão.', { filingProtocol: input.filingProtocol, filedAt: input.filedAt, receiptDocumentId: input.receiptDocumentId ?? null });
    await this.audit(userId, 'expansion.irpf.filing.recorded', 'irpf_case', caseId, { filingProtocol: input.filingProtocol });
    await this.emit('expansion.irpf.filing.recorded', 'irpf_case', caseId, { filingProtocol: input.filingProtocol, filedAt: input.filedAt });
    return r.rows[0];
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

function containsSensitiveIdentifier(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSensitiveIdentifier);
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (/(^|_)(cpf|taxid|documentnumber|rg|passport)(_|$)/i.test(key) || containsSensitiveIdentifier(nested)) return true;
    }
  }
  if (typeof value === 'string' && /(?:^|\D)\d{11}(?:\D|$)/.test(value)) return true;
  return false;
}
