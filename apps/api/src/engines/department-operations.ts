import { documentItems } from './fiscal/document-review.js';
import { assertValidCompetence, isRealIsoDate, toBigIntCents, asCents } from './money.js';

export type FiscalDocumentInput = {
  sourceDocumentId: string;
  documentType: 'NFE' | 'NFCE' | 'NFSE' | 'CTE' | 'CFE' | 'OTHER';
  documentKey: string;
  documentNumber?: string;
  series?: string;
  issuedAt: string;
  competence: string;
  issuerCnpj?: string;
  recipientCnpj?: string;
  grossAmountCents: string | number;
  taxAmountCents?: string | number;
  contentHash: string;
  normalizedPayload?: Record<string, unknown>;
};

export function validateFiscalDocumentBatch(competence: string, documents: FiscalDocumentInput[]) {
  assertValidCompetence(competence);
  if (!Array.isArray(documents) || documents.length === 0 || documents.length > 5000) {
    throw new Error('A fiscal batch must contain between 1 and 5000 documents.');
  }
  const keys = new Set<string>();
  const hashes = new Set<string>();
  return documents.map((doc, index) => {
    if (!doc.sourceDocumentId || !doc.documentKey || doc.documentKey.length < 8 || doc.documentKey.length > 160) {
      throw new Error(`Document ${index + 1} requires a sourceDocumentId and a documentKey between 8 and 160 characters.`);
    }
    if (!['NFE', 'NFCE', 'NFSE', 'CTE', 'CFE', 'OTHER'].includes(doc.documentType)) throw new Error(`Document ${index + 1} has an unsupported documentType.`);
    if (!isRealIsoDate(doc.issuedAt)) throw new Error(`Document ${index + 1} issuedAt must be a real YYYY-MM-DD date.`);
    assertValidCompetence(doc.competence);
    if (doc.competence !== competence) throw new Error(`Document ${index + 1} competence does not match the batch competence.`);
    if (!/^[a-f0-9]{64}$/i.test(doc.contentHash)) throw new Error(`Document ${index + 1} requires a SHA-256 contentHash.`);
    const gross = toBigIntCents(doc.grossAmountCents, `documents[${index}].grossAmountCents`);
    const tax = toBigIntCents(doc.taxAmountCents ?? '0', `documents[${index}].taxAmountCents`);
    if (gross < 0n || tax < 0n) throw new Error(`Document ${index + 1} amounts cannot be negative.`);
    if (keys.has(doc.documentKey)) throw new Error(`Duplicate documentKey ${doc.documentKey} in the submitted batch.`);
    if (hashes.has(doc.contentHash.toLowerCase())) throw new Error(`Duplicate contentHash ${doc.contentHash} in the submitted batch.`);
    keys.add(doc.documentKey); hashes.add(doc.contentHash.toLowerCase());
    if (doc.normalizedPayload !== undefined && (!doc.normalizedPayload || typeof doc.normalizedPayload !== 'object' || Array.isArray(doc.normalizedPayload))) {
      throw new Error(`Document ${index + 1} normalizedPayload must be an object.`);
    }
    if(doc.normalizedPayload?.items!==undefined){
      const raw=doc.normalizedPayload.items;
      if(!Array.isArray(raw)||raw.length>10000||!raw.length)throw new Error('Informe de 1 a 10000 itens por documento.');
      const rows=documentItems(doc.normalizedPayload,asCents(gross));
      if(!rows.balanced)throw new Error('A soma dos itens diverge do valor bruto do documento.');
      for(const row of raw){
        for(const field of ['taxableBaseCents','icmsCents','ipiCents','pisCents','cofinsCents','issCents','issWithheldCents','openingStockMilli','quantityMilli','icmsBaseCents','ipiBaseCents','pisBaseCents','cofinsBaseCents','issBaseCents',
          'reformBaseCents','isBaseCents','ibsCents','cbsCents','isCents','ibsSimplesCents','cbsSimplesCents','icmsSimplesCents','icmsStCents','icmsStBaseCents','icmsDifalCents','icmsFcpCents']){
          if(row[field]!=null&&(!/^\d{1,20}$/.test(String(row[field]))||(typeof row[field]==='number'&&!Number.isSafeInteger(row[field]))))
            throw new Error('Confira valores e quantidades do item fiscal.');
        }
      }
    }
    return { ...doc, grossAmountCents: asCents(gross), taxAmountCents: asCents(tax), contentHash: doc.contentHash.toLowerCase() };
  });
}

const CORPORATE_TRANSITIONS: Record<string, string[]> = {
  intake: ['pending_documents', 'ready_review', 'cancelled'],
  pending_documents: ['ready_review', 'cancelled'],
  ready_review: ['protocolled', 'rejected', 'cancelled'],
  protocolled: ['under_analysis', 'requirement', 'approved', 'rejected'],
  under_analysis: ['requirement', 'approved', 'rejected'],
  requirement: ['under_analysis', 'approved', 'rejected'],
  approved: ['closed'],
  rejected: ['closed'],
  closed: [],
  cancelled: []
};

export function validateCorporateTransition(current: string, next: string, externalProtocol?: string) {
  if (!CORPORATE_TRANSITIONS[current]?.includes(next)) throw new Error(`Invalid corporate case transition ${current} -> ${next}.`);
  if (next === 'protocolled' && !externalProtocol?.trim()) throw new Error('An external protocol number is required before marking a case as protocolled.');
  return true;
}

export function buildFiscalJournalLines(input: { amountCents: string | number; debitAccountCode: string; creditAccountCode: string }) {
  const amount = toBigIntCents(input.amountCents, 'amountCents');
  if (amount <= 0n) throw new Error('Fiscal source posting amount must be positive.');
  if (!input.debitAccountCode?.trim() || !input.creditAccountCode?.trim() || input.debitAccountCode === input.creditAccountCode) throw new Error('Fiscal posting requires two distinct account codes.');
  return [
    { accountCode: input.debitAccountCode, description: 'Tributo apurado — despesa/ativo', debitCents: asCents(amount), creditCents: '0' },
    { accountCode: input.creditAccountCode, description: 'Tributo apurado — obrigação', debitCents: '0', creditCents: asCents(amount) }
  ];
}

export function buildDepreciationJournalLines(input: { amountCents: string | number; expenseAccountCode: string; accumulatedDepreciationAccountCode: string }) {
  const amount = toBigIntCents(input.amountCents, 'amountCents');
  if (amount <= 0n) throw new Error('Depreciation amount must be positive.');
  if (!input.expenseAccountCode?.trim() || !input.accumulatedDepreciationAccountCode?.trim() || input.expenseAccountCode === input.accumulatedDepreciationAccountCode) throw new Error('Depreciation requires two distinct account codes.');
  return [
    { accountCode: input.expenseAccountCode, description: 'Depreciação — despesa do período', debitCents: asCents(amount), creditCents: '0' },
    { accountCode: input.accumulatedDepreciationAccountCode, description: 'Depreciação — depreciação acumulada', debitCents: '0', creditCents: asCents(amount) }
  ];
}

export function buildPayrollJournalLines(input: {
  advanceAccount?:string; advanceGrantedCents?:string; advanceSettledCents?:string;
  grossCents: string | number; deductionsCents: string | number; netCents: string | number; employerChargesCents: string | number;
  salaryExpenseAccount: string; employerChargeExpenseAccount: string; netPayableAccount: string; deductionsPayableAccount: string; employerChargesPayableAccount: string;
}) {
  const gross = toBigIntCents(input.grossCents), deductions = toBigIntCents(input.deductionsCents), net = toBigIntCents(input.netCents), charges = toBigIntCents(input.employerChargesCents);
  if ([gross, deductions, net, charges].some(x => x < 0n) || gross !== deductions + net) throw new Error('Payroll source totals are invalid or do not reconcile: gross must equal net plus deductions.');
  const granted=toBigIntCents(input.advanceGrantedCents??0);
  const settled=toBigIntCents(input.advanceSettledCents??0);
  if(granted<0n||settled<0n||granted>gross||settled>deductions)throw new Error('Adiantamentos incompatíveis com os totais da folha.');
  if((granted||settled)&&!input.advanceAccount?.trim())throw new Error('Informe a conta de adiantamentos.');
  const codes = [input.salaryExpenseAccount, input.employerChargeExpenseAccount, input.netPayableAccount, input.deductionsPayableAccount, input.employerChargesPayableAccount];
  if (codes.some(x => !x?.trim())) throw new Error('All payroll posting account mappings are required.');
  const lines = [
    { accountCode: input.salaryExpenseAccount, description: 'Folha — remuneração bruta', debitCents: asCents(gross-granted), creditCents: '0' },
    { accountCode:input.advanceAccount??'', description:'Adiantamento concedido',debitCents:asCents(granted),creditCents:'0' },
    { accountCode:input.advanceAccount??'', description:'Baixa de adiantamento',debitCents:'0',creditCents:asCents(settled) },
    { accountCode: input.employerChargeExpenseAccount, description: 'Folha — encargos patronais', debitCents: asCents(charges), creditCents: '0' },
    { accountCode: input.netPayableAccount, description: 'Folha — líquido a pagar', debitCents: '0', creditCents: asCents(net) },
    { accountCode: input.deductionsPayableAccount, description: 'Folha — descontos e retenções', debitCents: '0', creditCents: asCents(deductions-settled) },
    { accountCode: input.employerChargesPayableAccount, description: 'Folha — encargos patronais a recolher', debitCents: '0', creditCents: asCents(charges) }
  ];
  return lines.filter(x => BigInt(x.debitCents) !== 0n || BigInt(x.creditCents) !== 0n);
}

export function validateTimeEntry(input: { workDate: string; rubricCode: string; quantityMilli: number; unitRateCents?: string | number | null }) {
  if (!isRealIsoDate(input.workDate)) throw new Error('workDate must be a real YYYY-MM-DD date.');
  if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(input.rubricCode)) throw new Error('rubricCode must be 2-40 uppercase letters, digits, dots, underscores or hyphens.');
  if (!Number.isSafeInteger(input.quantityMilli) || input.quantityMilli < 0) throw new Error('quantityMilli must be a non-negative integer in thousandths.');
  if (input.unitRateCents !== undefined && input.unitRateCents !== null && toBigIntCents(input.unitRateCents) < 0n) throw new Error('unitRateCents cannot be negative.');
  return true;
}


export interface CollectiveAgreementInput {
  agreementCode: string;
  instrumentType: 'CCT' | 'ACT' | 'POLICY';
  unionName: string;
  categoryCode: string;
  registrationNumber?: string;
  validFrom: string;
  validTo: string;
  baseDate: string;
  sourceDocumentId?: string;
  rules: {
    generalAdjustmentBps?: number;
    minimumSalaryCents?: string | number;
    progressionMode?: 'CUMULATIVE' | 'HIGHEST_THRESHOLD';
    progressions?: Array<{ code: string; minimumServiceMonths: number; adjustmentBps: number }>;
    additionalRubrics?: Array<{ overtimeBase?: boolean; reflections?:Record<'VACATION'|'THIRTEENTH'|'TERMINATION',boolean>; code: string; description: string; rateBps: number; minimumServiceMonths?: number; repeatEveryMonths?: number; maximumOccurrences?: number; nature: 'EARNING' | 'DEDUCTION' | 'EMPLOYER_CHARGE'; incidences: { socialSecurity: boolean; incomeTax: boolean; fgts: boolean } }>;
  };
}

export function validateCollectiveAgreement(input: CollectiveAgreementInput) {
  if (!/^[A-Z0-9][A-Z0-9._-]{1,59}$/.test(input.agreementCode)) throw new Error('agreementCode must contain 2-60 uppercase letters, digits, dots, underscores or hyphens.');
  if (!['CCT', 'ACT', 'POLICY'].includes(input.instrumentType)) throw new Error('Unsupported collective instrument type.');
  if (!input.unionName?.trim() || !input.categoryCode?.trim()) throw new Error('Union name and category code are required.');
  if (!isRealIsoDate(input.validFrom) || !isRealIsoDate(input.validTo) || !isRealIsoDate(input.baseDate)) throw new Error('Collective agreement dates must be real YYYY-MM-DD dates.');
  if (input.validTo < input.validFrom || input.baseDate < input.validFrom || input.baseDate > input.validTo) throw new Error('Collective agreement validity and base date are inconsistent.');
  const rules = input.rules ?? {};
  const rate = rules.generalAdjustmentBps ?? 0;
  if (!Number.isSafeInteger(rate) || rate < 0 || rate > 100000) throw new Error('generalAdjustmentBps must be between 0 and 100000.');
  if (rules.minimumSalaryCents !== undefined && toBigIntCents(rules.minimumSalaryCents) < 0n) throw new Error('minimumSalaryCents cannot be negative.');
  if (rules.progressionMode !== undefined && !['CUMULATIVE','HIGHEST_THRESHOLD'].includes(rules.progressionMode)) throw new Error('Invalid progression mode.');
  const progressions = rules.progressions ?? [];
  const codes = new Set<string>();
  let previousMonths = -1;
  for (const progression of progressions) {
    if (!progression.code || codes.has(progression.code)) throw new Error('Progression codes must be non-empty and unique.');
    if (!Number.isSafeInteger(progression.minimumServiceMonths) || progression.minimumServiceMonths < 0 || progression.minimumServiceMonths <= previousMonths) throw new Error('Progression service thresholds must be non-negative and strictly increasing.');
    if (!Number.isSafeInteger(progression.adjustmentBps) || progression.adjustmentBps < 0 || progression.adjustmentBps > 100000) throw new Error('Progression adjustmentBps must be between 0 and 100000.');
    codes.add(progression.code); previousMonths = progression.minimumServiceMonths;
  }
  const rubricCodes = new Set<string>();
  for (const rubric of rules.additionalRubrics ?? []) {
    if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(rubric.code) || rubricCodes.has(rubric.code)) throw new Error('Additional rubric codes must be valid and unique.');
    if (!rubric.description?.trim() || !Number.isSafeInteger(rubric.rateBps) || rubric.rateBps < 0 || rubric.rateBps > 100000) throw new Error(`Additional rubric ${rubric.code} is invalid.`);
    if (!['EARNING', 'DEDUCTION', 'EMPLOYER_CHARGE'].includes(rubric.nature)) throw new Error(`Additional rubric ${rubric.code} has an unsupported nature.`);
    if (!rubric.incidences || typeof rubric.incidences.socialSecurity !== 'boolean' || typeof rubric.incidences.incomeTax !== 'boolean' || typeof rubric.incidences.fgts !== 'boolean') throw new Error(`Additional rubric ${rubric.code} requires explicit socialSecurity, incomeTax and fgts incidences.`);
    for (const n of [rubric.minimumServiceMonths, rubric.repeatEveryMonths, rubric.maximumOccurrences]) {
      if (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) throw new Error('Invalid seniority parameters.');
    }
    if (rubric.overtimeBase !== undefined && (typeof rubric.overtimeBase !== 'boolean' || (rubric.overtimeBase && rubric.nature !== 'EARNING')))
      throw new Error('Somente proventos integram a base das horas extras.');
    if (rubric.repeatEveryMonths && !rubric.minimumServiceMonths) throw new Error('A recurring bonus needs an initial service threshold.');
    if(rubric.reflections!==undefined) {
      const flags=rubric.reflections;
      if(!flags || [flags.VACATION,flags.THIRTEENTH,flags.TERMINATION].some(v=>typeof v!=='boolean'))
        throw new Error('Informe como o adicional reflete nas três verbas.');
      if(rubric.nature!=='EARNING' && Object.values(flags).some(Boolean))throw new Error('Somente proventos integram a remuneração.');
    }
    rubricCodes.add(rubric.code);
  }
  return { ...input, agreementCode: input.agreementCode.toUpperCase(), unionName: input.unionName.trim(), categoryCode: input.categoryCode.trim().toUpperCase(), rules: { ...rules, generalAdjustmentBps: rate, progressions, additionalRubrics: rules.additionalRubrics ?? [] } };
}

export function calculateCollectiveSalary(input: { currentSalaryCents: string | number; admissionDate: string; effectiveDate: string; rules: CollectiveAgreementInput['rules'] }) {
  if (!isRealIsoDate(input.admissionDate) || !isRealIsoDate(input.effectiveDate) || input.effectiveDate < input.admissionDate) throw new Error('Admission and effective dates must be valid and in chronological order.');
  const salary = toBigIntCents(input.currentSalaryCents); if (salary < 0n) throw new Error('Current salary cannot be negative.');
  const from = new Date(`${input.admissionDate}T00:00:00Z`); const to = new Date(`${input.effectiveDate}T00:00:00Z`);
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  let totalBps = input.rules.generalAdjustmentBps ?? 0;
  const appliedProgressions: string[] = [];
  for (const progression of input.rules.progressions ?? []) {
    if (months >= progression.minimumServiceMonths) {
      if (input.rules.progressionMode === 'HIGHEST_THRESHOLD') {
        totalBps = input.rules.generalAdjustmentBps ?? 0;
        appliedProgressions.length = 0;
      }
      totalBps += progression.adjustmentBps;
      appliedProgressions.push(progression.code);
    }
  }
  if (!Number.isSafeInteger(totalBps) || totalBps < 0 || totalBps > 100000) throw new Error('Combined collective salary adjustment cannot exceed 100000 basis points.');
  const adjusted = (salary * BigInt(10000 + totalBps) + 5000n) / 10000n;
  const minimum = toBigIntCents(input.rules.minimumSalaryCents ?? '0');
  const result = adjusted < minimum ? minimum : adjusted;
  return { currentSalaryCents: salary.toString(), newSalaryCents: result.toString(), adjustmentBps: totalBps, serviceMonths: Math.max(0, months), appliedProgressions, minimumSalaryApplied: result === minimum && minimum > adjusted };
}
