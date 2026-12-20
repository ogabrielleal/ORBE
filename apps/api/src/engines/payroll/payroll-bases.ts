import { assertNonNegative, asCents, isRealIsoDate, roundRatio, toBigIntCents, type Cents } from '../money.js';

export interface IncomeReduction {
  fullUntilCents: Cents;
  endCents: Cents;
  maximumCents: Cents;
  interceptCents: Cents;
  slopeMillionths: number;
}

// Applied to the taxable income before deductions, capped by the calculated tax.
export function reductionForIncome(income:bigint, tax:bigint, config?:IncomeReduction) {
  if (!config) return 0n;
  const full = toBigIntCents(config.fullUntilCents);
  const end = toBigIntCents(config.endCents);
  const limit = toBigIntCents(config.maximumCents);
  const intercept = toBigIntCents(config.interceptCents);
  if (full < 0n || end <= full || limit < 0n || intercept < 0n ||
      !Number.isSafeInteger(config.slopeMillionths) || config.slopeMillionths < 0) {
    throw new Error('Invalid income reduction parameters.');
  }
  if (income > end) return 0n;
  const amount = income <= full ? limit :
    roundRatio(intercept*1000000n - income*BigInt(config.slopeMillionths),1000000n);
  return amount < 0n ? 0n : amount > tax ? tax : amount;
}

export function marginalContribution(base:bigint, bands:Array<{upToCents:Cents|null;rateBps:number;deductionCents?:Cents}>,truncateEachBand=false) {
  assertNonNegative(base,'socialSecurityBase');
  let start=0n, weighted=0n;
  for(const [bandIndex,band] of bands.entries()) {
    const end=band.upToCents===null?base:toBigIntCents(band.upToCents);
    if (end<start || !Number.isSafeInteger(band.rateBps) || band.rateBps<0 ||
        toBigIntCents(band.deductionCents??0)!==0n) throw new Error('Invalid marginal band or incompatible deduction.');
    const part=((base<end?base:end)-start)*BigInt(band.rateBps);
    weighted+=truncateEachBand?part/10000n:part;
    if(base<=end) return {amount:truncateEachBand?weighted:roundRatio(weighted,10000n),bandIndex,rateBps:band.rateBps,deduction:0n};
    start=end;
  }
  throw new Error('No contribution band covers the base.');
}

export function admissionSalary(contract:bigint, competence:string, admission?:string, method?:'CALENDAR_DAYS'|'FIXED_30') {
  if(!admission) return contract;
  if(!isRealIsoDate(admission) || admission.slice(0,7)>competence) throw new Error('Admissão posterior à competência ou data inválida.');
  if(admission.slice(0,7)<competence || admission.endsWith('-01')) return contract;
  const lastDay=new Date(Date.UTC(Number(competence.slice(0,4)),Number(competence.slice(5)),0)).getUTCDate();
  if(method!=='CALENDAR_DAYS' && method!=='FIXED_30') throw new Error('Defina admissionProration no pacote para admissão no curso do mês.');
  const days=lastDay-Number(admission.slice(-2))+1;
  return roundRatio(contract*BigInt(days),BigInt(method==='FIXED_30'?30:lastDay));
}

export function settleAdvance(gross:bigint, paid:Cents) {
  const amount=toBigIntCents(paid,'advancePaidCents');
  if(amount<0n || amount>gross) throw new Error('Adiantamento fora dos limites da remuneração.');
  return {advancePaidCents:asCents(amount),balanceBeforeTaxesCents:asCents(gross-amount)};
}
