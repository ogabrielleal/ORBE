import { reformTax, type ReformParameters } from './reform.js';
import { selectRule, validateSelector, type FiscalMatch } from './select-rule.js';
import { composeDas, splitByWeight, type LocalTaxes, type SublimitStatus } from './das-composition.js';
import { checkStatedRate,validateLocalRule,type StateRates,type StatedTax } from './local-taxes.js';
import { appliesTo,purchaseDifal,validateOutside,type PurchaseDifal,type PurchaseDifalConfig } from './simples-outside.js';
import { advanceTax,validateSubstitution,type Advance,type SubstitutionRule,type Withheld } from './substitution.js';
import { assertNonNegative, asCents, mulBps, roundRatio, progressiveTax, toBigIntCents, type Cents, assertValidCompetence } from '../money.js';

export type FiscalMethod = 'PERCENTAGE' | 'SIMPLES_PROGRESSIVE' | 'IBS' | 'CBS' | 'SELECTIVE' | 'ACTUAL_PROFIT' | 'PRESUMPTIVE' | 'MVA_ST' | 'DIFAL' | 'ANTICIPATION_PARTIAL' | 'ANTICIPATION_TOTAL' | 'WITHHOLDING' | 'CREDIT' | 'NO_INCIDENCE';
type Band={upToCents:Cents|null;rateBps:number;deductionCents?:Cents;annex?:string;dasSharesBps?:Record<string,number>;localTaxes?:LocalTaxes};
// Allocate the net line in cents, only when the approved band explicitly supplies its composition.
// Taxes collected outside the DAS (e.g. ICMS under substitution) receive no share.
export function dasBreakdown(amount:bigint,shares:Record<string,number>,excluded:string[]=[]){
  const rows=Object.entries(shares);
  const valid=new Set(['IRPJ','CSLL','COFINS','PIS','CPP','IPI','ICMS','ISS','CBS','IBS',
    // Every other tax of the band, when the rule of the period does not split them.
    'OUTROS']);
  if(amount<0n||!rows.length||rows.some(([code,rate])=>!valid.has(code)||!Number.isInteger(rate)||rate<0||rate>10000)
    ||rows.reduce((sum,[,rate])=>sum+rate,0)!==10000)throw new Error('Revise a partilha da faixa do DAS. O total deve ser 100%.');
  const included=rows.filter(([code])=>!excluded.includes(code));
  return splitByWeight(amount,included.map(([code,rate])=>[code,BigInt(rate)]));
}
export interface FiscalRule extends FiscalMatch, ReformParameters {
  classifications?:unknown;
  taxCode?: string;
  roundingScope?: 'PERIOD'|'BATCH';
  code: string; method: FiscalMethod; description?: string;
  rateBps?: number; presumptionRateBps?: number; additionalRateBps?: number; additionalThresholdCents?: Cents;
  mvaBps?: number; internalRateBps?: number; interstateRateBps?: number; ownOperationRateBps?: number; fcpRateBps?: number;
  factorR?: { thresholdBps:number; belowBands:Band[] };
  excludedShareBps?:number;
  /** Taxes excluded from the DAS. The share comes from `dasSharesBps` of the applicable band. */
  excludedTaxes?:string[];
  /** Simples only: ceiling of the ISS inside the DAS. The other taxes of the band share what exceeds it. */
  issCapBps?:number;
  /** Simples only: accumulated revenue above which the user must say whether ICMS, ISS and IBS still belong to the DAS. */
  sublimitCents?:Cents;
  /** Credit only: use the tax stated in the supplier's invoice. rateBps is the most it can reach. */
  creditSource?:'DOCUMENT';
  /** ICMS, ISS and IPI only: use the tax of the invoice, after checking its rate. rateBps is the most it can reach. */
  taxSource?:'DOCUMENT';
  minimumRateBps?:number;
  stateRates?:StateRates;
  taxRequired?:boolean;
  sublimitStatus?:SublimitStatus;
  purchaseDifal?:PurchaseDifalConfig;
  purchaseAdvance?:SubstitutionRule['purchaseAdvance'];
  saleSubstitution?:SubstitutionRule['saleSubstitution'];
  /** Simples only: accumulated revenue above which the calculation must stop for review. */
  revenueLimitCents?:Cents;
  lossOffsetCapBps?:number;
  higherPresumption?:{revenueLimitCents:Cents;increaseBps:number};
  bands?: Band[];
  baseMode?: 'GROSS' | 'MVA_ADJUSTED';
  destinationShareBps?: number; balanceTreatment?: 'LIABILITY' | 'CREDIT';
}
export interface FiscalItemInput { lineId: string; ruleCode: string; amountCents: Cents; rbt12Cents?: Cents;fs12Cents?:Cents;sublimitStatus?:SublimitStatus;documentTaxCents?:Cents;stated?:StatedTax;excludedTaxes?:string[];exclusionNote?:string;difal?:PurchaseDifal;advance?:Advance;withheld?:Withheld;quantityMilli?:Cents;unit?:string;accountingLossCents?:Cents;additionsCents?:Cents;exclusionsCents?:Cents;lossCarryforwardCents?:Cents; metadata?: Record<string, unknown> }
export interface FiscalRulePack { schemaVersion: 1; currency: 'BRL'; rules: FiscalRule[] }
export interface FiscalInput { competence: string; regimeCode: string; jurisdiction: { type: 'FEDERAL'|'STATE'|'MUNICIPAL'; code: string }; items: FiscalItemInput[] }
export interface FiscalLineResult { lineId: string; ruleCode: string; method: FiscalMethod; balanceTreatment: 'LIABILITY' | 'CREDIT'; baseCents: string; taxCents: string; components: Record<string,string|number>; formula: string }

function requiredRate(value: number | undefined, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 100_000) throw new Error(`Approved rule is missing a valid ${field}.`);
  return value as number;
}

/** An operation that owes nothing and gives no credit for this tax. The approved reason stays in the calculation memory. */
export function validateNoIncidence(rule:FiscalRule){
  if(!rule.taxCode?.trim()||!rule.match?.operation||!rule.description?.trim())
    throw new Error('Regra sem incidência '+rule.code+' exige tributo, natureza da operação e justificativa em description.');
}

/** The buyer in the regular regime gets what the supplier owes inside the DAS, never the full rate. LC 214/2025, art. 47, § 9º. */
export function validateDocumentCredit(rule:FiscalRule){
  if(rule.creditSource===undefined)return;
  if(rule.creditSource!=='DOCUMENT'||rule.method!=='CREDIT'||!rule.taxCode?.trim()||!rule.match?.supplierRegime||rule.roundingScope==='PERIOD')
    throw new Error('Crédito pelo valor da nota na regra '+rule.code+' exige método CREDIT, tributo, regime do fornecedor e arredondamento por documento.');
}

function calculateItem(item: FiscalItemInput, rule: FiscalRule, cumulative:Map<string,bigint>,periodRevenue:bigint): FiscalLineResult {
  const amount = toBigIntCents(item.amountCents, 'amountCents');
  assertNonNegative(amount, 'amountCents');
  let base = amount; let tax = 0n; const components: Record<string,string|number> = {};
  // Consolidated calculations allocate only the change in the rounded group total
  // to this line. Document taxes retain their own rounding per item.
  const allocate=(stage:string,value:bigint,compute:(n:bigint)=>bigint)=>{
    const key=stage+':'+rule.code;
    const before=cumulative.get(key)??0n;
    cumulative.set(key,before+value);
    return compute(before+value)-compute(before);
  };
  if(!appliesTo(rule,item.sublimitStatus))throw new Error('Regra '+rule.code+' incompatível com a situação de ICMS e ISS no DAS.');
  switch (rule.method) {
    case 'IBS':
    case 'CBS':
    case 'SELECTIVE':
      tax=reformTax(rule,item,base,components);
      break;
    case 'PERCENTAGE':
    case 'WITHHOLDING':
    case 'CREDIT': {
      const rate = requiredRate(rule.rateBps, 'rateBps');
      if (rule.method === 'WITHHOLDING' && !['LIABILITY','CREDIT'].includes(String(rule.balanceTreatment))) throw new Error('WITHHOLDING rules must explicitly declare balanceTreatment as LIABILITY or CREDIT.');
      if(rule.taxSource){
        validateLocalRule(rule);
        if(!item.stated||item.documentTaxCents==null||item.documentTaxCents==='')throw new Error('Informe o valor de '+rule.taxCode+' da nota. Este tributo só é apurado pelo lote de documentos.');
        tax=toBigIntCents(item.documentTaxCents,'documentTaxCents');
        assertNonNegative(tax,'documentTaxCents');
        checkStatedRate(rule,base,item.stated,item.metadata);
        components.taxSource='DOCUMENT';components.statedTaxCents=asCents(toBigIntCents(item.stated.totalCents,'totalCents'));
        if(item.stated.note)components.note=item.stated.note;
        if(item.stated.separateCents)components.separateCents=asCents(toBigIntCents(item.stated.separateCents,'separateCents'));
      }else if(rule.creditSource){
        validateDocumentCredit(rule);
        if(item.documentTaxCents==null||item.documentTaxCents==='')throw new Error('Informe o valor de '+rule.taxCode+' do Simples destacado na nota do fornecedor. Sem ele não há crédito a calcular.');
        tax=toBigIntCents(item.documentTaxCents,'documentTaxCents');
        assertNonNegative(tax,'documentTaxCents');
        const most=mulBps(base,rate);
        if(tax>most)throw new Error('Informe o valor correto de '+rule.taxCode+' do Simples. O destacado na nota passa da alíquota do regime regular.');
        components.creditSource='DOCUMENT';components.maximumCreditCents=asCents(most);
      }else tax = rule.roundingScope==='PERIOD' ? allocate('percentage',base,n=>mulBps(n,rate)) : mulBps(base, rate);
      components.rateBps = rate; components.baseCents = asCents(base);
      if (rule.method === 'WITHHOLDING') components.balanceTreatment = rule.balanceTreatment!;
      break;
    }
    case 'NO_INCIDENCE':
      validateNoIncidence(rule);
      components.operationCents=asCents(amount);
      base=0n;
      break;
    case 'SIMPLES_PROGRESSIVE': {
      if (!item.rbt12Cents || !rule.bands?.length) throw new Error('SIMPLES_PROGRESSIVE requires rbt12Cents and approved progressive bands.');
      const rbt12 = toBigIntCents(item.rbt12Cents, 'rbt12Cents'); assertNonNegative(rbt12, 'rbt12Cents');
      if (rbt12 === 0n) throw new Error('RBT12 cannot be zero for progressive effective-rate calculation.');
      if(rule.revenueLimitCents!==undefined&&rbt12>toBigIntCents(rule.revenueLimitCents,'revenueLimitCents'))
        throw new Error('Receita bruta acumulada acima do limite do pacote do Simples Nacional. Revise o enquadramento antes de apurar.');
      let bands=rule.bands;
      if(rule.factorR){
        if(item.fs12Cents===undefined) throw new Error('Informe a FS12 para calcular o fator R.');
        const payroll=toBigIntCents(item.fs12Cents);
        assertNonNegative(payroll,'FS12');
        const threshold=requiredRate(rule.factorR.thresholdBps,'thresholdBps');
        if(threshold>10000)throw new Error('Limite de fator R inválido.');
        const above=payroll*10000n>=rbt12*BigInt(threshold);
        if(!above)bands=rule.factorR.belowBands;
        components.fs12Cents=asCents(payroll);
        components.factorRBracket=above?'AT_OR_ABOVE':'BELOW';
        components.factorRThresholdBps=threshold;
      }
      const band = progressiveTax(rbt12, bands);
      const numerator = BigInt(band.rateBps) * rbt12 - band.deduction * 10_000n;
      if (numerator < 0n) throw new Error('Effective rate cannot be negative; review the approved rule band.');
      const selectedBand=bands[band.bandIndex]!;
      // The sale may have ISS withheld by the customer or ICMS already paid by substitution.
      const settled=item.excludedTaxes?.length&&selectedBand.dasSharesBps?item.excludedTaxes:[];
      const excludedTaxes=[...new Set([...rule.excludedTaxes??[],...settled])];
      if(item.excludedTaxes?.length)components.note=item.exclusionNote+(settled.length?': não entra no DAS':': não descontado, o pacote não tem a partilha do DAS');
      const status=item.sublimitStatus||undefined;
      if(status&&!['WITHIN','EXCEEDED'].includes(status))throw new Error('Informe se a empresa está impedida de recolher ICMS, ISS e IBS no DAS.');
      if(!status&&rule.sublimitCents!==undefined&&rbt12>toBigIntCents(rule.sublimitCents,'sublimitCents'))
        throw new Error('Informe se a empresa está impedida de recolher ICMS, ISS e IBS no DAS. A receita de 12 meses passa do sublimite.');
      if(selectedBand.localTaxes||rule.issCapBps!==undefined||status==='EXCEEDED'||settled.length){
        const shares=selectedBand.dasSharesBps;
        if(!shares||rule.excludedShareBps!==undefined)throw new Error('Informe a partilha da faixa para calcular o DAS por tributo.');
        dasBreakdown(0n,shares);
        const known={...shares,...selectedBand.localTaxes?.sharesBps};
        if(excludedTaxes.some(code=>known[code]===undefined))throw new Error('Informe a partilha da faixa para cada tributo excluído do DAS.');
        const das=composeDas({rbt12,numerator,shares,local:selectedBand.localTaxes,issCapBps:rule.issCapBps,status,excluded:excludedTaxes});
        // Each set of taxes has its own effective rate, so it accumulates apart.
        const group=settled.length?':'+[...settled].sort().join('+'):'';
        tax=allocate('simples'+group,base,n=>roundRatio(n*das.due,das.denominator));
        if(das.outside.length){
          components.excludedTaxes=das.outside.join(', ');
          components.excludedCents=asCents(allocate('excluded'+group,base,n=>roundRatio(n*(das.total-das.due),das.denominator)));
        }
        if(status)components.sublimitStatus=status;
        if(das.capped)components.issCapBps=rule.issCapBps!;
        if(selectedBand.annex)components.annex=selectedBand.annex;
        Object.assign(components,splitByWeight(tax,das.included));
        components.rbt12Cents=asCents(rbt12);components.nominalRateBps=band.rateBps;components.deductionCents=asCents(band.deduction);
        // Same unit as the other bands: basis points times RBT12, before the taxes collected outside.
        components.effectiveRateNumerator=roundRatio(das.total*rbt12*10000n,das.denominator).toString();
        break;
      }
      tax=allocate('simples',base,n=>roundRatio(n*numerator,rbt12*10000n));
      let excludedShare=rule.excludedShareBps;
      if(excludedTaxes.length){
        const shares=selectedBand.dasSharesBps;
        if(excludedShare!==undefined)throw new Error('Use excludedTaxes ou excludedShareBps, nunca ambos.');
        if(!shares||new Set(excludedTaxes).size!==excludedTaxes.length||excludedTaxes.some(code=>shares[code]===undefined))
          throw new Error('Informe a partilha da faixa para cada tributo excluído do DAS.');
        excludedShare=excludedTaxes.reduce((sum,code)=>sum+shares[code]!,0);
        components.excludedTaxes=excludedTaxes.join(', ');
      }
      if(excludedShare!==undefined){
        const share=requiredRate(excludedShare,'excludedShareBps');
        if(share>10000)throw new Error('Participação excluída acima do total.');
        const excluded=allocate('excluded',tax,n=>mulBps(n,share));
        components.excludedCents=asCents(excluded);
        tax-=excluded;
      }
      if(selectedBand.annex)components.annex=selectedBand.annex;
      if(selectedBand.dasSharesBps){
        // A bare percentage does not say which tax was excluded, so a split would be a guess.
        if(rule.excludedShareBps)components.dasBreakdownNote='Partilha não calculada: informe excludedTaxes no pacote.';
        else Object.assign(components,dasBreakdown(tax,selectedBand.dasSharesBps,excludedTaxes));
      }
      components.rbt12Cents = asCents(rbt12); components.nominalRateBps = band.rateBps;
      components.deductionCents = asCents(band.deduction); components.effectiveRateNumerator = numerator.toString();
      break;
    }
    case 'ACTUAL_PROFIT': {
      if(!rule.taxCode)throw new Error('Identifique o tributo do lucro real.');
      const readAdjustment=(field:'accountingLossCents'|'additionsCents'|'exclusionsCents'|'lossCarryforwardCents')=>{
        const value=toBigIntCents(item[field]!,field);
        assertNonNegative(value,field);
        components[field]=asCents(value);
        return value;
      };
      const loss=readAdjustment('accountingLossCents');
      if(loss && amount)throw new Error('Informe lucro ou prejuízo contábil, nunca ambos.');
      const adjusted=amount-loss+readAdjustment('additionsCents')-readAdjustment('exclusionsCents');
      const carried=readAdjustment('lossCarryforwardCents');
      const cap=requiredRate(rule.lossOffsetCapBps,'lossOffsetCapBps');
      if(cap>10000)throw new Error('Limite de compensação acima de 100%.');
      const positive=adjusted>0n?adjusted:0n;
      const ceiling=positive*BigInt(cap)/10000n;
      const offset=carried<ceiling?carried:ceiling;
      base=positive-offset;
      components.adjustedCents=asCents(adjusted);
      components.offsetCents=asCents(offset);
      components.closingLossCents=asCents(carried-offset+positive-adjusted);
      components.rateBps=requiredRate(rule.rateBps,'rateBps');
      tax=mulBps(base,components.rateBps);
      if((rule.additionalThresholdCents===undefined)!==(rule.additionalRateBps===undefined))throw new Error('Informe limite e alíquota do adicional juntos.');
      if(rule.additionalThresholdCents!==undefined){
        const threshold=toBigIntCents(rule.additionalThresholdCents);
        assertNonNegative(threshold,'additionalThresholdCents');
        const extraBase=base>threshold?base-threshold:0n;
        const extra=mulBps(extraBase,requiredRate(rule.additionalRateBps,'additionalRateBps'));
        components.additionalBaseCents=asCents(extraBase);
        components.additionalTaxCents=asCents(extra);
        tax+=extra;
      }
      break;
    }
    case 'PRESUMPTIVE': {
      const presumption = requiredRate(rule.presumptionRateBps, 'presumptionRateBps');
      const rate = requiredRate(rule.rateBps, 'rateBps');
      let presumedBase=(value:bigint)=>mulBps(value,presumption);
      if(rule.higherPresumption){
        const limit=toBigIntCents(rule.higherPresumption.revenueLimitCents,'revenueLimitCents');
        assertNonNegative(limit,'revenueLimitCents');
        const increase=requiredRate(rule.higherPresumption.increaseBps,'increaseBps');
        const excess=periodRevenue>limit?periodRevenue-limit:0n;
        // Keep the proportional allocation exact until the presumed base is rounded.
        if(excess>0n){
          presumedBase=value=>roundRatio(value*BigInt(presumption)*(periodRevenue*10000n+excess*BigInt(increase)),periodRevenue*100000000n);
        }
        components.periodRevenueCents=asCents(periodRevenue);
        components.excessShareCents=asCents(excess===0n?0n:roundRatio(amount*excess,periodRevenue));
        components.increaseBps=increase;
      }
      base=allocate('presumed',amount,presumedBase);
      tax=allocate('presumedTax',base,n=>mulBps(n,rate));
      const threshold = rule.additionalThresholdCents === undefined ? null : toBigIntCents(rule.additionalThresholdCents);
      if ((threshold === null) !== (rule.additionalRateBps === undefined)) throw new Error('Additional rate and threshold must be configured together.');
      if (threshold !== null && rule.additionalRateBps !== undefined) {
        assertNonNegative(threshold,'additionalThresholdCents');
        const key='additional:'+(rule.taxCode??rule.code);
        const previous=cumulative.get(key)??0n;
        cumulative.set(key,previous+base);
        const excess=(value:bigint)=>value>threshold?value-threshold:0n;
        const additionalBase=excess(previous+base)-excess(previous);
        const additionalRate=requiredRate(rule.additionalRateBps, 'additionalRateBps');
        const additional=mulBps(excess(previous+base),additionalRate)-mulBps(excess(previous),additionalRate);
        tax += additional; components.additionalBaseCents = asCents(additionalBase); components.additionalTaxCents = asCents(additional);
      }
      components.grossCents = asCents(amount); components.presumptionRateBps = presumption; components.taxRateBps = rate;
      break;
    }
    case 'MVA_ST': {
      if(rule.saleSubstitution){
        validateSubstitution(rule);
        if(!item.withheld)throw new Error('O ICMS-ST das vendas só é apurado pelo lote de documentos.');
        tax=toBigIntCents(item.withheld.dueCents,'dueCents');
        assertNonNegative(tax,'dueCents');
        components.taxSource='DOCUMENT';
        if(item.withheld.note)components.note=item.withheld.note;
        if(item.withheld.divergent)components.divergent=1;
        break;
      }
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
      if(rule.purchaseDifal){
        validateOutside(rule);
        if(!item.difal)throw new Error('O DIFAL de compras só é apurado pelo lote de documentos.');
        tax=purchaseDifal(base,item.difal,components);
        break;
      }
      if(rule.purchaseAdvance){
        validateSubstitution(rule);
        if(!item.advance)throw new Error('A antecipação de compras só é apurada pelo lote de documentos.');
        ({base,tax}=advanceTax(base,item.advance,components));
        break;
      }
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
        if (share>10000) throw new Error('Destination share cannot exceed 100%.');
        const destination = mulBps(tax, share); components.destinationShareCents = asCents(destination); components.originShareCents = asCents(tax-destination);
      }
      components.baseMode = rule.baseMode ?? 'GROSS'; components.mvaBps = mva;
      break;
    }
    default: throw new Error('Unsupported fiscal rule method.');
  }
  const balanceTreatment = rule.method === 'CREDIT' || (rule.method === 'WITHHOLDING' && rule.balanceTreatment === 'CREDIT') ? 'CREDIT' : 'LIABILITY';
  return { lineId:item.lineId,ruleCode:rule.code,method:rule.method,balanceTreatment,baseCents:asCents(base),taxCents:asCents(tax),components,formula:rule.description??rule.method };
}

export function batchRounding(all:FiscalRule[]) {
  const rules=all.filter(r=>r.method!=='NO_INCIDENCE');
  if(all.length&&!rules.length)return 'BATCH';
  const scopes=new Set(rules.map(r=>r.roundingScope??(r.method==='SIMPLES_PROGRESSIVE'?'PERIOD':'BATCH')));
  const scope=[...scopes][0];
  if(scopes.size!==1||!scope||!['PERIOD','BATCH'].includes(scope))
    throw new Error('Defina um único critério de arredondamento por tributo.');
  if(scope==='PERIOD'&&rules.some(r=>!['SIMPLES_PROGRESSIVE','PERCENTAGE','WITHHOLDING','CREDIT'].includes(r.method)))
    throw new Error('Este método de cálculo não permite arredondamento acumulado por competência.');
  return scope;
}

// Reuse prior bases for progressive rounding without charging their tax twice.
export function calculateFiscal(input: FiscalInput, pack: FiscalRulePack, prior:FiscalItemInput[]=[]) {
  assertValidCompetence(input.competence);if(!input.regimeCode||!input.jurisdiction.code)throw new Error('Fiscal regime and jurisdiction are required.');
  if (pack.schemaVersion !== 1 || pack.currency !== 'BRL') throw new Error('Unsupported fiscal rule-pack schema or currency.');
  if (!input.items.length) throw new Error('At least one fiscal item is required.');
  const byCode = new Map(pack.rules.map((rule) => [rule.code,rule]));
  if (byCode.size !== pack.rules.length) throw new Error('Fiscal rule pack contains duplicated rule codes.');
  pack.rules.forEach(validateSelector);
  const lineIds = new Set<string>();
  const cumulative = new Map<string,bigint>();
  let revenue:bigint|undefined, payroll:bigint|undefined, sublimit:string|undefined;
  const additive = new Map<string,string>();
  const taxes = new Set<string>();
  // Inside and outside the DAS, the same operation can have two rules. The answer about the company chooses one.
  const rulesFor=(item:FiscalItemInput)=>{const fit=pack.rules.filter(r=>r.code===item.ruleCode||appliesTo(r,item.sublimitStatus));return fit.length?fit:pack.rules;};
  const resolved=[...prior,...input.items].map(item=>({item,rule:selectRule(rulesFor(item),{...item.metadata,regimeCode:input.regimeCode},item.ruleCode)}));
  const presumed=resolved.filter(({rule})=>rule.method==='PRESUMPTIVE');
  if(resolved.some(({rule})=>rule.method==='ACTUAL_PROFIT') && resolved.filter(({rule})=>!['CREDIT','WITHHOLDING'].includes(rule.method)).length!==1)
    throw new Error('Informe um único resultado contábil agregado por apuração de lucro real.');
  const periodRevenue=presumed.reduce((sum,{item})=>sum+toBigIntCents(item.amountCents),0n);
  const policies=new Set(presumed.map(({rule:r})=>[r.higherPresumption?.revenueLimitCents,r.higherPresumption?.increaseBps,r.additionalThresholdCents,r.additionalRateBps].join('/')));
  if(policies.size>1)throw new Error('Limites e adicionais inconsistentes na mesma apuração.');
  const lines = resolved.map(({item,rule})=>{
    if (!item.lineId || lineIds.has(item.lineId)) throw new Error('Fiscal item lineId values must be non-empty and unique.');
    lineIds.add(item.lineId);

    if (!rule) throw new Error(`No active rule ${item.ruleCode} in the selected version.`);
    if(rule.taxCode!==undefined && (!rule.taxCode.trim() || rule.taxCode.trim()!==rule.taxCode)) throw new Error('Invalid tax code.');
    taxes.add(rule.taxCode??'');
    if (taxes.size>1) throw new Error('Separate assessments are required for different taxes. Do not offset unrelated credits.');
    if(rule.method==='SIMPLES_PROGRESSIVE'){
      const current=toBigIntCents(item.rbt12Cents!,'RBT12');
      if(revenue!==undefined && current!==revenue) throw new Error('RBT12 divergente na mesma apuração.');
      revenue=current;
      if(sublimit!==undefined&&sublimit!==(item.sublimitStatus||''))throw new Error('Situação do sublimite divergente na mesma apuração.');
      sublimit=item.sublimitStatus||'';
      if(rule.factorR){
        const fs=toBigIntCents(item.fs12Cents!,'FS12');
        if(payroll!==undefined && fs!==payroll)throw new Error('FS12 divergente na mesma apuração.');
        payroll=fs;
      }
    }
    if(rule.method==='PRESUMPTIVE' && rule.additionalRateBps!==undefined){
      const key=rule.taxCode??rule.code;
      const signature=String(rule.additionalThresholdCents)+'/'+rule.additionalRateBps;
      if(additive.size && additive.get(key)!==signature) throw new Error('Use a single taxCode and consistent additional rate and threshold for the assessment.');
      additive.set(key,signature);
    }
    return calculateItem(item,rule,cumulative,periodRevenue);
  }).slice(prior.length);
  // Tax credits are kept separate from gross tax liabilities. This preserves the legal
  // distinction between tax due and credit balances and avoids persisting negative tax totals.
  const total = lines.filter(line => line.balanceTreatment === 'LIABILITY').reduce((sum,line)=>sum+BigInt(line.taxCents),0n);
  const credits = lines.filter(line => line.balanceTreatment === 'CREDIT').reduce((sum,line)=>sum+BigInt(line.taxCents),0n);
  const net = total - credits;
  return { engineCode:'ORBE-FISCAL-1',taxCode:[...taxes][0]||null,competence:input.competence,regimeCode:input.regimeCode,jurisdiction:input.jurisdiction,currency:'BRL',lines,totalTaxCents:asCents(total),totalCreditsCents:asCents(credits),netTaxCents:asCents(net),status:'CALCULATED' as const,requiresTechnicalReview:true };
}
