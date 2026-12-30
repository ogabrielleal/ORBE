import {newFiscalDocument,newTaxItem,type FormData} from './department-actions';

const all=(root:Element|Document,tag:string)=>Array.from(root.getElementsByTagNameNS('*',tag));
const first=(root:Element|Document|undefined,tag:string)=>root?all(root,tag)[0]:undefined;
const field=(root:Element|undefined,tag:string)=>first(root,tag)?.textContent?.trim()??'';
function decimal(raw:string,places=2){
  if(!raw)return '';
  if(!/^\d+(?:\.\d+)?$/.test(raw))throw new Error('Valor inválido no XML.');
  const [units,fraction='']=raw.split('.');
  if(/[1-9]/.test(fraction.slice(places)))throw new Error('Confira os valores com mais casas decimais que o cadastro permite.');
  return BigInt(units!+fraction.padEnd(places,'0').slice(0,places)).toString();
}
const money=(root:Element|undefined,tag:string)=>decimal(field(root,tag));
const digits=(s:string)=>s.replace(/[^a-z0-9]/gi,'').toUpperCase();
/** ICMS paid apart from the company's own ICMS. Omitted when the invoice has none. */
function extra(key:string,...values:string[]){
  const total=values.reduce((n,v)=>n+BigInt(v||0),0n);
  return total?{[key]:total.toString()}:{};
}
function reform(tax:Element|undefined){
  const group=first(tax,'IBSCBS'),is=first(tax,'IS');
  const values=first(group,'gIBSCBS'),simples=first(group,'gTribSN');
  return {
    codes:{taxClass:field(group,'cClassTrib'),reformCst:field(group,'CST'),isClass:field(is,'cClassTribIS')},
    amounts:{reformBaseCents:money(values,'vBC'),ibsCents:money(values,'vIBS'),cbsCents:money(first(values,'gCBS'),'vCBS'),
      ...(simples?{ibsSimplesCents:money(simples,'vIBSSN'),cbsSimplesCents:money(simples,'vCBSSN')}:{}),
      isBaseCents:money(is,'vBCIS'),isCents:money(is,'vIS')}
  };
}
function product(det:Element,operation:string,origin:string,destination:string){
  const prod=first(det,'prod'),tax=first(det,'imposto'),icms=first(tax,'ICMS');
  const line=newTaxItem();
  const meta=line.metadata as FormData;
  const {codes,amounts}=reform(tax);
  const gross=money(prod,'vProd');
  const additions=['vFrete','vSeg','vOutro'].reduce((n,k)=>n+BigInt(money(prod,k)||0),0n);
  const net=BigInt(gross||0)+additions-BigInt(money(prod,'vDesc')||0);
  if(net<0n)throw new Error('Desconto maior que o valor do item.');
  Object.assign(meta,{...codes,origin,destination,operation,cfop:field(prod,'CFOP'),ncm:field(prod,'NCM'),cest:field(prod,'CEST'),
    cst:field(icms,'CST'),csosn:field(icms,'CSOSN'),...(field(icms,'orig')?{goodsOrigin:field(icms,'orig')}:{}),
    ...(field(first(tax,'IPI'),'CST')?{ipiCst:field(first(tax,'IPI'),'CST')}:{})});
  return {...line,...amounts,description:field(prod,'xProd'),sku:field(prod,'cProd'),...(/^\d+$/.test(field(prod,'cEAN'))?{gtin:field(prod,'cEAN')}:{}),unit:field(prod,'uCom'),
    quantityMilli:decimal(field(prod,'qCom'),3),grossCents:gross?net.toString():'',icmsBaseCents:money(icms,'vBC'),
    pisBaseCents:money(first(tax,'PIS'),'vBC'),cofinsBaseCents:money(first(tax,'COFINS'),'vBC'),
    ipiBaseCents:money(first(tax,'IPI'),'vBC'),
    ...(field(icms,'vCredICMSSN')?{icmsSimplesCents:money(icms,'vCredICMSSN')}:{}),
    ...extra('icmsStBaseCents',money(icms,'vBCST')),
    ...extra('icmsStCents',money(icms,'vICMSST'),money(icms,'vFCPST')),
    ...extra('icmsDifalCents',money(first(tax,'ICMSUFDest'),'vICMSUFDest'),money(first(tax,'ICMSUFDest'),'vFCPUFDest')),
    ...extra('icmsFcpCents',money(icms,'vFCP')),
    icmsCents:money(icms,'vICMS'),ipiCents:money(first(tax,'IPI'),'vIPI'),pisCents:money(first(tax,'PIS'),'vPIS'),
    cofinsCents:money(first(tax,'COFINS'),'vCOFINS')};
}

function transportOrCoupon(root:Element,period:string,cnpj:string){
  const sat=root.localName==='infCFe',ide=first(root,'ide'),issuer=first(root,'emit'),recipient=first(root,'dest');
  const sender=digits(field(issuer,'CNPJ')),buyer=digits(field(recipient,'CNPJ')),own=digits(cnpj);
  const key=(root.getAttribute('Id')??'').replace(/^(CTe|CFe)/,'');
  const model=sat?'59':'57';
  if(!/^\d{44}$/.test(key)||key.slice(6,20)!==sender||key.slice(20,22)!==model||field(ide,'mod')!==model||root.hasAttribute('chCanc'))
    throw Error('Confira a chave e o modelo do documento.');
  const toma=field(first(ide,'toma3'),'toma');
  const agent=first(ide,'toma4')??first(root,['rem','exped','receb','dest'][Number(toma)]??'toma4');
  const parties=[sender,buyer];
  if(!sat)parties.push(digits(field(first(root,'rem'),'CNPJ')),digits(field(agent,'CNPJ')));
  if(!own||!parties.includes(own))throw Error('A empresa não participa deste documento.');
  const issuedAt=(field(ide,'dhEmi')||field(ide,'dEmi')).slice(0,10).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  const total=first(root,sat?'total':'vPrest'),gross=money(total,sat?'vCFe':'vTPrest');
  if(!gross||!/^\d{4}-\d\d-\d\d$/.test(issuedAt))throw Error('Confira a emissão e o total do documento.');
  const items:FormData[]=[];
  if(sat){
    for(const det of all(root,'det')){
      const row=product(det,'VENDA',field(issuer,'UF'),field(recipient,'UF'));
      row.grossCents=money(det,'vItem')||row.grossCents;
      if(!row.grossCents)throw Error('Confira o valor do item no cupom.');
      items.push(row);
    }
  }else{
    const tax=first(root,'imp'),icms=first(tax,'ICMS'),operation=field(ide,'natOp'),line=newTaxItem();
    const {codes,amounts}=reform(tax);
    Object.assign(line.metadata as FormData,codes,{operation,cfop:field(ide,'CFOP'),cst:field(icms,'CST')});
    items.push({...line,...amounts,description:'Transporte · '+operation,grossCents:gross,
      icmsBaseCents:money(icms,'vBC'),icmsCents:money(icms,'vICMS')});
  }
  if(!items.length||items.length>990)throw Error('Confira a quantidade de itens.');
  for(const item of items)item.direction=own===sender?'SAIDA':'ENTRADA';
  return Object.assign(newFiscalDocument(),{documentType:sat?'CFE':'CTE',documentKey:key,documentNumber:field(ide,sat?'nCFe':'nCT'),
    series:field(ide,sat?'nserieSAT':'serie'),issuedAt,competence:period,issuerCnpj:sender,recipientCnpj:own===sender?buyer:own,
    grossAmountCents:gross,taxAmountCents:money(total,'vTotTrib')||'0',normalizedPayload:{items,xmlOrigin:true}});
}

// Apenas leitura assistida do XML do GED. Validação de esquema e assinatura continuam no módulo oficial.
export function xmlDraft(xml:string,period:string,cnpj:string){
  if(xml.length>10485760||/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('Confira o formato e o tamanho do XML.');
  const parsed=new DOMParser().parseFromString(xml,'application/xml');
  const roots=['infNFe','infNFSe','InfNfse','infCte','infCFe'].flatMap(k=>all(parsed,k));
  if(roots.length!==1||first(parsed,'parsererror'))throw new Error('Selecione um XML de NF-e, NFC-e, NFS-e, CT-e ou CF-e com uma única nota.');
  const root=roots[0]!,isNfe=root.localName==='infNFe',national=root.localName==='infNFSe';
  if(first(parsed,'CFeCanc')||first(parsed,'NfseCancelamento')||first(parsed,'infEvento')||all(parsed,'cStat').some(e=>['101','135','151','155'].includes(e.textContent?.trim()??''))||first(parsed,'CancelamentoNfse'))
    throw new Error('O XML indica um evento ou cancelamento. Confira a situação oficial antes de prosseguir.');
  if(root.localName==='infCte'||root.localName==='infCFe')return transportOrCoupon(root,period,cnpj);
  const draft=newFiscalDocument();
  const issuer=first(root,isNfe||national?'emit':'PrestadorServico')??first(root,national?'prest':'Prestador');
  const recipient=first(root,isNfe?'dest':national?'toma':'TomadorServico')??first(root,'Tomador');
  const sender=field(issuer,'CNPJ')||field(issuer,'Cnpj'),buyer=field(recipient,'CNPJ')||field(recipient,'Cnpj');
  if(!digits(cnpj)||![sender,buyer].some(p=>digits(p)===digits(cnpj)))throw new Error('Confira o CNPJ. A empresa selecionada precisa constar como emitente ou destinatária.');
  const ide=first(root,'ide');
  const issuedAt=(isNfe?(field(ide,'dhEmi')||field(ide,'dEmi')):(field(root,'dhEmi')||field(root,'DataEmissao')||field(root,'dhProc'))).slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(issuedAt))throw new Error('Confira a data de emissão no documento.');
  const number=field(isNfe?ide:root,isNfe?'nNF':national?'nNFSe':'Numero');
  const key=(root.getAttribute('Id')??'').replace(/^NFe/,'');
  Object.assign(draft,{issuerCnpj:sender,recipientCnpj:buyer,documentNumber:number,documentKey:key.length>=8?key:'',
    documentType:isNfe?(field(ide,'mod')==='65'?'NFCE':'NFE'):'NFSE',issuedAt,competence:period,series:field(ide??root,'serie')});
  if(isNfe){
    const total=first(root,'ICMSTot'),items=all(root,'det').map(det=>product(det,field(ide,'natOp'),field(issuer,'UF'),field(recipient,'UF')));
    if(!items.length||items.length>990||!money(total,'vNF')||items.some(i=>!i.grossCents))throw new Error('Confira os itens e o total do XML.');
    const invoice=BigInt(money(total,'vNF')),sum=(keys:string[])=>items.reduce((n,i)=>keys.reduce((v,k)=>v+BigInt(String((i as FormData)[k]??'')||0),n),0n);
    // IPI and ICMS-ST are charged on top. They are in the total of the invoice, not in the value of the operation.
    const value=sum(['grossCents']),onTop=sum(['ipiCents','icmsStCents']),apart=onTop>0n&&value+onTop===invoice;
    draft.grossAmountCents=String(apart?value:invoice);
    draft.taxAmountCents=money(total,'vTotTrib')||'0';
    draft.normalizedPayload={items,xmlOrigin:true,...(apart?{invoiceTotalCents:String(invoice)}:{}),crt:field(issuer,'CRT'),...(field(issuer,'tpRegimeIBSCBS')?{reformRegime:field(issuer,'tpRegimeIBSCBS')}:{}),idDest:field(ide,'idDest')};
  }else{
    const line=newTaxItem(),amount=money(root,national?'vServ':'ValorServicos');
    if(!amount)throw new Error('Valor do serviço ausente no XML.');
    const meta=line.metadata as FormData;
    const {codes,amounts}=reform(root);
    Object.assign(meta,codes);
    Object.assign(line,amounts);
    meta.operation=digits(sender)===digits(cnpj)?'SERVICO_PRESTADO':'SERVICO_TOMADO';
    meta.serviceCode=field(root,national?'cTribNac':'ItemListaServico');
    const kept=national?['2','3'].includes(field(root,'tpRetISSQN')):field(root,'IssRetido')==='1';
    Object.assign(line,{grossCents:amount,description:field(root,national?'xDescServ':'Discriminacao'),
      municipalityCode:field(root,national?'cLocIncid':'MunicipioIncidencia'),
      issBaseCents:money(national?first(root,'valores'):root,national?'vBC':'BaseCalculo'),issCents:money(root,national?'vISSQN':'ValorIss'),
      issWithheldCents:money(root,national?'vISSQNRet':'ValorIssRetido')||(kept?money(root,national?'vISSQN':'ValorIss'):'')});
    if((national?['2','3','4']:['2','3','4','5']).includes(field(root,national?'tribISSQN':'ExigibilidadeISS')))meta.issTreatment='EXEMPT';
    draft.grossAmountCents=amount;
    draft.normalizedPayload={items:[line],xmlOrigin:true,...(field(root,'opSimpNac')?{simplesOption:field(root,'opSimpNac')}:{})};
  }
  const payload=draft.normalizedPayload as FormData;
  for(const item of payload.items as FormData[]){
    item.direction=digits(sender)===digits(cnpj)?'SAIDA':'ENTRADA';
  }
  return draft;
}