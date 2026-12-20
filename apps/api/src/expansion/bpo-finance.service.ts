import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { buildCashProjection, hashJson, parseCsv, parseOfx, toCents, type CashFlowItem, type ImportedBankTransaction } from './expansion.engines.js';

@Injectable()
export class BpoFinanceService {
  constructor(private readonly db: TenantDatabaseService) {}
  private tenant(): string { return this.db.currentTenantId(); }

  private async audit(userId: string, action: string, entityType: string, entityId: string, details: Record<string, unknown> = {}) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [this.tenant(), userId, action, entityType, entityId, JSON.stringify(details)]);
  }

  private async emit(eventType: string, aggregateType: string, aggregateId: string, payload: Record<string, unknown>) {
    await this.db.query(`INSERT INTO integration.outbox_events(tenant_id,event_type,aggregate_type,aggregate_id,payload) VALUES($1,$2,$3,$4,$5::jsonb)`, [this.tenant(), eventType, aggregateType, aggregateId, JSON.stringify(payload)]);
  }

  async dashboard(establishmentId?: string) {
    await this.refreshOverdue();
    const r = await this.db.query(`SELECT
      (SELECT count(*)::int FROM expansion.bpo_payables p WHERE p.tenant_id=$1 AND ($2::uuid IS NULL OR p.establishment_id=$2) AND p.status NOT IN ('paid','cancelled','rejected')) AS "openPayables",
      (SELECT coalesce(sum(p.amount_cents-p.amount_paid_cents),0)::text FROM expansion.bpo_payables p WHERE p.tenant_id=$1 AND ($2::uuid IS NULL OR p.establishment_id=$2) AND p.status NOT IN ('paid','cancelled','rejected')) AS "payableBalanceCents",
      (SELECT count(*)::int FROM expansion.bpo_receivables x WHERE x.tenant_id=$1 AND ($2::uuid IS NULL OR x.establishment_id=$2) AND x.status NOT IN ('received','cancelled')) AS "openReceivables",
      (SELECT coalesce(sum(x.amount_cents-x.amount_received_cents),0)::text FROM expansion.bpo_receivables x WHERE x.tenant_id=$1 AND ($2::uuid IS NULL OR x.establishment_id=$2) AND x.status NOT IN ('received','cancelled')) AS "receivableBalanceCents",
      (SELECT count(*)::int FROM expansion.bpo_bank_transactions t JOIN expansion.bpo_bank_accounts a ON a.tenant_id=t.tenant_id AND a.id=t.bank_account_id WHERE t.tenant_id=$1 AND ($2::uuid IS NULL OR a.establishment_id=$2) AND t.status='unmatched') AS "unmatchedTransactions",
      (SELECT count(*)::int FROM expansion.bpo_payment_batches b WHERE b.tenant_id=$1 AND ($2::uuid IS NULL OR b.establishment_id=$2) AND b.status='pending_approval') AS "batchesAwaitingApproval"`, [this.tenant(), establishmentId ?? null]);
    return r.rows[0];
  }

  async listPayables(filters: { establishmentId?: string; status?: string; limit?: number } = {}) {
    await this.refreshOverdue();
    const limit = clampLimit(filters.limit);
    const r = await this.db.query(`SELECT p.id,p.payable_code AS "payableCode",p.establishment_id AS "establishmentId",e.legal_name AS "establishmentName",p.payee_name AS "payeeName",p.description,p.category_code AS "categoryCode",p.competence,p.issue_date AS "issueDate",p.due_date AS "dueDate",p.amount_cents::text AS "amountCents",p.amount_paid_cents::text AS "amountPaidCents",(p.amount_cents-p.amount_paid_cents)::text AS "remainingCents",p.status,p.requested_by AS "requestedBy",p.approved_by AS "approvedBy",p.created_at AS "createdAt" FROM expansion.bpo_payables p JOIN core.establishments e ON e.tenant_id=p.tenant_id AND e.id=p.establishment_id WHERE p.tenant_id=$1 AND ($2::uuid IS NULL OR p.establishment_id=$2) AND ($3::text IS NULL OR p.status=$3) ORDER BY p.due_date,p.created_at DESC LIMIT $4`, [this.tenant(), filters.establishmentId ?? null, filters.status ?? null, limit]);
    return r.rows;
  }

  async createPayable(userId: string, input: { establishmentId: string; payeeName: string; payeeTaxIdMasked?: string; description: string; categoryCode: string; competence?: string; issueDate?: string; dueDate: string; amountCents: string | number; sourceDocumentId?: string }) {
    await this.assertEstablishment(input.establishmentId);
    const amount = parseCents(input.amountCents);
    if (amount <= 0n) throw new BadRequestException('O valor do compromisso deve ser maior que zero.');
    this.assertDate(input.dueDate, 'dueDate');
    if (input.issueDate) this.assertDate(input.issueDate, 'issueDate');
    if (input.competence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('Competência inválida. Use AAAA-MM.');
    if (input.sourceDocumentId) await this.assertDocument(input.sourceDocumentId);
    const code = `PAG-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const r = await this.db.query(`INSERT INTO expansion.bpo_payables(tenant_id,establishment_id,payable_code,payee_name,payee_tax_id_masked,description,category_code,competence,issue_date,due_date,amount_cents,source_document_id,requested_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,payable_code AS "payableCode",payee_name AS "payeeName",due_date AS "dueDate",amount_cents::text AS "amountCents",status`, [this.tenant(), input.establishmentId, code, input.payeeName, input.payeeTaxIdMasked ?? null, input.description, input.categoryCode, input.competence ?? null, input.issueDate ?? null, input.dueDate, amount.toString(), input.sourceDocumentId ?? null, userId]);
    await this.audit(userId, 'expansion.bpo.payable.created', 'bpo_payable', requiredRow(r).id, { amountCents: amount.toString(), dueDate: input.dueDate });
    await this.emit('expansion.bpo.payable.created', 'bpo_payable', requiredRow(r).id, { amountCents: amount.toString(), dueDate: input.dueDate });
    return r.rows[0];
  }

  async approvePayable(userId: string, id: string) {
    const current = await this.db.query(`SELECT requested_by AS "requestedBy",amount_cents::text AS "amountCents",due_date AS "dueDate" FROM expansion.bpo_payables WHERE tenant_id=$1 AND id=$2 AND status='pending_approval' FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Compromisso não está aguardando aprovação.');
    if (requiredRow(current).requestedBy === userId) throw new ConflictException('Quem cadastrou o compromisso não pode aprová-lo.');
    const r = await this.db.query(`UPDATE expansion.bpo_payables SET status='approved',approved_by=$3,approved_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,approved_by AS "approvedBy",approved_at AS "approvedAt"`, [this.tenant(), id, userId]);
    await this.audit(userId, 'expansion.bpo.payable.approved', 'bpo_payable', id, { amountCents: requiredRow(current).amountCents });
    await this.emit('expansion.bpo.payable.approved', 'bpo_payable', id, { dueDate: requiredRow(current).dueDate });
    return r.rows[0];
  }

  async recordPayment(userId: string, id: string, input: { amountCents: string | number; paidAt: string; externalReference: string; proofDocumentId?: string; bankTransactionId?: string }) {
    return this.recordPayablePayment(userId, id, input);
  }

  private async recordPayablePayment(userId: string, id: string, input: { amountCents: string | number; paidAt: string; externalReference: string; proofDocumentId?: string; bankTransactionId?: string }) {
    const amount = parseCents(input.amountCents);
    if (amount <= 0n) throw new BadRequestException('O valor pago deve ser maior que zero.');
    this.assertDate(input.paidAt, 'paidAt');
    if (typeof input.externalReference !== 'string' || input.externalReference.trim().length < 3) throw new BadRequestException('Informe a referência externa do pagamento.');
    if (!input.proofDocumentId && !input.bankTransactionId) throw new BadRequestException('Informe um comprovante no GED ou uma movimentação bancária conciliada.');
    if (input.proofDocumentId) await this.assertDocument(input.proofDocumentId);
    const current = await this.db.query(`SELECT amount_cents,amount_paid_cents,status,establishment_id AS "establishmentId" FROM expansion.bpo_payables WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Conta a pagar não encontrada.');
    if (!['approved', 'scheduled', 'partially_paid', 'overdue'].includes(requiredRow(current).status)) throw new ConflictException('Somente compromissos aprovados podem receber baixa de pagamento.');
    const remaining = BigInt(requiredRow(current).amount_cents) - BigInt(requiredRow(current).amount_paid_cents);
    if (amount > remaining) throw new ConflictException('O pagamento informado supera o saldo em aberto.');
    if (input.bankTransactionId) await this.assertBankTransaction(input.bankTransactionId, 'debit', amount, requiredRow(current).establishmentId);
    await this.db.query(`INSERT INTO expansion.bpo_payments(tenant_id,payable_id,bank_transaction_id,amount_cents,paid_at,external_reference,proof_document_id,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [this.tenant(), id, input.bankTransactionId ?? null, amount.toString(), input.paidAt, input.externalReference.trim(), input.proofDocumentId ?? null, userId]);
    const paid = BigInt(requiredRow(current).amount_paid_cents) + amount;
    const status = paid === BigInt(requiredRow(current).amount_cents) ? 'paid' : 'partially_paid';
    await this.db.query(`UPDATE expansion.bpo_payables SET amount_paid_cents=$3,status=$4,updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id, paid.toString(), status]);
    if (input.bankTransactionId) await this.db.query(`UPDATE expansion.bpo_bank_transactions SET matched_payable_id=$3,status='matched' WHERE tenant_id=$1 AND id=$2 AND status='unmatched'`, [this.tenant(), input.bankTransactionId, id]);
    await this.audit(userId, 'expansion.bpo.payable.payment_recorded', 'bpo_payable', id, { amountCents: amount.toString(), status, externalReference: input.externalReference });
    await this.emit('expansion.bpo.payment.recorded', 'bpo_payable', id, { amountCents: amount.toString(), status });
    return { payableId: id, amountPaidCents: paid.toString(), remainingCents: (BigInt(requiredRow(current).amount_cents) - paid).toString(), status };
  }

  async listReceivables(filters: { establishmentId?: string; status?: string; limit?: number } = {}) {
    await this.refreshOverdue();
    const r = await this.db.query(`SELECT x.id,x.receivable_code AS "receivableCode",x.establishment_id AS "establishmentId",e.legal_name AS "establishmentName",x.payer_name AS "payerName",x.description,x.category_code AS "categoryCode",x.invoice_reference AS "invoiceReference",x.competence,x.issue_date AS "issueDate",x.due_date AS "dueDate",x.amount_cents::text AS "amountCents",x.amount_received_cents::text AS "amountReceivedCents",(x.amount_cents-x.amount_received_cents)::text AS "remainingCents",x.status,x.created_at AS "createdAt" FROM expansion.bpo_receivables x JOIN core.establishments e ON e.tenant_id=x.tenant_id AND e.id=x.establishment_id WHERE x.tenant_id=$1 AND ($2::uuid IS NULL OR x.establishment_id=$2) AND ($3::text IS NULL OR x.status=$3) ORDER BY x.due_date,x.created_at DESC LIMIT $4`, [this.tenant(), filters.establishmentId ?? null, filters.status ?? null, clampLimit(filters.limit)]);
    return r.rows;
  }

  async createReceivable(userId: string, input: { establishmentId: string; payerName: string; description: string; categoryCode: string; invoiceReference?: string; competence?: string; issueDate?: string; dueDate: string; amountCents: string | number; sourceDocumentId?: string }) {
    await this.assertEstablishment(input.establishmentId);
    const amount = parseCents(input.amountCents);
    if (amount <= 0n) throw new BadRequestException('O valor a receber deve ser maior que zero.');
    this.assertDate(input.dueDate, 'dueDate');
    if (input.issueDate) this.assertDate(input.issueDate, 'issueDate');
    if (input.competence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('Competência inválida. Use AAAA-MM.');
    if (input.sourceDocumentId) await this.assertDocument(input.sourceDocumentId);
    const code = `REC-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const r = await this.db.query(`INSERT INTO expansion.bpo_receivables(tenant_id,establishment_id,receivable_code,payer_name,description,category_code,invoice_reference,competence,issue_date,due_date,amount_cents,source_document_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,receivable_code AS "receivableCode",payer_name AS "payerName",due_date AS "dueDate",amount_cents::text AS "amountCents",status`, [this.tenant(), input.establishmentId, code, input.payerName, input.description, input.categoryCode, input.invoiceReference ?? null, input.competence ?? null, input.issueDate ?? null, input.dueDate, amount.toString(), input.sourceDocumentId ?? null, userId]);
    await this.audit(userId, 'expansion.bpo.receivable.created', 'bpo_receivable', requiredRow(r).id, { amountCents: amount.toString(), dueDate: input.dueDate });
    await this.emit('expansion.bpo.receivable.created', 'bpo_receivable', requiredRow(r).id, { amountCents: amount.toString(), dueDate: input.dueDate });
    return r.rows[0];
  }

  async recordReceipt(userId: string, id: string, input: { amountCents: string | number; receivedAt: string; externalReference: string; proofDocumentId?: string; bankTransactionId?: string }) {
    const amount = parseCents(input.amountCents);
    if (amount <= 0n) throw new BadRequestException('O valor recebido deve ser maior que zero.');
    this.assertDate(input.receivedAt, 'receivedAt');
    if (!input.proofDocumentId && !input.bankTransactionId) throw new BadRequestException('Informe um comprovante no GED ou uma movimentação bancária.');
    if (typeof input.externalReference !== 'string' || input.externalReference.trim().length < 3) throw new BadRequestException('Informe a referência externa do recebimento.');
    if (input.proofDocumentId) await this.assertDocument(input.proofDocumentId);
    const current = await this.db.query(`SELECT amount_cents,amount_received_cents,status,establishment_id AS "establishmentId" FROM expansion.bpo_receivables WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Conta a receber não encontrada.');
    if (!['open', 'partially_received', 'overdue'].includes(requiredRow(current).status)) throw new ConflictException('Esta conta não aceita novos recebimentos.');
    const remaining = BigInt(requiredRow(current).amount_cents) - BigInt(requiredRow(current).amount_received_cents);
    if (amount > remaining) throw new ConflictException('O recebimento informado supera o saldo em aberto.');
    if (input.bankTransactionId) await this.assertBankTransaction(input.bankTransactionId, 'credit', amount, requiredRow(current).establishmentId);
    await this.db.query(`INSERT INTO expansion.bpo_receipts(tenant_id,receivable_id,bank_transaction_id,amount_cents,received_at,external_reference,proof_document_id,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [this.tenant(), id, input.bankTransactionId ?? null, amount.toString(), input.receivedAt, input.externalReference.trim(), input.proofDocumentId ?? null, userId]);
    const received = BigInt(requiredRow(current).amount_received_cents) + amount;
    const status = received === BigInt(requiredRow(current).amount_cents) ? 'received' : 'partially_received';
    await this.db.query(`UPDATE expansion.bpo_receivables SET amount_received_cents=$3,status=$4,updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id, received.toString(), status]);
    if (input.bankTransactionId) await this.db.query(`UPDATE expansion.bpo_bank_transactions SET matched_receivable_id=$3,status='matched' WHERE tenant_id=$1 AND id=$2 AND status='unmatched'`, [this.tenant(), input.bankTransactionId, id]);
    await this.audit(userId, 'expansion.bpo.receivable.receipt_recorded', 'bpo_receivable', id, { amountCents: amount.toString(), status, externalReference: input.externalReference });
    await this.emit('expansion.bpo.receipt.recorded', 'bpo_receivable', id, { amountCents: amount.toString(), status });
    return { receivableId: id, amountReceivedCents: received.toString(), remainingCents: (BigInt(requiredRow(current).amount_cents) - received).toString(), status };
  }

  async listBankAccounts(establishmentId?: string) {
    const r = await this.db.query(`SELECT id,establishment_id AS "establishmentId",account_name AS "accountName",bank_code AS "bankCode",bank_name AS "bankName",branch_masked AS "branchMasked",account_masked AS "accountMasked",currency,status,secret_reference AS "secretReference",created_at AS "createdAt" FROM expansion.bpo_bank_accounts WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2) ORDER BY bank_name,account_name`, [this.tenant(), establishmentId ?? null]);
    return r.rows;
  }

  async createBankAccount(userId: string, input: { establishmentId: string; accountName: string; bankCode?: string; bankName: string; branchMasked?: string; accountMasked: string; currency?: string; secretReference?: string }) {
    await this.assertEstablishment(input.establishmentId);
    if (typeof input.accountMasked !== 'string' || input.accountMasked.length > 40 || !/[xX*]/.test(input.accountMasked) || (input.accountMasked.match(/\d/g)?.length ?? 0) > 4) throw new BadRequestException('Informe somente a identificação mascarada da conta, com no máximo quatro dígitos visíveis. Não armazene agência ou conta bancária completas.');
    if (input.secretReference && /(password|token|secret)=/i.test(input.secretReference)) throw new BadRequestException('Informe apenas a referência do cofre de segredos, nunca o segredo em si.');
    const r = await this.db.query(`INSERT INTO expansion.bpo_bank_accounts(tenant_id,establishment_id,account_name,bank_code,bank_name,branch_masked,account_masked,currency,secret_reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,account_name AS "accountName",bank_name AS "bankName",account_masked AS "accountMasked",status`, [this.tenant(), input.establishmentId, input.accountName, input.bankCode ?? null, input.bankName, input.branchMasked ?? null, input.accountMasked, input.currency ?? 'BRL', input.secretReference ?? null, userId]);
    await this.audit(userId, 'expansion.bpo.bank_account.created', 'bpo_bank_account', requiredRow(r).id, { establishmentId: input.establishmentId, bankName: input.bankName });
    await this.emit('expansion.bpo.bank_account.created', 'bpo_bank_account', requiredRow(r).id, { establishmentId: input.establishmentId, bankName: input.bankName });
    return r.rows[0];
  }

  async importOfx(userId: string, accountId: string, input: { content: string; fileName?: string }) {
    let rows: ImportedBankTransaction[];
    try { rows = parseOfx(input.content); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Arquivo OFX inválido.'); }
    return this.importTransactions(userId, accountId, 'ofx', input.fileName, createHash('sha256').update(input.content).digest('hex'), rows);
  }

  async importCsv(userId: string, accountId: string, input: { content: string; fileName?: string; delimiter?: ',' | ';' }) {
    let rows: ImportedBankTransaction[];
    try { rows = parseCsv(input.content, input.delimiter); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Arquivo CSV inválido.'); }
    return this.importTransactions(userId, accountId, 'csv', input.fileName, createHash('sha256').update(input.content).digest('hex'), rows);
  }

  async importManual(userId: string, accountId: string, input: { rows: ImportedBankTransaction[]; sourceReference?: string }) {
    const hash = hashJson(input.rows);
    return this.importTransactions(userId, accountId, 'manual', input.sourceReference, hash, input.rows);
  }

  private async importTransactions(userId: string, accountId: string, format: 'ofx' | 'csv' | 'manual', fileName: string | undefined, contentHash: string, rows: ImportedBankTransaction[]) {
    const account = await this.db.query(`SELECT id,status FROM expansion.bpo_bank_accounts WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), accountId]);
    if (!account.rowCount) throw new NotFoundException('Conta bancária não encontrada.');
    if (requiredRow(account).status !== 'active') throw new ConflictException('A conta bancária está pausada ou encerrada.');
    const created = await this.db.query(`INSERT INTO expansion.bpo_bank_imports(tenant_id,bank_account_id,source_format,file_name,content_hash,imported_by,status) VALUES($1,$2,$3,$4,$5,$6,'processing') ON CONFLICT(tenant_id,bank_account_id,content_hash) DO NOTHING RETURNING id`, [this.tenant(), accountId, format, fileName ?? null, contentHash, userId]);
    if (!created.rowCount) return { alreadyImported: true, importedRows: 0, duplicateRows: rows.length };
    let importedRows = 0;
    let duplicateRows = 0;
    for (const item of rows) {
      const amount = parseCents(item.amountCents);
      if (amount <= 0n || !['credit', 'debit'].includes(item.direction) || !item.externalId || !item.description) throw new BadRequestException('Uma ou mais movimentações importadas possuem dados inválidos.');
      this.assertDate(item.postedAt, 'postedAt');
      const result = await this.db.query(`INSERT INTO expansion.bpo_bank_transactions(tenant_id,bank_account_id,import_id,external_id,posted_at,description,amount_cents,direction,import_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`, [this.tenant(), accountId, requiredRow(created).id, item.externalId.slice(0, 160), item.postedAt, item.description.slice(0, 500), amount.toString(), item.direction, item.importHash]);
      if (result.rowCount) importedRows += 1; else duplicateRows += 1;
    }
    await this.db.query(`UPDATE expansion.bpo_bank_imports SET imported_rows=$3,duplicate_rows=$4,status='completed' WHERE tenant_id=$1 AND id=$2`, [this.tenant(), requiredRow(created).id, importedRows, duplicateRows]);
    await this.audit(userId, 'expansion.bpo.bank_import.completed', 'bpo_bank_import', requiredRow(created).id, { format, importedRows, duplicateRows });
    await this.emit('expansion.bpo.bank_import.completed', 'bpo_bank_import', requiredRow(created).id, { importedRows, duplicateRows, format });
    return { importId: requiredRow(created).id, importedRows, duplicateRows, alreadyImported: false };
  }

  async listBankTransactions(filters: { accountId?: string; status?: string; limit?: number } = {}) {
    const r = await this.db.query(`SELECT t.id,t.bank_account_id AS "bankAccountId",a.account_name AS "accountName",t.external_id AS "externalId",t.posted_at AS "postedAt",t.description,t.amount_cents::text AS "amountCents",t.direction,t.status,t.matched_payable_id AS "matchedPayableId",t.matched_receivable_id AS "matchedReceivableId",t.created_at AS "createdAt" FROM expansion.bpo_bank_transactions t JOIN expansion.bpo_bank_accounts a ON a.tenant_id=t.tenant_id AND a.id=t.bank_account_id WHERE t.tenant_id=$1 AND ($2::uuid IS NULL OR t.bank_account_id=$2) AND ($3::text IS NULL OR t.status=$3) ORDER BY t.posted_at DESC,t.created_at DESC LIMIT $4`, [this.tenant(), filters.accountId ?? null, filters.status ?? null, clampLimit(filters.limit)]);
    return r.rows;
  }

  async runReconciliation(userId: string, accountId?: string) {
    const transactions = await this.db.query(`SELECT id,bank_account_id AS "bankAccountId",posted_at AS "postedAt",amount_cents::text AS "amountCents",direction FROM expansion.bpo_bank_transactions WHERE tenant_id=$1 AND status='unmatched' AND ($2::uuid IS NULL OR bank_account_id=$2) ORDER BY posted_at,id FOR UPDATE`, [this.tenant(), accountId ?? null]);
    let matchedPayables = 0;
    let matchedReceivables = 0;
    let ambiguous = 0;
    for (const transaction of transactions.rows) {
      const amount = BigInt(transaction.amountCents);
      if (transaction.direction === 'debit') {
        const candidates = await this.db.query(`SELECT p.id,p.amount_cents::text AS "amountCents",p.amount_paid_cents::text AS "amountPaidCents" FROM expansion.bpo_payables p WHERE p.tenant_id=$1 AND p.establishment_id=(SELECT a.establishment_id FROM expansion.bpo_bank_accounts a WHERE a.tenant_id=$1 AND a.id=$2) AND p.status IN ('approved','scheduled','partially_paid','overdue') AND p.amount_cents-p.amount_paid_cents=$3 AND p.due_date BETWEEN $4::date-7 AND $4::date+7`, [this.tenant(), transaction.bankAccountId, amount.toString(), transaction.postedAt]);
        if (candidates.rowCount === 1) { await this.applyTransactionMatch(userId, transaction, 'payable', requiredRow(candidates).id); matchedPayables += 1; }
        else if ((candidates.rowCount ?? 0) > 1) ambiguous += 1;
      } else {
        const candidates = await this.db.query(`SELECT r.id,r.amount_cents::text AS "amountCents",r.amount_received_cents::text AS "amountReceivedCents" FROM expansion.bpo_receivables r WHERE r.tenant_id=$1 AND r.establishment_id=(SELECT a.establishment_id FROM expansion.bpo_bank_accounts a WHERE a.tenant_id=$1 AND a.id=$2) AND r.status IN ('open','partially_received','overdue') AND r.amount_cents-r.amount_received_cents=$3 AND r.due_date BETWEEN $4::date-7 AND $4::date+7`, [this.tenant(), transaction.bankAccountId, amount.toString(), transaction.postedAt]);
        if (candidates.rowCount === 1) { await this.applyTransactionMatch(userId, transaction, 'receivable', requiredRow(candidates).id); matchedReceivables += 1; }
        else if ((candidates.rowCount ?? 0) > 1) ambiguous += 1;
      }
    }
    await this.audit(userId, 'expansion.bpo.reconciliation.run', 'bpo_bank_account', accountId ?? 'all', { matchedPayables, matchedReceivables, ambiguous, scanned: transactions.rowCount ?? 0 });
    await this.emit('expansion.bpo.reconciliation.completed', 'bpo_bank_account', accountId ?? 'all', { matchedPayables, matchedReceivables, ambiguous, scanned: transactions.rowCount ?? 0 });
    return { scanned: transactions.rowCount ?? 0, matchedPayables, matchedReceivables, ambiguous, unmatched: (transactions.rowCount ?? 0) - matchedPayables - matchedReceivables };
  }

  async matchTransaction(userId: string, transactionId: string, input: { targetType: 'payable' | 'receivable'; targetId: string }) {
    const transaction = await this.db.query(`SELECT id,bank_account_id AS "bankAccountId",posted_at AS "postedAt",amount_cents::text AS "amountCents",direction,status FROM expansion.bpo_bank_transactions WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), transactionId]);
    if (!transaction.rowCount) throw new NotFoundException('Movimentação bancária não encontrada.');
    if (requiredRow(transaction).status !== 'unmatched') throw new ConflictException('A movimentação já foi conciliada ou ignorada.');
    await this.applyTransactionMatch(userId, transaction.rows[0], input.targetType, input.targetId);
    return { transactionId, targetType: input.targetType, targetId: input.targetId, status: 'matched' };
  }

  private async applyTransactionMatch(userId: string, transaction: any, targetType: 'payable' | 'receivable', targetId: string) {
    const amount = BigInt(transaction.amountCents);
    if (targetType === 'payable') {
      if (transaction.direction !== 'debit') throw new ConflictException('Débitos bancários só podem ser conciliados com contas a pagar.');
      const payable = await this.db.query(`SELECT p.id,p.amount_cents,p.amount_paid_cents,p.status,p.due_date FROM expansion.bpo_payables p JOIN expansion.bpo_bank_accounts a ON a.tenant_id=p.tenant_id AND a.establishment_id=p.establishment_id WHERE p.tenant_id=$1 AND p.id=$2 AND a.id=$3 FOR UPDATE`, [this.tenant(), targetId, transaction.bankAccountId]);
      if (!payable.rowCount || !['approved', 'scheduled', 'partially_paid'].includes(requiredRow(payable).status)) throw new ConflictException('Conta a pagar não encontrada, não aprovada ou de outro estabelecimento.');
      if (BigInt(requiredRow(payable).amount_cents) - BigInt(requiredRow(payable).amount_paid_cents) !== amount) throw new ConflictException('O valor da movimentação não corresponde exatamente ao saldo da conta a pagar.');
      await this.db.query(`INSERT INTO expansion.bpo_payments(tenant_id,payable_id,bank_transaction_id,amount_cents,paid_at,external_reference,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)`, [this.tenant(), targetId, transaction.id, amount.toString(), transaction.postedAt, `BANK-${transaction.id}`, userId]);
      await this.db.query(`UPDATE expansion.bpo_payables SET amount_paid_cents=amount_cents,status='paid',updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), targetId]);
      await this.db.query(`UPDATE expansion.bpo_bank_transactions SET matched_payable_id=$3,status='matched' WHERE tenant_id=$1 AND id=$2`, [this.tenant(), transaction.id, targetId]);
      await this.audit(userId, 'expansion.bpo.bank_transaction.matched', 'bpo_bank_transaction', transaction.id, { targetType, targetId });
    } else {
      if (transaction.direction !== 'credit') throw new ConflictException('Créditos bancários só podem ser conciliados com contas a receber.');
      const receivable = await this.db.query(`SELECT r.id,r.amount_cents,r.amount_received_cents,r.status FROM expansion.bpo_receivables r JOIN expansion.bpo_bank_accounts a ON a.tenant_id=r.tenant_id AND a.establishment_id=r.establishment_id WHERE r.tenant_id=$1 AND r.id=$2 AND a.id=$3 FOR UPDATE`, [this.tenant(), targetId, transaction.bankAccountId]);
      if (!receivable.rowCount || !['open', 'partially_received', 'overdue'].includes(requiredRow(receivable).status)) throw new ConflictException('Conta a receber não encontrada ou de outro estabelecimento.');
      if (BigInt(requiredRow(receivable).amount_cents) - BigInt(requiredRow(receivable).amount_received_cents) !== amount) throw new ConflictException('O valor da movimentação não corresponde exatamente ao saldo da conta a receber.');
      await this.db.query(`INSERT INTO expansion.bpo_receipts(tenant_id,receivable_id,bank_transaction_id,amount_cents,received_at,external_reference,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)`, [this.tenant(), targetId, transaction.id, amount.toString(), transaction.postedAt, `BANK-${transaction.id}`, userId]);
      await this.db.query(`UPDATE expansion.bpo_receivables SET amount_received_cents=amount_cents,status='received',updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), targetId]);
      await this.db.query(`UPDATE expansion.bpo_bank_transactions SET matched_receivable_id=$3,status='matched' WHERE tenant_id=$1 AND id=$2`, [this.tenant(), transaction.id, targetId]);
      await this.audit(userId, 'expansion.bpo.bank_transaction.matched', 'bpo_bank_transaction', transaction.id, { targetType, targetId });
    }
  }

  async listPaymentBatches(limit?: number) {
    const r = await this.db.query(`SELECT b.id,b.batch_code AS "batchCode",b.establishment_id AS "establishmentId",e.legal_name AS "establishmentName",b.status,b.total_cents::text AS "totalCents",b.requested_by AS "requestedBy",b.approved_by AS "approvedBy",b.approved_at AS "approvedAt",b.exported_at AS "exportedAt",b.created_at AS "createdAt",(SELECT count(*)::int FROM expansion.bpo_payment_batch_items i WHERE i.tenant_id=b.tenant_id AND i.batch_id=b.id) AS "itemCount" FROM expansion.bpo_payment_batches b JOIN core.establishments e ON e.tenant_id=b.tenant_id AND e.id=b.establishment_id WHERE b.tenant_id=$1 ORDER BY b.created_at DESC LIMIT $2`, [this.tenant(), clampLimit(limit)]);
    return r.rows;
  }

  async getPaymentBatch(id: string) {
    const batch = await this.db.query(`SELECT b.id,b.batch_code AS "batchCode",b.establishment_id AS "establishmentId",e.legal_name AS "establishmentName",b.status,b.total_cents::text AS "totalCents",b.requested_by AS "requestedBy",b.approved_by AS "approvedBy",b.execution_reference AS "executionReference",b.execution_proof_document_id AS "executionProofDocumentId",b.created_at AS "createdAt" FROM expansion.bpo_payment_batches b JOIN core.establishments e ON e.tenant_id=b.tenant_id AND e.id=b.establishment_id WHERE b.tenant_id=$1 AND b.id=$2`, [this.tenant(), id]);
    if (!batch.rowCount) throw new NotFoundException('Lote de pagamentos não encontrado.');
    const items = await this.db.query(`SELECT i.payable_id AS "payableId",p.payable_code AS "payableCode",p.payee_name AS "payeeName",i.amount_cents::text AS "amountCents",p.due_date AS "dueDate",p.status AS "payableStatus" FROM expansion.bpo_payment_batch_items i JOIN expansion.bpo_payables p ON p.tenant_id=i.tenant_id AND p.id=i.payable_id WHERE i.tenant_id=$1 AND i.batch_id=$2 ORDER BY p.due_date,p.payee_name`, [this.tenant(), id]);
    return { ...batch.rows[0], items: items.rows };
  }

  async createPaymentBatch(userId: string, input: { establishmentId: string; payableIds: string[] }) {
    await this.assertEstablishment(input.establishmentId);
    if (!Array.isArray(input.payableIds) || input.payableIds.length === 0 || input.payableIds.length > 200 || new Set(input.payableIds).size !== input.payableIds.length) throw new BadRequestException('Informe entre 1 e 200 contas a pagar distintas.');
    const rows = await this.db.query(`SELECT id,amount_cents,amount_paid_cents FROM expansion.bpo_payables WHERE tenant_id=$1 AND establishment_id=$2 AND id=ANY($3::uuid[]) AND status IN ('approved','overdue','partially_paid') FOR UPDATE`, [this.tenant(), input.establishmentId, input.payableIds]);
    if (rows.rowCount !== input.payableIds.length) throw new ConflictException('Todas as contas devem pertencer ao mesmo estabelecimento e estar aprovadas ou parcialmente pagas.');
    const existing = await this.db.query(`SELECT count(*)::int AS total FROM expansion.bpo_payment_batch_items i JOIN expansion.bpo_payment_batches b ON b.tenant_id=i.tenant_id AND b.id=i.batch_id WHERE i.tenant_id=$1 AND i.payable_id=ANY($2::uuid[]) AND b.status IN ('pending_approval','approved','exported')`, [this.tenant(), input.payableIds]);
    if ((existing.rows[0]?.total ?? 0) > 0) throw new ConflictException('Uma das contas já está vinculada a um lote de pagamentos em aberto.');
    let total = 0n;
    const items = rows.rows.map((row: any) => { const amount = BigInt(row.amount_cents) - BigInt(row.amount_paid_cents); if (amount <= 0n) throw new ConflictException('Uma das contas selecionadas não possui saldo.'); total += amount; return { id: row.id as string, amount }; });
    const code = `LOT-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const batch = await this.db.query(`INSERT INTO expansion.bpo_payment_batches(tenant_id,establishment_id,batch_code,total_cents,requested_by) VALUES($1,$2,$3,$4,$5) RETURNING id,batch_code AS "batchCode",status,total_cents::text AS "totalCents"`, [this.tenant(), input.establishmentId, code, total.toString(), userId]);
    for (const item of items) await this.db.query(`INSERT INTO expansion.bpo_payment_batch_items(tenant_id,batch_id,payable_id,amount_cents) VALUES($1,$2,$3,$4)`, [this.tenant(), requiredRow(batch).id, item.id, item.amount.toString()]);
    await this.audit(userId, 'expansion.bpo.payment_batch.created', 'bpo_payment_batch', requiredRow(batch).id, { totalCents: total.toString(), itemCount: items.length });
    await this.emit('expansion.bpo.payment_batch.created', 'bpo_payment_batch', requiredRow(batch).id, { totalCents: total.toString(), itemCount: items.length });
    return batch.rows[0];
  }

  async approvePaymentBatch(userId: string, id: string) {
    const batch = await this.db.query(`SELECT requested_by AS "requestedBy",status FROM expansion.bpo_payment_batches WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!batch.rowCount) throw new NotFoundException('Lote de pagamentos não encontrado.');
    if (requiredRow(batch).status !== 'pending_approval') throw new ConflictException('Lote não está aguardando aprovação.');
    if (requiredRow(batch).requestedBy === userId) throw new ConflictException('Quem solicitou o lote não pode aprová-lo.');
    const payables = await this.db.query(`SELECT p.id,p.status FROM expansion.bpo_payment_batch_items i JOIN expansion.bpo_payables p ON p.tenant_id=i.tenant_id AND p.id=i.payable_id WHERE i.tenant_id=$1 AND i.batch_id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (payables.rows.some((p: any) => !['approved','overdue','partially_paid'].includes(p.status))) throw new ConflictException('O lote contém compromisso que deixou de estar aprovado.');
    await this.db.query(`UPDATE expansion.bpo_payment_batches SET status='approved',approved_by=$3,approved_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id, userId]);
    await this.db.query(`UPDATE expansion.bpo_payables p SET status='scheduled',updated_at=now() FROM expansion.bpo_payment_batch_items i WHERE i.tenant_id=$1 AND i.batch_id=$2 AND p.tenant_id=i.tenant_id AND p.id=i.payable_id`, [this.tenant(), id]);
    await this.audit(userId, 'expansion.bpo.payment_batch.approved', 'bpo_payment_batch', id, { itemCount: payables.rowCount ?? 0 });
    await this.emit('expansion.bpo.payment_batch.approved', 'bpo_payment_batch', id, { itemCount: payables.rowCount ?? 0 });
    return { id, status: 'approved', itemCount: payables.rowCount ?? 0 };
  }

  async exportPaymentBatch(userId: string, id: string) {
    const batch = await this.db.query(`SELECT b.batch_code AS "batchCode",b.status,b.total_cents::text AS "totalCents",e.legal_name AS "establishmentName" FROM expansion.bpo_payment_batches b JOIN core.establishments e ON e.tenant_id=b.tenant_id AND e.id=b.establishment_id WHERE b.tenant_id=$1 AND b.id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!batch.rowCount) throw new NotFoundException('Lote não encontrado.');
    if (!['approved', 'exported'].includes(requiredRow(batch).status)) throw new ConflictException('Somente lotes aprovados podem gerar arquivo de instruções.');
    const items = await this.db.query(`SELECT p.payable_code AS "payableCode",p.payee_name AS "payeeName",p.payee_tax_id_masked AS "payeeTaxIdMasked",p.description,p.due_date AS "dueDate",i.amount_cents::text AS "amountCents" FROM expansion.bpo_payment_batch_items i JOIN expansion.bpo_payables p ON p.tenant_id=i.tenant_id AND p.id=i.payable_id WHERE i.tenant_id=$1 AND i.batch_id=$2 ORDER BY p.due_date,p.payee_name`, [this.tenant(), id]);
    const header = ['batch_code', 'establishment', 'payable_code', 'payee', 'payee_tax_id_masked', 'description', 'due_date', 'amount_cents'];
    const csv = [header, ...items.rows.map((x: any) => [requiredRow(batch).batchCode, requiredRow(batch).establishmentName, x.payableCode, x.payeeName, x.payeeTaxIdMasked ?? '', x.description, x.dueDate, x.amountCents])].map((line) => line.map(csvEscape).join(';')).join('\r\n');
    await this.db.query(`UPDATE expansion.bpo_payment_batches SET status='exported',exported_at=coalesce(exported_at,now()),updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id]);
    await this.audit(userId, 'expansion.bpo.payment_batch.exported', 'bpo_payment_batch', id, { format: 'ORBE_GENERIC_PAYMENT_INSTRUCTIONS_CSV', itemCount: items.rowCount ?? 0 });
    await this.emit('expansion.bpo.payment_batch.exported', 'bpo_payment_batch', id, { format: 'ORBE_GENERIC_PAYMENT_INSTRUCTIONS_CSV', itemCount: items.rowCount ?? 0 });
    return { fileName: `${requiredRow(batch).batchCode}.csv`, contentType: 'text/csv; charset=utf-8', format: 'ORBE_GENERIC_PAYMENT_INSTRUCTIONS_CSV', csv, warning: 'Arquivo de instruções genérico. Não é CNAB nem ordem bancária; o pagamento deve ser autorizado e executado no banco do cliente.' };
  }

  async recordPaymentBatchExecution(userId: string, id: string, input: { executionReference: string; executedAt: string; proofDocumentId: string; payments: Array<{ payableId: string; amountCents: string | number; bankTransactionId?: string }> }) {
    const batch = await this.db.query(`SELECT status,total_cents::text AS "totalCents" FROM expansion.bpo_payment_batches WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!batch.rowCount) throw new NotFoundException('Lote não encontrado.');
    if (requiredRow(batch).status !== 'exported') throw new ConflictException('O lote precisa estar exportado antes do registro de execução.');
    if (!input.executionReference?.trim() || !Array.isArray(input.payments) || !input.payments.length) throw new BadRequestException('Informe a referência bancária e os pagamentos executados.');
    this.assertDate(input.executedAt, 'executedAt');
    await this.assertDocument(input.proofDocumentId);
    const batchItems = await this.db.query(`SELECT payable_id AS "payableId",amount_cents::text AS "amountCents" FROM expansion.bpo_payment_batch_items WHERE tenant_id=$1 AND batch_id=$2`, [this.tenant(), id]);
    if (batchItems.rowCount !== input.payments.length) throw new ConflictException('Informe a execução de todos os itens do lote.');
    const byId = new Map<string, (typeof input.payments)[number]>(input.payments.map((x) => [x.payableId, x] as const));
    let total = 0n;
    for (const item of batchItems.rows) {
      const payment = byId.get(item.payableId);
      if (!payment) throw new ConflictException('A lista de pagamentos não corresponde aos itens do lote.');
      const amount = parseCents(payment.amountCents);
      if (amount !== BigInt(item.amountCents)) throw new ConflictException('O valor executado deve corresponder ao valor aprovado para cada compromisso.');
      total += amount;
    }
    if (total !== BigInt(requiredRow(batch).totalCents)) throw new ConflictException('O total executado diverge do total aprovado.');
    for (const payment of input.payments) {
      await this.recordPayablePayment(userId, payment.payableId, { amountCents: payment.amountCents, paidAt: input.executedAt, externalReference: `${input.executionReference}:${payment.payableId}`, proofDocumentId: input.proofDocumentId, bankTransactionId: payment.bankTransactionId });
    }
    await this.db.query(`UPDATE expansion.bpo_payment_batches SET status='execution_reported',execution_reference=$3,execution_proof_document_id=$4,execution_reported_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id, input.executionReference.trim(), input.proofDocumentId]);
    await this.audit(userId, 'expansion.bpo.payment_batch.execution_reported', 'bpo_payment_batch', id, { executionReference: input.executionReference, totalCents: total.toString() });
    await this.emit('expansion.bpo.payment_batch.execution_reported', 'bpo_payment_batch', id, { executionReference: input.executionReference, totalCents: total.toString() });
    return { id, status: 'execution_reported', totalCents: total.toString(), executionReference: input.executionReference };
  }

  async createCashForecast(userId: string, input: { establishmentId: string; startDate: string; days: number; openingCashCents: string | number; assumptions?: Record<string, unknown> }) {
    await this.refreshOverdue();
    await this.assertEstablishment(input.establishmentId);
    this.assertDate(input.startDate, 'startDate');
    let projection: ReturnType<typeof buildCashProjection>;
    try {
      const start = new Date(`${input.startDate}T00:00:00.000Z`);
      const end = new Date(start.getTime() + (input.days - 1) * 86400000).toISOString().slice(0, 10);
      const [receivables, payables] = await Promise.all([
        this.db.query<CashFlowItem>(`SELECT due_date::text AS "dueDate",(amount_cents-amount_received_cents)::text AS "amountCents" FROM expansion.bpo_receivables WHERE tenant_id=$1 AND establishment_id=$2 AND status IN ('open','partially_received','overdue') AND due_date<=$3`, [this.tenant(), input.establishmentId, end]),
        this.db.query<CashFlowItem>(`SELECT due_date::text AS "dueDate",(amount_cents-amount_paid_cents)::text AS "amountCents" FROM expansion.bpo_payables WHERE tenant_id=$1 AND establishment_id=$2 AND status IN ('approved','scheduled','partially_paid','overdue') AND due_date<=$3`, [this.tenant(), input.establishmentId, end])
      ]);
      projection = buildCashProjection({ startDate: input.startDate, days: input.days, openingCashCents: input.openingCashCents, receivables: receivables.rows, payables: payables.rows });
      const row = await this.db.query(`INSERT INTO expansion.bpo_cash_forecasts(tenant_id,establishment_id,period_start,period_end,opening_cash_cents,expected_receipts_cents,expected_payments_cents,projected_closing_cents,minimum_balance_cents,alert_negative_balance,assumptions_json,projection_json,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13) RETURNING id,period_start AS "periodStart",period_end AS "periodEnd",opening_cash_cents::text AS "openingCashCents",expected_receipts_cents::text AS "expectedReceiptsCents",expected_payments_cents::text AS "expectedPaymentsCents",projected_closing_cents::text AS "projectedClosingCents",minimum_balance_cents::text AS "minimumBalanceCents",alert_negative_balance AS "alertNegativeBalance",created_at AS "createdAt"`, [this.tenant(), input.establishmentId, input.startDate, end, String(input.openingCashCents), projection.totalReceiptsCents, projection.totalPaymentsCents, projection.closingBalanceCents, projection.minimumBalanceCents, projection.alertNegativeBalance, JSON.stringify(input.assumptions ?? {}), JSON.stringify(projection.days), userId]);
      await this.audit(userId, 'expansion.bpo.cash_forecast.created', 'bpo_cash_forecast', requiredRow(row).id, { days: input.days, alertNegativeBalance: projection.alertNegativeBalance });
      await this.emit('expansion.bpo.cash_forecast.created', 'bpo_cash_forecast', requiredRow(row).id, { alertNegativeBalance: projection.alertNegativeBalance, minimumBalanceCents: projection.minimumBalanceCents });
      return { ...row.rows[0], projection: projection.days };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (error instanceof Error && /must be|Invalid|between|negative/i.test(error.message)) throw new BadRequestException(error.message);
      throw error;
    }
  }

  async listCashForecasts(establishmentId?: string, limit?: number) {
    const r = await this.db.query(`SELECT id,establishment_id AS "establishmentId",period_start AS "periodStart",period_end AS "periodEnd",opening_cash_cents::text AS "openingCashCents",expected_receipts_cents::text AS "expectedReceiptsCents",expected_payments_cents::text AS "expectedPaymentsCents",projected_closing_cents::text AS "projectedClosingCents",minimum_balance_cents::text AS "minimumBalanceCents",alert_negative_balance AS "alertNegativeBalance",projection_json AS projection,created_at AS "createdAt" FROM expansion.bpo_cash_forecasts WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2) ORDER BY created_at DESC LIMIT $3`, [this.tenant(), establishmentId ?? null, clampLimit(limit)]);
    return r.rows;
  }

  private async refreshOverdue() {
    await this.db.query(`UPDATE expansion.bpo_payables SET status='overdue',updated_at=now() WHERE tenant_id=$1 AND status IN ('approved','scheduled','partially_paid') AND due_date<current_date AND amount_paid_cents<amount_cents`, [this.tenant()]);
    await this.db.query(`UPDATE expansion.bpo_receivables SET status='overdue',updated_at=now() WHERE tenant_id=$1 AND status IN ('open','partially_received') AND due_date<current_date AND amount_received_cents<amount_cents`, [this.tenant()]);
  }

  private async assertEstablishment(id: string) {
    const r = await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Estabelecimento ativo não encontrado nesta carteira.');
  }
  private async assertDocument(id: string) {
    const r = await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Documento ativo não encontrado no GED deste escritório.');
  }
  private async assertBankTransaction(id: string, direction: 'credit' | 'debit', amount: bigint, establishmentId: string) {
    const r = await this.db.query(`SELECT t.id,t.amount_cents::text AS "amountCents",t.direction,t.status,a.establishment_id AS "establishmentId" FROM expansion.bpo_bank_transactions t JOIN expansion.bpo_bank_accounts a ON a.tenant_id=t.tenant_id AND a.id=t.bank_account_id WHERE t.tenant_id=$1 AND t.id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!r.rowCount || requiredRow(r).status !== 'unmatched' || requiredRow(r).direction !== direction || BigInt(requiredRow(r).amountCents) !== amount || requiredRow(r).establishmentId !== establishmentId) throw new ConflictException('A movimentação bancária deve estar sem conciliação, pertencer ao mesmo estabelecimento, ter a direção correta e corresponder exatamente ao valor.');
  }
  private assertDate(value: string, field: string) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${field} deve usar uma data válida no formato AAAA-MM-DD.`);
    const year = Number(value.slice(0, 4)), month = Number(value.slice(5, 7)), day = Number(value.slice(8));
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new BadRequestException(`${field} contém uma data inexistente.`);
  }
}

function clampLimit(value?: number): number { return Math.max(1, Math.min(Number.isInteger(value) ? Number(value) : 50, 200)); }
function csvEscape(value: unknown): string { const text = String(value ?? ''); return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; }

function parseCents(value: string | number | bigint, field = 'amountCents'): bigint {
  try { return toCents(value, field); }
  catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Valor monetário inválido.'); }
}
