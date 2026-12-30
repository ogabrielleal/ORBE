import { dasBreakdown, type FiscalRule, type FiscalRulePack } from './fiscal.engine.js';
import { localTaxCodes } from './das-composition.js';

const rate=(value:unknown,max=10000)=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<=max;
function validateComposition(rule:FiscalRule){
  const bands=[...rule.bands??[],...rule.factorR?.belowBands??[]];
  const {issCapBps,sublimitCents}=rule;
  if(issCapBps===undefined&&sublimitCents===undefined&&!bands.some(b=>b.localTaxes))return;
  if(issCapBps!==undefined&&(!rate(issCapBps)||!issCapBps))throw new Error('Teto do ISS inválido na regra '+rule.code+'.');
  if(sublimitCents!==undefined&&!/^[1-9]\d*$/.test(String(sublimitCents)))throw new Error('Sublimite inválido na regra '+rule.code+'.');
  if(rule.excludedShareBps!==undefined)throw new Error('Use excludedTaxes no lugar de excludedShareBps na regra '+rule.code+'.');
  for(const list of [rule.bands??[],rule.factorR?.belowBands??[]])list.forEach((band,i)=>{
    if(!band.dasSharesBps)throw new Error('Informe dasSharesBps em todas as faixas da regra '+rule.code+'.');
    dasBreakdown(0n,band.dasSharesBps);
    const local=band.localTaxes;
    if(local){
      const entries=Object.entries(local.sharesBps??{});
      if(!rate(local.rateBps,100000)||!/^\d+$/.test(String(local.deductionCents??'0'))||!entries.length||
        entries.some(([code,bps])=>!localTaxCodes.includes(code)||!rate(bps)||band.dasSharesBps![code]!==undefined))
        throw new Error('Revise a fórmula de ICMS, ISS e IBS na faixa '+(i+1)+' da regra '+rule.code+'.');
    }
    const previous=list[i-1]?.upToCents;
    if(sublimitCents!==undefined&&!local&&previous!=null&&BigInt(previous)>=BigInt(sublimitCents))
      throw new Error('Faixa acima do sublimite sem a fórmula de ICMS, ISS e IBS na regra '+rule.code+'.');
  });
}

export function validateSimples(rule:FiscalRule){
  if(rule.revenueLimitCents!==undefined&&!/^[1-9]\d*$/.test(String(rule.revenueLimitCents)))
    throw new Error('Limite de receita do Simples inválido na regra '+rule.code+'.');
  validateComposition(rule);
  if(rule.excludedTaxes===undefined)return;
  const list=rule.excludedTaxes;
  if(!Array.isArray(list)||!list.length||list.some(code=>typeof code!=='string')||new Set(list).size!==list.length)
    throw new Error('Revise os tributos excluídos do DAS na regra '+rule.code+'.');
  if(rule.excludedShareBps!==undefined)throw new Error('Use excludedTaxes ou excludedShareBps na regra '+rule.code+', nunca ambos.');
  // A band without the tax must state a zero share. The last ones may collect ICMS or ISS outside the DAS.
  for(const band of [...rule.bands??[],...rule.factorR?.belowBands??[]])
    if(list.some(code=>band.dasSharesBps?.[code]===undefined&&band.localTaxes?.sharesBps[code]===undefined))
      throw new Error('Informe dasSharesBps com os tributos excluídos em todas as faixas da regra '+rule.code+'.');
}

/** Shown to the reviewer. Existing packages stay valid, so these points do not block approval. */
export function simplesWarnings(rules:unknown):string[]{
  const list=(rules as FiscalRulePack|undefined)?.rules;
  if(!Array.isArray(list))return [];
  return list.filter(r=>r?.method==='SIMPLES_PROGRESSIVE').flatMap(rule=>[
    ...(rule.revenueLimitCents===undefined?['A regra '+rule.code+' não define revenueLimitCents. Receita acima do limite do Simples não será bloqueada.']:[]),
    ...(rule.excludedShareBps&&rule.bands?.some(b=>b.dasSharesBps)
      ?['A regra '+rule.code+' usa excludedShareBps. Troque por excludedTaxes para calcular a partilha do DAS.']:[])
  ]);
}
