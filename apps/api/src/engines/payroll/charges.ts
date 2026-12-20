import { mulBps,roundRatio,asCents } from '../money.js';
export interface ChargeRates {
  cppBps:number;
  ratBps:number;
  fapTenThousandths:number;
  thirdPartyBps:number;
}
export function employerBreakdown(base:bigint,config?:ChargeRates) {
  if(!config) return undefined;
  const {cppBps,ratBps,fapTenThousandths,thirdPartyBps}=config;
  if(![cppBps,ratBps,thirdPartyBps,fapTenThousandths].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000))
    throw new Error('Configure CPP, RAT, FAP e terceiros no pacote aprovado.');
  const cpp=mulBps(base,cppBps),third=mulBps(base,thirdPartyBps);
  const rat=roundRatio(base*BigInt(ratBps)*BigInt(fapTenThousandths),100000000n);
  return {baseCents:asCents(base),cppCents:asCents(cpp),ratAdjustedCents:asCents(rat),
    thirdPartyCents:asCents(third),totalCents:asCents(cpp+rat+third)};
}

// S-5003 truncates each worker's contribution for each value type.
export function fgtsDeposit(base:bigint,rateBps:number) {
  if(base<0n||!Number.isSafeInteger(rateBps)||rateBps<0||rateBps>10000)throw new Error('Base ou percentual do FGTS inválido.');
  return base*BigInt(rateBps)/10000n;
}
