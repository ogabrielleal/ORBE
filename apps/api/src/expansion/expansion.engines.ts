import { createHash } from 'node:crypto';

export type IrpfItemInput = {
  itemType: 'income' | 'deduction' | 'asset' | 'debt' | 'tax_paid' | 'dependent';
  amountCents: string | number | bigint;
  taxWithheldCents?: string | number | bigint;
  taxable?: boolean;
  deductible?: boolean;
};

export type IrpfBracket = {
  upToCents: string | null;
  rateBps: number;
  deductionCents: string;
};

export type IrpfRules = {
  simplifiedDeductionRateBps: number;
  simplifiedDeductionCapCents: string;
  legalDeductionCapCents?: string | null;
  annualExemptionCents?: string | null;
  brackets: IrpfBracket[];
};

export type IrpfCalculation = {
  engineCode: 'ORBE-IRPF-1';
  taxableIncomeCents: string;
  legalDeductionsCents: string;
  simplifiedDeductionCents: string;
  selectedDeductionCents: string;
  deductionMethod: 'legal' | 'simplified';
  taxableBaseCents: string;
  taxBeforeCreditsCents: string;
  taxPaidCents: string;
  taxDueCents: string;
  refundCents: string;
  ruleVersionRequired: true;
  requiresTechnicalReview: true;
  requiresDeclarantApproval: true;
  limitations: string[];
};

export type CashFlowItem = { dueDate: string; amountCents: string | number | bigint };
export type CashProjectionDay = { date: string; receiptsCents: string; paymentsCents: string; closingBalanceCents: string };

export function toCents(value: string | number | bigint, field = 'amountCents'): bigint {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error(field + ' must be a safe integer number of cents or an integer string.');
  }
  const raw = String(value).trim();
  if (!/^-?\d+$/.test(raw)) throw new Error(`${field} must be an integer number of cents.`);
  return BigInt(raw);
}

export function decimalToCents(value: string | number): bigint {
  let raw = String(value).trim().replace(/\s/g, '');
  if (raw.includes(',') && raw.includes('.')) raw = raw.replace(/\./g, '').replace(',', '.');
  else raw = raw.replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) throw new Error(`Invalid monetary value: ${value}`);
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const parts = unsigned.split('.');
  const whole = parts[0] ?? '0';
  const fraction = parts[1] ?? '';
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  return negative ? -cents : cents;
}

export function hashJson(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function validateIrpfRules(rules: IrpfRules): void {
  if (!rules || !Array.isArray(rules.brackets) || rules.brackets.length === 0) throw new Error('The IRPF rules must contain at least one tax bracket.');
  if (!Number.isInteger(rules.simplifiedDeductionRateBps) || rules.simplifiedDeductionRateBps < 0 || rules.simplifiedDeductionRateBps > 10000) throw new Error('Invalid simplified deduction rate.');
  if (toCents(rules.simplifiedDeductionCapCents, 'simplifiedDeductionCapCents') < 0n) throw new Error('Simplified deduction cap cannot be negative.');
  if (rules.legalDeductionCapCents != null && toCents(rules.legalDeductionCapCents, 'legalDeductionCapCents') < 0n) throw new Error('Legal deduction cap cannot be negative.');
  if (rules.annualExemptionCents != null && toCents(rules.annualExemptionCents, 'annualExemptionCents') < 0n) throw new Error('Annual exemption cannot be negative.');
  if (!rules.brackets.some((bracket) => bracket.rateBps > 0)) throw new Error('At least one IRPF bracket must have a non-zero tax rate.');
  let previous: bigint | null = null;
  for (const [index, bracket] of rules.brackets.entries()) {
    if (!Number.isInteger(bracket.rateBps) || bracket.rateBps < 0 || bracket.rateBps > 10000) throw new Error(`Invalid rate in bracket ${index + 1}.`);
    if (toCents(bracket.deductionCents, 'bracket.deductionCents') < 0n) throw new Error(`Invalid deduction in bracket ${index + 1}.`);
    const limit = bracket.upToCents == null ? null : toCents(bracket.upToCents, 'bracket.upToCents');
    if (limit != null && previous != null && limit <= previous) throw new Error('IRPF brackets must be sorted in strictly increasing order.');
    if (limit != null && previous == null && index > 0) throw new Error('An unlimited bracket can only be the final bracket.');
    if (limit == null && index !== rules.brackets.length - 1) throw new Error('The unlimited bracket must be the final bracket.');
    previous = limit;
  }
  if (rules.brackets[rules.brackets.length - 1]?.upToCents != null) throw new Error('The final IRPF bracket must have upToCents=null to cover all taxable bases.');
}

export function calculateIrpf(items: IrpfItemInput[], rules: IrpfRules, method: 'auto' | 'legal' | 'simplified' = 'auto'): IrpfCalculation {
  validateIrpfRules(rules);
  let taxableIncome = 0n;
  let legalDeductions = 0n;
  let taxPaid = 0n;
  for (const item of items) {
    const amount = toCents(item.amountCents);
    if (amount < 0n) throw new Error('IRPF item amounts cannot be negative.');
    if (item.itemType === 'income') {
      if (item.taxable) taxableIncome += amount;
      taxPaid += toCents(item.taxWithheldCents ?? 0);
    }
    if (item.itemType === 'deduction' && item.deductible) legalDeductions += amount;
    if (item.itemType === 'tax_paid') taxPaid += amount;
  }
  if (rules.legalDeductionCapCents != null) legalDeductions = minBigInt(legalDeductions, toCents(rules.legalDeductionCapCents));
  const simplifiedRaw = (taxableIncome * BigInt(rules.simplifiedDeductionRateBps)) / 10000n;
  const simplified = minBigInt(simplifiedRaw, toCents(rules.simplifiedDeductionCapCents));
  let chosenMethod: 'legal' | 'simplified';
  if (method === 'legal') chosenMethod = 'legal';
  else if (method === 'simplified') chosenMethod = 'simplified';
  else chosenMethod = taxForBase(maxBigInt(0n, taxableIncome - legalDeductions), rules) <= taxForBase(maxBigInt(0n, taxableIncome - simplified), rules) ? 'legal' : 'simplified';
  const selectedDeduction = chosenMethod === 'legal' ? legalDeductions : simplified;
  const base = maxBigInt(0n, taxableIncome - selectedDeduction);
  const tax = taxForBase(base, rules);
  const balance = tax - taxPaid;
  return {
    engineCode: 'ORBE-IRPF-1',
    taxableIncomeCents: taxableIncome.toString(),
    legalDeductionsCents: legalDeductions.toString(),
    simplifiedDeductionCents: simplified.toString(),
    selectedDeductionCents: selectedDeduction.toString(),
    deductionMethod: chosenMethod,
    taxableBaseCents: base.toString(),
    taxBeforeCreditsCents: tax.toString(),
    taxPaidCents: taxPaid.toString(),
    taxDueCents: maxBigInt(0n, balance).toString(),
    refundCents: maxBigInt(0n, -balance).toString(),
    ruleVersionRequired: true,
    requiresTechnicalReview: true,
    requiresDeclarantApproval: true,
    limitations: ['Base deterministica parametrizada; nao substitui a validacao integral da declaracao oficial.', 'Ganhos de capital, atividade rural, rendimentos no exterior, regimes especiais, isencoes e demais tratamentos especificos exigem tratamento profissional adicional.', 'A transmissao oficial e o recibo devem ser obtidos fora da ORBE e registrados no dossie.']
  };
}

function taxForBase(base: bigint, rules: IrpfRules): bigint {
  if (rules.annualExemptionCents != null && base <= toCents(rules.annualExemptionCents)) return 0n;
  const bracket = rules.brackets.find((item) => item.upToCents == null || base <= toCents(item.upToCents)) ?? rules.brackets[rules.brackets.length - 1];
  if (!bracket) throw new Error('No applicable IRPF bracket was found.');
  const gross = (base * BigInt(bracket.rateBps)) / 10000n;
  return maxBigInt(0n, gross - toCents(bracket.deductionCents));
}

export function buildCashProjection(input: {
  startDate: string;
  days: number;
  openingCashCents: string | number | bigint;
  receivables: CashFlowItem[];
  payables: CashFlowItem[];
}): { days: CashProjectionDay[]; totalReceiptsCents: string; totalPaymentsCents: string; closingBalanceCents: string; minimumBalanceCents: string; alertNegativeBalance: boolean } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new Error('startDate must use YYYY-MM-DD.');
  assertCalendarDate(input.startDate);
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 365) throw new Error('Forecast horizon must be between 1 and 365 days.');
  const start = new Date(`${input.startDate}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) throw new Error('Invalid forecast start date.');
  const opening = toCents(input.openingCashCents, 'openingCashCents');
  const receipts = groupByDate(input.receivables, input.startDate);
  const payments = groupByDate(input.payables, input.startDate);
  let balance = opening;
  let totalReceipts = 0n;
  let totalPayments = 0n;
  let minimum = opening;
  const rows: CashProjectionDay[] = [];
  for (let offset = 0; offset < input.days; offset += 1) {
    const date = new Date(start.getTime() + offset * 86400000).toISOString().slice(0, 10);
    const dayReceipts = receipts.get(date) ?? 0n;
    const dayPayments = payments.get(date) ?? 0n;
    totalReceipts += dayReceipts;
    totalPayments += dayPayments;
    balance += dayReceipts - dayPayments;
    if (balance < minimum) minimum = balance;
    rows.push({ date, receiptsCents: dayReceipts.toString(), paymentsCents: dayPayments.toString(), closingBalanceCents: balance.toString() });
  }
  return { days: rows, totalReceiptsCents: totalReceipts.toString(), totalPaymentsCents: totalPayments.toString(), closingBalanceCents: balance.toString(), minimumBalanceCents: minimum.toString(), alertNegativeBalance: minimum < 0n };
}

function groupByDate(items: CashFlowItem[], startDate: string): Map<string, bigint> {
  const result = new Map<string, bigint>();
  for (const item of items) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)) continue;
    const date = item.dueDate < startDate ? startDate : item.dueDate;
    result.set(date, (result.get(date) ?? 0n) + toCents(item.amountCents));
  }
  return result;
}

export type ImportedBankTransaction = { externalId: string; postedAt: string; description: string; amountCents: string; direction: 'credit' | 'debit'; importHash: string };

export function parseOfx(content: string): ImportedBankTransaction[] {
  if (typeof content !== 'string' || content.length < 20 || content.length > 20_000_000) throw new Error('OFX content is empty or exceeds 20 MB.');
  const blocks = content.match(/<STMTTRN\b[^>]*>[\s\S]*?(?:<\/STMTTRN>|(?=<STMTTRN\b)|$)/gi) ?? [];
  if (!blocks.length) throw new Error('No STMTTRN transactions were found in the OFX file.');
  return blocks.map((block, index) => {
    const amountText = readOfxTag(block, 'TRNAMT');
    const dateText = readOfxTag(block, 'DTPOSTED');
    const externalId = readOfxTag(block, 'FITID') || `OFX-${index + 1}-${hashJson(block).slice(0, 12)}`;
    const description = [readOfxTag(block, 'NAME'), readOfxTag(block, 'MEMO')].filter(Boolean).join(' - ') || 'Movimentação bancária';
    if (!amountText || !dateText) throw new Error(`OFX transaction ${index + 1} is missing TRNAMT or DTPOSTED.`);
    const amount = decimalToCents(amountText);
    if (amount === 0n) throw new Error(`OFX transaction ${index + 1} has a zero amount.`);
    const postedAt = `${dateText.slice(0, 4)}-${dateText.slice(4, 6)}-${dateText.slice(6, 8)}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(postedAt)) throw new Error(`OFX transaction ${index + 1} has an invalid date.`);
    assertCalendarDate(postedAt);
    const direction: ImportedBankTransaction['direction'] = amount > 0n ? 'credit' : 'debit';
    const amountCents = (amount > 0n ? amount : -amount).toString();
    const base = { externalId, postedAt, description: description.slice(0, 500), amountCents, direction };
    return { ...base, importHash: hashJson(base) };
  });
}

export function parseCsv(content: string, delimiter?: ',' | ';'): ImportedBankTransaction[] {
  if (typeof content !== 'string' || content.length < 5 || content.length > 20_000_000) throw new Error('CSV content is empty or exceeds 20 MB.');
  const firstLine = content.split(/\r?\n/, 1)[0] ?? '';
  const sep = delimiter ?? (firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows = parseCsvRows(content, sep);
  if (rows.length < 2) throw new Error('CSV must contain a header and at least one transaction.');
  const headers = rows[0]!.map((x) => x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]/g, ''));
  const index = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const dateIndex = index('date', 'data', 'postedat', 'datamovimento');
  const descIndex = index('description', 'descricao', 'historico', 'memo');
  const amountIndex = index('amount', 'valor', 'valortransacao');
  const idIndex = index('id', 'fitid', 'externalid', 'documento');
  const typeIndex = index('type', 'tipo', 'direction', 'natureza');
  if (dateIndex < 0 || descIndex < 0 || amountIndex < 0) throw new Error('CSV headers must include date/data, description/descricao and amount/valor.');
  return rows.slice(1).filter((row) => row.some((x) => x.trim() !== '')).map((row, i) => {
    const rawDate = row[dateIndex]?.trim() ?? '';
    const postedAt = normalizeDate(rawDate);
    const amount = decimalToCents(row[amountIndex] ?? '');
    if (amount === 0n) throw new Error(`CSV row ${i + 2} has a zero amount.`);
    const rawType = (typeIndex >= 0 ? row[typeIndex] : '')?.trim().toLowerCase() ?? '';
    const explicitCredit = ['credit', 'credito', 'crédito', 'c'].includes(rawType);
    const explicitDebit = ['debit', 'debito', 'débito', 'd'].includes(rawType);
    const direction: ImportedBankTransaction['direction'] = amount < 0n || explicitDebit ? 'debit' : explicitCredit || amount > 0n ? 'credit' : 'debit';
    const absAmount = amount < 0n ? -amount : amount;
    const description = (row[descIndex] ?? 'Movimentação bancária').trim().slice(0, 500);
    const externalId = (idIndex >= 0 ? row[idIndex] : '')?.trim() || `CSV-${i + 1}-${hashJson({ postedAt, description, amount: absAmount.toString(), direction }).slice(0, 12)}`;
    const base = { externalId, postedAt, description, amountCents: absAmount.toString(), direction };
    return { ...base, importHash: hashJson(base) };
  });
}

function parseCsvRows(input: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(field); field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error('CSV contains an unterminated quoted field.');
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

function assertCalendarDate(value: string): void {
  const year = Number(value.slice(0, 4)), month = Number(value.slice(5, 7)), day = Number(value.slice(8));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error(`Invalid calendar date: ${value}`);
}

function readOfxTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
  return match?.[1]?.trim() ?? '';
}

function normalizeDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) { assertCalendarDate(raw); return raw; }
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) { const parts = raw.split('/'); const day = parts[0] ?? ''; const month = parts[1] ?? ''; const year = parts[2] ?? ''; const iso = `${year}-${month}-${day}`; assertCalendarDate(iso); return iso; }
  if (/^\d{8}$/.test(raw)) { const iso = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`; assertCalendarDate(iso); return iso; }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid bank transaction date: ${raw}`);
  return parsed.toISOString().slice(0, 10);
}

export function validateEngagementTransition(from: string, to: string): void {
  const transitions: Record<string, string[]> = {
    draft: ['scoped', 'cancelled'],
    scoped: ['awaiting_documents', 'in_progress', 'cancelled'],
    awaiting_documents: ['in_progress', 'cancelled'],
    in_progress: ['in_review', 'cancelled'],
    in_review: ['in_progress', 'awaiting_approval'],
    awaiting_approval: ['in_review', 'delivered'],
    delivered: ['closed'],
    closed: [],
    cancelled: []
  };
  if (!(transitions[from] ?? []).includes(to)) throw new Error(`Invalid engagement transition: ${from} -> ${to}.`);
}

function minBigInt(a: bigint, b: bigint): bigint { return a < b ? a : b; }
function maxBigInt(a: bigint, b: bigint): bigint { return a > b ? a : b; }
