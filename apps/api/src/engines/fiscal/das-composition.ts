import { toBigIntCents, type Cents } from '../money.js';

export const localTaxCodes=['ICMS','ISS','IBS'];
export type SublimitStatus='WITHIN'|'EXCEEDED';
/** Taxes missing from the last band. They follow the rate of the band before it. */
export type LocalTaxes={rateBps:number;deductionCents?:Cents;sharesBps:Record<string,number>};

/** Splits cents by weight. The largest remainders receive the difference, so the parts add up to the total. */
export function splitByWeight(amount:bigint,rows:[string,bigint][]):Record<string,string>{
  const weight=rows.reduce((sum,[,value])=>sum+value,0n);
  if(weight===0n){
    if(amount)throw new Error('Revise os tributos excluídos do DAS. Não restou parcela a distribuir.');
    return {};
  }
  const parts=rows.map(([code,share])=>({code,value:amount*share/weight,remainder:amount*share%weight}));
  let difference=amount-parts.reduce((s,p)=>s+p.value,0n);
  parts.sort((a,b)=>Number(b.remainder-a.remainder)||a.code.localeCompare(b.code));
  for(const p of parts)if(difference>0n){p.value+=1n;difference-=1n;}
  return Object.fromEntries(parts.sort((a,b)=>a.code.localeCompare(b.code)).map(p=>['das'+p.code+'Cents',p.value.toString()]));
}

/**
 * Exact weight of each tax in the DAS. Amount of a tax = base * weight / denominator.
 * CGSN 140, arts. 12, 21 and 24, as amended by CGSN 190/2026 and its annexes by CGSN 196/2026.
 */
export function composeDas(input:{rbt12:bigint;numerator:bigint;shares:Record<string,number>;local?:LocalTaxes;issCapBps?:number;
  status?:SublimitStatus;excluded:string[]}){
  const {rbt12,numerator,shares,local,issCapBps,status}=input;
  let weights:[string,bigint][]=Object.entries(shares).map(([code,bps])=>[code,numerator*BigInt(bps)]);
  // Without the right to collect them in the DAS, the formula of the previous band does not apply.
  if(local&&status!=='EXCEEDED'){
    const rate=BigInt(local.rateBps)*rbt12-toBigIntCents(local.deductionCents??'0')*10000n;
    if(rate<0n)throw new Error('Alíquota efetiva negativa na fórmula de ICMS, ISS e IBS. Revise a faixa.');
    weights.push(...Object.entries(local.sharesBps).map(([code,bps]):[string,bigint]=>[code,rate*BigInt(bps)]));
  }
  let denominator=rbt12*100000000n,capped=false;
  const iss=weights.find(([code])=>code==='ISS')?.[1]??0n;
  const cap=BigInt(issCapBps??0)*rbt12*10000n;
  if(issCapBps!==undefined&&iss>cap){
    // ISS stays at the ceiling and the other taxes of the band share the difference.
    const others=weights.reduce((sum,[code,value])=>code==='ISS'?sum:sum+value,0n);
    if(others<=0n)throw new Error('Revise a partilha da faixa. Não há tributo para receber o excesso do ISS.');
    weights=weights.map(([code,value])=>[code,code==='ISS'?cap*others:value*(others+iss-cap)]);
    denominator*=others;
    capped=true;
  }
  const outside=new Set([...input.excluded,...(status==='EXCEEDED'?localTaxCodes:[])]);
  const total=weights.reduce((sum,[,value])=>sum+value,0n);
  const included=weights.filter(([code])=>!outside.has(code));
  return {included,denominator,total,due:included.reduce((sum,[,value])=>sum+value,0n),capped,
    outside:weights.filter(([code])=>outside.has(code)).map(([code])=>code)};
}
