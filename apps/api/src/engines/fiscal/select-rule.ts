export const dimensions=['operation','cfop','ncm','cest','cst','csosn','origin','destination','serviceCode','customerType','taxClass','reformCst','cnae','regimeCode','supplierRegime'] as const;
export type Dimension=typeof dimensions[number];
export interface FiscalMatch {
  code:string;
  taxCode?:string;
  match?:Partial<Record<Dimension,string>>;
}
export function validateSelector(rule:FiscalMatch){
  if(rule.match===undefined)return;
  if(!rule.match || typeof rule.match!=='object'||Array.isArray(rule.match)||!Object.keys(rule.match).length) throw new Error('Critério fiscal vazio.');
  for(const [key,value] of Object.entries(rule.match)){
    if(!dimensions.includes(key as Dimension)||typeof value!=='string'||!value.trim()||value!==value.trim())
      throw new Error('Critério inválido em '+rule.code+': '+key);
    if(key==='supplierRegime'&&!['NORMAL','SIMPLES','MEI'].includes(value))throw new Error('Regime do fornecedor inválido em '+rule.code+'. Use NORMAL, SIMPLES ou MEI.');
    const width:Record<string,number>={cfop:4,ncm:8,cest:7,csosn:3,taxClass:6,reformCst:3,cnae:7};
    if(width[key] && (!/^\d+$/.test(value)||value.length!==width[key]))throw new Error('Formato inválido para '+key);
  }
}
export function selectRule<T extends FiscalMatch>(rules:T[],metadata:Record<string,unknown>,requested?:string):T{
  const explicit=requested?rules.find(r=>r.code===requested):undefined;
  // A requested rule competes only with rules of the same tax. The operations of IBS and CBS do not hide the result of IRPJ.
  const automatic=rules.filter(r=>r.match&&(!explicit?.taxCode||r.taxCode===explicit.taxCode));
  if(requested&&!explicit) throw new Error('Regra fiscal inexistente: '+requested);
  if(!automatic.length && explicit)return explicit;
  const candidates=automatic.filter(r=>Object.entries(r.match!).every(([k,v])=>metadata[k]===v));
  if(!candidates.length) throw new Error('Nenhum enquadramento fiscal disponível para a operação. Revise os dados e o pacote.');
  if(candidates.length>1)throw new Error('Enquadramento ambíguo: '+candidates.map(c=>c.code).join(', '));
  const rule=candidates[0]!;
  if(requested && rule!==explicit)throw new Error('Regra informada incompatível com a operação.');
  return rule;
}
