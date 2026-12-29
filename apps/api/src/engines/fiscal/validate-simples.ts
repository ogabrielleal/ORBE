import type { FiscalRule, FiscalRulePack } from './fiscal.engine.js';

export function validateSimples(rule:FiscalRule){
  if(rule.revenueLimitCents!==undefined&&!/^[1-9]\d*$/.test(String(rule.revenueLimitCents)))
    throw new Error('Limite de receita do Simples inválido na regra '+rule.code+'.');
  if(rule.excludedTaxes===undefined)return;
  const list=rule.excludedTaxes;
  if(!Array.isArray(list)||!list.length||list.some(code=>typeof code!=='string')||new Set(list).size!==list.length)
    throw new Error('Revise os tributos excluídos do DAS na regra '+rule.code+'.');
  if(rule.excludedShareBps!==undefined)throw new Error('Use excludedTaxes ou excludedShareBps na regra '+rule.code+', nunca ambos.');
  // A band without the tax must state a zero share. The last ones may collect ICMS or ISS outside the DAS.
  for(const band of [...rule.bands??[],...rule.factorR?.belowBands??[]])
    if(list.some(code=>band.dasSharesBps?.[code]===undefined))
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
