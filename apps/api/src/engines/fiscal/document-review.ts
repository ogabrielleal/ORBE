// Projeção explícita para o painel. O JSON de origem pode conter campos privados do integrador.
type Bag=Record<string,unknown>;
const object=(value:unknown):Bag=>value&&typeof value==='object'&&!Array.isArray(value)?value as Bag:{};
function text(value:unknown){
  return typeof value==='string'||typeof value==='number'?String(value).trim().slice(0,220):'';
}
function amount(value:unknown){
  if(typeof value==='number'&&!Number.isSafeInteger(value))return null;
  return /^\d{1,20}$/.test(text(value))?text(value):null;
}
export function documentItems(raw:unknown,gross:string){
  const doc=object(raw);
  const explicit=Array.isArray(doc.items);
  const parts=explicit?doc.items as unknown[]:[doc];
  const items=parts.map((item,index)=>{
    const row=object(item);
    const field=(key:string)=>text(row[key]??object(row.metadata)[key]??doc[key]??object(doc.metadata)[key]);
    return {
      index:index+1,description:field('description'),sku:field('sku'),gtin:field('gtin'),crt:field('crt'),idDest:field('idDest'),operation:field('operation'),
      cfop:field('cfop'),ncm:field('ncm'),serviceCode:field('serviceCode'),cst:field('cst')||field('csosn'),
      csosn:field('csosn'),icmsCst:field('cst'),taxClass:field('taxClass'),reformCst:field('reformCst'),isClass:field('isClass'),
      cest:field('cest'),origin:field('origin'),destination:field('destination'),cnae:field('cnae'),customerType:field('customerType'),
      ibs:amount(row.ibsCents),cbs:amount(row.cbsCents),is:amount(row.isCents),
      ...(field('supplierRegime')?{supplierRegime:field('supplierRegime')}:{}),
      ...(row.ibsSimplesCents!=null||row.cbsSimplesCents!=null?{ibsSimples:amount(row.ibsSimplesCents),cbsSimples:amount(row.cbsSimplesCents)}:{}),
      ...(row.icmsSimplesCents!=null?{icmsSimples:amount(row.icmsSimplesCents)}:{}),...(row.icmsStCents!=null?{icmsSt:amount(row.icmsStCents)}:{}),...(row.icmsStBaseCents!=null?{icmsStBase:amount(row.icmsStBaseCents)}:{}),...(field('stMarginBps')?{stMarginBps:field('stMarginBps')}:{}),...(field('internalRateBps')?{internalRateBps:field('internalRateBps')}:{}),...(field('ipiCredit')?{ipiCredit:field('ipiCredit')}:{}),...(field('purchaseUse')?{purchaseUse:field('purchaseUse')}:{}),...(field('ipiCst')?{ipiCst:field('ipiCst')}:{}),...(field('issTreatment')?{issTreatment:field('issTreatment')}:{}),
      icmsBase:amount(row.icmsBaseCents),issBase:amount(row.issBaseCents),ipiBase:amount(row.ipiBaseCents),
      pisBase:amount(row.pisBaseCents),cofinsBase:amount(row.cofinsBaseCents),
      reformBase:amount(row.reformBaseCents),isBase:amount(row.isBaseCents),
      purpose:field('purpose'),accumulator:field('accumulator'),city:field('municipalityCode'),
      unit:field('unit'),quantity:amount(row.quantityMilli),gross:explicit?amount(row.grossCents):gross,
      base:amount(row.taxableBaseCents)??amount(row.issBaseCents)??amount(row.icmsBaseCents),icms:amount(row.icmsCents),ipi:amount(row.ipiCents),pis:amount(row.pisCents),
      cofins:amount(row.cofinsCents),iss:amount(row.issCents),retained:amount(row.issWithheldCents),
      opening:amount(row.openingStockMilli),direction:field('direction')
    };
  });
  return {items,explicit,...(amount(doc.invoiceTotalCents)?{invoiceTotal:amount(doc.invoiceTotalCents)}:{}),xmlOrigin:doc.xmlOrigin===true,cancelled:doc.cancelled===true||['CANCELLED','CANCELED','CANCELADA','CANCELADO'].includes(text(doc.status).toUpperCase()),
    balanced:items.length>0&&items.every(i=>i.gross!=null)&&items.reduce((s,i)=>s+BigInt(i.gross!),0n)===BigInt(gross)};
}

export function publicSources(raw:unknown){
  if(!Array.isArray(raw))return [];
  return raw.flatMap(entry=>{
    const {url,title,checkedAt}=object(entry);
    if(typeof url!=='string'||!title||url.length>1200)return [];
    try{
      const link=new URL(url);
      if(link.protocol!=='https:'||link.username||link.password)return [];
      return [{url:link.href,title:text(title),checkedAt:text(checkedAt)}];
    }catch{return [];}
  });
}