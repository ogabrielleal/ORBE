import type {documentItems} from './document-review.js';
import type {productIndex} from './product-reference.js';
import {describe} from './abbreviations.js';
import {termsChapter} from './product-reference.js';

type Row=ReturnType<typeof documentItems>['items'][number];
type Index=Awaited<ReturnType<typeof productIndex>>;
export type Check={rule:string;level:'error'|'alert';text:string;basis:string;url:string};

const confaz='https://www.confaz.fazenda.gov.br/legislacao/';
const planalto='https://www.planalto.gov.br/ccivil_03/leis/lcp/';
const law={
  cfop:['Convênio s/nº de 1970 · Anexo II · CFOP',confaz+'ajustes/sinief/cfop_cvsn_70_vigente'],
  regime:['Convênio s/nº de 1970 · arts. 5º-A e 5º-B · Anexos III e III-A',confaz+'ajustes/sinief/cvsn_70'],
  cst:['Convênio s/nº de 1970 · Anexo I · CST',confaz+'ajustes/sinief/cvsn_70'],
  cest:['Convênio ICMS 142/2018 · cláusula vigésima e Anexos II a XXVI',confaz+'convenios/2018/CV142_18'],
  ncm:['Nomenclatura Comum do Mercosul · Classif','https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico'],
  gtin:['Ajuste SINIEF 07/2005 · cláusula terceira · GTIN',confaz+'ajustes/2005/AJ_007_05'],
  reform:['Tabela de CST e cClassTrib · LC 214/2025',planalto+'lcp214.htm'],
  export:['LC 214/2025 · arts. 8º e 79',planalto+'lcp214.htm'],
  icmsExport:['LC 87/1996 · art. 3º, II',planalto+'lcp87.htm'],
  transition:['LC 214/2025 · art. 348, § 1º',planalto+'lcp214.htm#art348']
} as const;
const substitute=/^[56](401|402|403)$/,substituted=/^(5405|6404)$/;
const withholding=new Set(['10','30','70','201','202','203']);
const goods=['NFE','NFCE','CFE'];
const simple=(regime?:string)=>/simples|^sn$|mei/i.test(regime??'');

export function validGtin(code:string){
  if(!/^(\d{8}|\d{12,14})$/.test(code)||/^0+$/.test(code))return false;
  const digits=[...code].map(Number),check=digits.pop()!;
  const sum=digits.reverse().reduce((n,d,i)=>n+d*(i%2?1:3),0);
  return (10-sum%10)%10===check;
}

// Codes are compared with each other on the issue date. These checks find contradictions. They do not prove a classification.
export function checkCodes(row:Row,{model,day,regime,index}:{model:string;day:string;regime?:string;index?:Index}):Check[]{
  if(!goods.includes(model))return [];
  const out:Check[]=[];
  const add=(rule:string,level:Check['level'],source:keyof typeof law,text:string)=>out.push({rule,level,text,basis:law[source][0],url:law[source][1]});
  const {cfop,ncm,cest,csosn,taxClass,reformCst}=row,cst=row.icmsCst.slice(-2),icms=csosn||cst;
  const outbound=row.direction==='SAIDA',validCfop=/^[123567]\d{3}$/.test(cfop);
  const active=(r?:{start:string;end:string|null})=>!!r&&r.start<=day&&(!r.end||day<=r.end);

  if(validCfop){
    if(index?.cfop&&!index.cfop.has(cfop))add('CFOP_TABELA','error','cfop','CFOP '+cfop+' não consta na tabela vigente.');
    if(outbound&&/^[123]/.test(cfop))add('CFOP_SENTIDO','alert','cfop','CFOP de entrada em nota emitida pela empresa. Confirme se é uma nota própria de entrada.');
    const reach={1:'1',5:'1',2:'2',6:'2',3:'3',7:'3'}[cfop[0]!]!;
    const names:Record<string,string>={1:'interna',2:'interestadual',3:'com o exterior'};
    if(['1','2','3'].includes(row.idDest)){
      if(reach!==row.idDest)add('CFOP_DESTINO','error','cfop','CFOP '+cfop+' indica operação '+names[reach]+', mas a nota declara operação '+names[row.idDest]+'.');
    }else if(row.origin&&row.destination){
      const actual=[row.origin,row.destination].includes('EX')?'3':row.origin===row.destination?'1':'2';
      if(reach!==actual)add('CFOP_DESTINO','alert','cfop','CFOP '+cfop+' indica operação '+names[reach]+', mas as partes estão em '+row.origin+' e '+row.destination+'.');
    }
    if(model!=='NFE'&&!/^5/.test(cfop)&&outbound)add('CFOP_CUPOM','error','cfop','Venda no varejo com CFOP '+cfop+'. NFC-e e CF-e registram operação interna.');
    const label=index?.cfop?.get(cfop);
    if(label){
      const returned=/devolu[çc]/i.test(label);
      if(/devolu[çc]/i.test(row.operation)&&!returned&&!/retorno/i.test(label))
        add('CFOP_DEVOLUCAO','alert','cfop','A natureza indica devolução, mas o CFOP '+cfop+' é “'+label.slice(0,90)+'”.');
      if(returned&&/^(venda|revenda|compra)\b/i.test(row.operation))
        add('CFOP_DEVOLUCAO','alert','cfop','O CFOP '+cfop+' é de devolução, mas a natureza é “'+row.operation.slice(0,60)+'”.');
    }
    if(outbound&&icms){
      const paid=icms==='60'||icms==='500';
      if(substituted.test(cfop)&&!paid)add('CFOP_ST','alert','cst','CFOP '+cfop+' indica ICMS já retido por substituição, mas o código é '+icms+'. O usual é CST 60 ou CSOSN 500.');
      if(substitute.test(cfop)&&!withholding.has(icms)&&!['90','900'].includes(icms))
        add('CFOP_ST','alert','cst','CFOP '+cfop+' indica contribuinte substituto, mas o código '+icms+' não indica retenção do ICMS.');
      if(/^[56]10[12]$/.test(cfop)&&(paid||withholding.has(icms)))
        add('CFOP_ST','alert','cst','CST ou CSOSN '+icms+' indica substituição tributária, mas o CFOP '+cfop+' é de venda comum.');
    }
    if(/^7/.test(cfop)){
      if(cst==='00'&&!csosn)add('EXPORTACAO','alert','icmsExport','Exportação com ICMS tributado integralmente. Confira a não incidência.');
      if(reformCst==='000')add('EXPORTACAO','alert','export','Exportação com tributação integral de IBS e CBS. Confira a imunidade.');
    }
  }
  if(row.icmsCst&&csosn)add('REGIME','error','regime','O item informa CST e CSOSN ao mesmo tempo.');
  else if(icms){
    const byCrt=['1','4'].includes(row.crt)?'csosn':['2','3'].includes(row.crt)?'cst':'';
    if(byCrt&&byCrt!==(csosn?'csosn':'cst'))
      add('REGIME','error','regime','O emitente informa CRT '+row.crt+', que usa '+(byCrt==='cst'?'CST':'CSOSN')+', mas o item traz '+(csosn?'CSOSN ':'CST ')+icms+'.');
    else if(outbound&&regime&&simple(regime)!==!!csosn&&row.crt!=='2')
      add('REGIME','alert','regime','A empresa está cadastrada como '+regime+', mas a nota usa '+(csosn?'CSOSN':'CST')+'. Confira o regime na data.');
  }
  if(/^\d{8}$/.test(ncm)&&ncm!=='00000000'){
    if(index){
      const entry=index.ncm.get(ncm);
      if(!entry)add('NCM_TABELA','error','ncm','NCM '+ncm+' não consta na tabela local. Confira se foi substituída.');
      else if(!active(entry))add('NCM_TABELA','error','ncm','NCM '+ncm+' fora da vigência em '+day.split('-').reverse().join('/')+'.');
      const near=termsChapter(index,describe(row.description),day);
      if(near&&near.chapter!==ncm.slice(0,2))
        add('NCM_DESCRICAO','alert','ncm','A descrição lembra “'+near.description.slice(0,90)+'”, do capítulo '+near.chapter+', mas a NCM é do capítulo '+ncm.slice(0,2)+'.');
    }
    const listed=/^\d{7}$/.test(cest)?index?.cest?.get(cest):undefined;
    if(listed?.ncm.length&&!listed.ncm.some(prefix=>ncm.startsWith(prefix)))
      add('CEST_NCM','alert','cest','CEST '+cest+' (“'+listed.description.slice(0,70)+'”) não relaciona a NCM '+ncm+'.');
  }
  if(/^\d{7}$/.test(cest)&&index?.cest&&!index.cest.has(cest))add('CEST_TABELA','error','cest','CEST '+cest+' não consta nos anexos do convênio.');
  if(!cest&&outbound&&(withholding.has(icms)||icms==='60'||icms==='500'))add('CEST_AUSENTE','alert','cest','Substituição tributária sem CEST informado.');

  if(taxClass&&reformCst&&!taxClass.startsWith(reformCst))add('REFORMA_CST','error','reform','cClassTrib '+taxClass+' não pertence ao CST '+reformCst+' de IBS e CBS.');
  if(/^\d{6}$/.test(taxClass)&&index){
    const entry=index.classes.get(taxClass);
    if(!entry)add('REFORMA_TABELA','error','reform','cClassTrib '+taxClass+' não consta na tabela local.');
    else if(!active(entry))add('REFORMA_TABELA','error','reform','cClassTrib '+taxClass+' fora da vigência na data da nota.');
    else if(!entry.models.includes(model))add('REFORMA_TABELA','error','reform','cClassTrib '+taxClass+' não é indicado para este modelo de documento.');
    else if(entry.annex)add('REFORMA_ANEXO','alert','reform','cClassTrib '+taxClass+' depende do Anexo '+entry.annex+' da LC 214. Confira se o produto e a NCM constam nele.');
  }
  if(!taxClass&&!reformCst&&outbound&&day>='2026-01-01'&&(row.crt==='3'||(!row.crt&&!!regime&&!simple(regime))))
    add('REFORMA_AUSENTE','alert','transition','Emitente do regime regular sem CST e cClassTrib de IBS e CBS. Confira a obrigação acessória na data.');
  if(row.gtin&&!validGtin(row.gtin))add('GTIN','alert','gtin','GTIN '+row.gtin+' com tamanho ou dígito verificador inválido.');
  return out;
}
