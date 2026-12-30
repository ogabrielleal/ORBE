export type TaxItem={
  supplierRegime?:string;ibsSimples?:string|null;cbsSimples?:string|null;icmsSimples?:string|null;issTreatment?:string;internalRateBps?:string;stMarginBps?:string;ipiCredit?:string;purchaseUse?:string;ipiCst?:string;icmsSt?:string|null;icmsStBase?:string|null;
  cest?:string;icmsCst?:string;csosn?:string;taxClass?:string;reformCst?:string;isClass?:string;
  origin?:string;destination?:string;cnae?:string;customerType?:string;
  icmsBase?:string|null;issBase?:string|null;ipiBase?:string|null;pisBase?:string|null;cofinsBase?:string|null;
  reformBase?:string|null;isBase?:string|null;ibs?:string|null;cbs?:string|null;is?:string|null;
  index:number;description:string;sku:string;operation:string;direction:string;cfop:string;ncm:string;serviceCode:string;cst:string;
  purpose:string;accumulator:string;city:string;unit:string;quantity:string|null;gross:string|null;base:string|null;
  icms:string|null;ipi:string|null;pis:string|null;cofins:string|null;iss:string|null;retained:string|null;opening:string|null
};
export type SiegAnalysis={
  key:string;pack:string|null;version:number|null;regime:string|null;
  items:{index:number;issues:string[];ambiguous:boolean;
    changes:{index:number;field:keyof typeof import('./fiscal-guidance').codeLabels;before:string;after:string}[];
    evidence:{tax:string;description:string;code:string;legalBasis:string;sourceUrl:string;similarity:number;proposed:Record<string,string>;expanded?:string[];memory?:boolean}[];
    checks?:{rule:string;level:'error'|'alert';text:string;basis:string;url:string}[]}[];
};
// An approved decision fills the corrections. The person still reviews and validates the note.
export function rememberedChanges(doc?:FiscalDocument){
  const items=doc?.analysis?.items.filter(i=>!i.ambiguous&&i.changes.length&&i.evidence.some(e=>e.memory))??[];
  if(!items.length)return {};
  const basis=[...new Set(items.flatMap(i=>i.evidence.filter(e=>e.memory).map(e=>e.legalBasis)))].join(' · ');
  return {corrections:items.flatMap(i=>i.changes),message:('Decisão aprovada para o produto · '+basis).slice(0,1000)};
}
export type FiscalDocument={
  synced?:boolean;recheck?:boolean;analysis?:SiegAnalysis;reviewed?:{analysis:SiegAnalysis;decisions:{index:number;accepted:boolean;reason:string}[]};
  id:string;eligible?:boolean;type:string;key:string;batch:string;date:string;gross:string;status:string;
  issuer?:string;recipient?:string;source?:string;number?:string;series?:string;items?:TaxItem[];message?:string;
  invoiceTotal?:string;xmlOrigin?:boolean;declared?:string;explicit?:boolean;balanced?:boolean;cancelled?:boolean;
};
export type Source={title:string;url:string;checkedAt?:string};
export type Memory={lineId:string;ruleCode:string;method:string;balanceTreatment:string;
  baseCents:string;taxCents:string;components:Record<string,string|number>;formula?:string};

// Classificador multinomial local. O vocabulário de exemplo não define o tratamento tributário.
const examples={
  'Serviço':['serviço prestado consultoria técnica','prestação de serviços manutenção instalação',
    'honorários advocatícios contábeis assessoria','licenciamento software desenvolvimento suporte','limpeza reparo pintura locação de mão de obra'],
  'Mercadoria':['venda de produto mercadoria','revenda mercadorias comércio varejista','compra de material insumo',
    'produção própria venda produtos industrializados','peças equipamento móveis alimentos'],
  'Devolução':['devolução de compras','retorno de mercadorias devolvidas','estorno devolução venda',
    'remessa retorno conserto','devolução parcial fornecedor']
};
const words=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/[^a-z]+/).filter(w=>w.length>=4);
const vocab=new Set<string>();
const models=Object.entries(examples).map(([name,docs])=>{
  const tokens=docs.flatMap(words),counts=new Map<string,number>();
  for(const t of tokens){vocab.add(t);counts.set(t,(counts.get(t)??0)+1);}
  return {name,counts,size:tokens.length};
});
export function suggestOperation(description:string){
  const terms=[...new Set(words(description))].filter(t=>vocab.has(t));
  const ranked=models.map(m=>({name:m.name,score:terms.reduce((v,t)=>
    v+Math.log(((m.counts.get(t)??0)+1)/(m.size+vocab.size)),0)})).sort((a,b)=>b.score-a.score);
  return {label:!terms.length||ranked[0]!.score-ranked[1]!.score<.4?'Inconclusivo':ranked[0]!.name,terms};
}
const law=(code:string,title:string):Source=>({title,url:'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp'+code+'.htm'});
const iss=law('116','LC 116/2003 · arts. 1º, 3º e 6º · lista, município e retenção');
const icms=law('87','LC 87/1996 · arts. 2º, 19 e 20 · incidência e créditos');
const transition=law('214','LC 214/2025 · art. 4º · verificar IBS/CBS e vigência');
const simples=law('123','LC 123/2006 · art. 18 · enquadramento no Simples');
const clean=(s?:string)=>(s??'').replace(/[^0-9a-z]/gi,'').toUpperCase();
export function analyzeItem(doc:FiscalDocument,i:TaxItem,cnpj:string,regime:string,municipality?:string){
  const reasons:string[]=[];
  const prediction=suggestOperation(i.operation+' '+i.description);
  const id=clean(cnpj),issuer=clean(doc.issuer),recipient=clean(doc.recipient);
  const service=doc.type==='NFSE'||!!i.serviceCode;
  const cfop=/^[123567]\d{3}$/.test(i.cfop);
  const flow=clean(i.direction);
  const explicit=['ENTRADA','IN','TOMADO','INBOUND'].includes(flow)?'Entrada':
    ['SAIDA','OUT','PRESTADO','OUTBOUND'].includes(flow)?'Saída':'';
  const viaParty=id&&issuer===id&&recipient!==id?'Saída':id&&recipient===id&&issuer!==id?'Entrada':'';
  const viaCfop=cfop?Number(i.cfop[0])<=3?'Entrada':'Saída':'';
  const mismatch=Boolean(issuer&&recipient&&!viaParty);
  const direction=mismatch?'A confirmar':explicit||viaParty||viaCfop||'A confirmar';
  if(direction==='A confirmar')reasons.push('Confira emitente, destinatário e sentido da operação.');
  if(explicit&&viaParty&&explicit!==viaParty)reasons.push('Sentido informado diverge das partes. Confira emissão própria e devoluções.');
  if(!doc.explicit)reasons.push('Origem sem itens discriminados. Exibido o total do documento.');
  if(doc.balanced===false)reasons.push('A soma dos itens não confere com o documento.');
  if(!i.operation)reasons.push('Informe a natureza da operação.');
  if(service){
    if(!i.serviceCode)reasons.push('Confira o código do serviço.');
    if(!i.city||!municipality||municipality!==i.city)reasons.push('Verifique a legislação do município de incidência.');
    if(i.retained===null)reasons.push('Confirme a retenção de ISS.');
    if(i.retained!=null&&i.iss!=null&&BigInt(i.retained)>BigInt(i.iss))reasons.push('ISS retido maior que o ISS informado.');
  }else{
    if(!cfop)reasons.push('Confira o CFOP.');
    if(doc.type!=='CTE'&&!/^\d{8}$/.test(i.ncm))reasons.push('Confira o NCM.');
    if(!i.cst)reasons.push('Confira CST ou CSOSN.');
  }
  if((prediction.label==='Serviço'&&!service)||(prediction.label==='Mercadoria'&&service))
    reasons.push('Descrição e classificação fiscal divergem.');
  if(prediction.label==='Devolução')reasons.push('Confira o vínculo com a nota original e o efeito na receita.');
  const cancelled=doc.cancelled||['cancelled','canceled'].includes(doc.status);
  const valid=!!doc.eligible&&!cancelled&&doc.balanced!==false&&direction!=='A confirmar'&&!(explicit&&viaParty&&explicit!==viaParty);
  const references=[service?iss:icms,...(/simples|^sn$/i.test(regime)?[simples]:[]),...(doc.date>='2026-01-01'?[transition]:[])];
  return {prediction,reasons,service,direction,valid,cancelled,references};
}
