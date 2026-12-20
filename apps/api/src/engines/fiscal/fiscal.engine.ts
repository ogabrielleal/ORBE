import { assertNonNegative, asCents, mulBps, progressiveTax, toBigIntCents, type Cents, assertValidCompetence } from '../money.js';

export type FiscalMethod = 'PERCENTAGE' | 'SIMPLES_PROGRESSIVE' | 'PRESUMPTIVE' | 'MVA_ST' | 'DIFAL' | 'ANTICIPATION_PARTIAL' | 'ANTICIPATION_TOTAL' | 'WITHHOLDING' | 'CREDIT';
export interface FiscalRule {
  code: string; method: FiscalMethod; description?: string;
  rateBps?: number; presumptionRateBps?: number; additionalRateBps?: number; additionalThresholdCents?: Cents;
  mvaBps?: number; internalRateBps?: number; interstateRateBps?: number; ownOperationRateBps?: number; fcpRateBps?: number;
  bands?: Array<{ upToCents: Cents | null; rateBps: number; deductionCents?: Cents }>;
  baseMode?: 'GROSS' | 'MVA_ADJUSTED';
  destinationShareBps?: number; balanceTreatment?: 'LIABILITY' | 'CREDIT';
}
export interface FiscalItemInput { lineId: string; ruleCode: string; amountCents: Cents; rbt12Cents?: Cents; metadata?: Record<string, unknown> }
export interface FiscalRulePack { schemaVersion: 1; currency: 'BRL'; rules: FiscalRule[] }
export interface FiscalInput { competence: string; regimeCode: string; jurisdiction: { type: 'FEDERAL'|'STATE'|'MUNICIPAL'; code: string }; items: FiscalItemInput[] }
export interface FiscalLineResult { lineId: string; ruleCode: string; method: FiscalMethod; balanceTreatment: 'LIABILITY' | 'CREDIT'; baseCents: string; taxCents: string; components: Record<string,string|number>; formula: string }

function requiredRate(value: number | undefined, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 100_000) throw new Error(`Approved rule is missing a valid ${field}.`);
  return value as number;
}

function calculateItem(item: FiscalItemInput, rule: FiscalRule): FiscalLineResult {
  const amount = toBigIntCents(item.amountCents, 'amountCents');
  assertNonNegative(amount, 'amountCents');
  let base = amount; let tax = 0n; const components: Record<string,string|number> = {};
  switch (rule.method) {
    case 'PERCENTAGE':
    case 'WITHHOLDING':
    case 'CREDIT': {
      const rate = requiredRate(rule.rateBps, 'rateBps');
      if (rule.method === 'WITHHOLDING' && !['LIABILITY','CREDIT'].includes(String(rule.balanceTreatment))) throw new Error('WITHHOLDING rules must explicitly declare balanceTreatment as LIABILITY or CREDIT.');
      tax = mulBps(base, rate); components.rateBps = rate; components.baseCents = asCents(base);
      if (rule.method === 'WITHHOLDING') components.balanceTreatment = rule.balanceTreatment!;
      break;
    }
    case 'SIMPLES_PROGRESSIVE': {
      if (!item.rbt12Cents || !rule.bands?.length) throw new Error('SIMPLES_PROGRESSIVE requires rbt12Cents and approved progressive bands.');
      const rbt12 = toBigIntCents(item.rbt12Cents, 'rbt12Cents'); assertNonNegative(rbt12, 'rbt12Cents');
      if (rbt12 === 0n) throw new Error('RBT12 cannot be zero for progressive effective-rate calculation.');
      const band = progressiveTax(rbt12, rule.bands);
      const numerator = BigInt(band.rateBps) * rbt12 - band.deduction * 10_000n;
      if (numerator < 0n) throw new Error('Effective rate cannot be negative; review the approved rule band.');
      tax = numerator === 0n ? 0n : (base * numerator + (rbt12 * 10_000n) / 2n) / (rbt12 * 10_000n);
      components.rbt12Cents = asCents(rbt12); components.nominalRateBps = band.rateBps;
      components.deductionCents = asCents(band.deduction); components.effectiveRateNumerator = numerator.toString();
      break;
    }
    case 'PRESUMPTIVE': {
      const presumption = requiredRate(rule.presumptionRateBps, 'presumptionRateBps');
      const rate = requiredRate(rule.rateBps, 'rateBps');
      base = mulBps(amount, presumption); tax = mulBps(base, rate);
      const threshold = rule.additionalThresholdCents === undefined ? null : toBigIntCents(rule.additionalThresholdCents);
      if (threshold !== null && rule.additionalRateBps !== undefined && base > threshold) {
        const additionalBase = base - threshold; const additional = mulBps(additionalBase, requiredRate(rule.additionalRateBps, 'additionalRateBps'));
        tax += additional; components.additionalBaseCents = asCents(additionalBase); components.additionalTaxCents = asCents(additional);
      }
      components.grossCents = asCents(amount); components.presumptionRateBps = presumption; components.taxRateBps = rate;
      break;
    }
    case 'MVA_ST': {
      const mva = requiredRate(rule.mvaBps, 'mvaBps'); const internal = requiredRate(rule.internalRateBps, 'internalRateBps');
      const own = requiredRate(rule.ownOperationRateBps, 'ownOperationRateBps');
      base = mulBps(amount, 10_000 + mva); const totalTax = mulBps(base, internal); const ownTax = mulBps(amount, own);
      tax = totalTax - ownTax; if (tax < 0n) tax = 0n;
      components.grossCents = asCents(amount); components.mvaBps = mva; components.internalRateBps = internal;
      components.totalTaxCents = asCents(totalTax); components.ownOperationTaxCents = asCents(ownTax);
      break;
    }
    case 'DIFAL':
    case 'ANTICIPATION_PARTIAL':
    case 'ANTICIPATION_TOTAL': {
      const internal = requiredRate(rule.internalRateBps, 'internalRateBps');
      const interstate = requiredRate(rule.interstateRateBps, 'interstateRateBps');
      if (internal < interstate) throw new Error('Internal rate cannot be lower than interstate rate in this configured method.');
      const mva = rule.baseMode === 'MVA_ADJUSTED' ? requiredRate(rule.mvaBps, 'mvaBps') : 0;
      base = mva ? mulBps(amount, 10_000 + mva) : amount;
      const internalTax = mulBps(base, internal);
      const interstateBase = rule.method === 'ANTICIPATION_TOTAL' ? amount : base;
      const interstateTax = mulBps(interstateBase, interstate);
      tax = internalTax - interstateTax;
      components.internalTaxCents = asCents(internalTax); components.interstateTaxCents = asCents(interstateTax);
      components.internalRateBps = internal; components.interstateRateBps = interstate;
      if (rule.method === 'DIFAL' && rule.fcpRateBps !== undefined) {
        const fcp = mulBps(base, requiredRate(rule.fcpRateBps, 'fcpRateBps')); tax += fcp; components.fcpCents = asCents(fcp);
      }
      if (rule.destinationShareBps !== undefined) {
        const share = requiredRate(rule.destinationShareBps, 'destinationShareBps');
        const destination = mulBps(tax, share); components.destinationShareCents = asCents(destination); components.originShareCents = asCents(tax-destination);
      }
      components.baseMode = rule.baseMode ?? 'GROSS'; components.mvaBps = mva;
      break;
    }
  }
  const balanceTreatment = rule.method === 'CREDIT' || (rule.method === 'WITHHOLDING' && rule.balanceTreatment === 'CREDIT') ? 'CREDIT' : 'LIABILITY';
  return { lineId:item.lineId,ruleCode:item.ruleCode,method:rule.method,balanceTreatment,baseCents:asCents(base),taxCents:asCents(tax),components,formula:rule.description??rule.method };
}

export function calculateFiscal(input: FiscalInput, pack: FiscalRulePack) {
  assertValidCompetence(input.competence);if(!input.regimeCode||!input.jurisdiction.code)throw new Error('Fiscal regime and jurisdiction are required.');
  if (pack.schemaVersion !== 1 || pack.currency !== 'BRL') throw new Error('Unsupported fiscal rule-pack schema or currency.');
  if (!input.items.length) throw new Error('At least one fiscal item is required.');
  const byCode = new Map(pack.rules.map((rule) => [rule.code,rule]));
  if (byCode.size !== pack.rules.length) throw new Error('Fiscal rule pack contains duplicated rule codes.');
  const lineIds = new Set<string>();
  const lines = input.items.map((item) => { if (!item.lineId || lineIds.has(item.lineId)) throw new Error('Fiscal item lineId values must be non-empty and unique.'); lineIds.add(item.lineId); const rule=byCode.get(item.ruleCode); if(!rule) throw new Error(`No active rule ${item.ruleCode} in the selected version.`); return calculateItem(item,rule); });
  // Tax credits are kept separate from gross tax liabilities. This preserves the legal
  // distinction between tax due and credit balances and avoids persisting negative tax totals.
  const total = lines.filter(line => line.balanceTreatment === 'LIABILITY').reduce((sum,line)=>sum+BigInt(line.taxCents),0n);
  const credits = lines.filter(line => line.balanceTreatment === 'CREDIT').reduce((sum,line)=>sum+BigInt(line.taxCents),0n);
  const net = total - credits;
  return { engineCode:'ORBE-FISCAL-1',competence:input.competence,regimeCode:input.regimeCode,jurisdiction:input.jurisdiction,currency:'BRL',lines,totalTaxCents:asCents(total),totalCreditsCents:asCents(credits),netTaxCents:asCents(net),status:'CALCULATED' as const,requiresTechnicalReview:true };
}
