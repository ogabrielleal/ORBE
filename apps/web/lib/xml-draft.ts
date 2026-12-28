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
function reform(tax:Element|undefined){
  const group=first(tax,'IBSCBS'),is=first(tax,'IS');
  const values=first(group,'gIBSCBS');
  return {
    codes:{taxClass:field(group,'cClassTrib'),reformCst:field(group,'CST'),isClass:field(is,'cClassTribIS')},
    amounts:{reformBaseCents:money(values,'vBC'),ibsCents:money(values,'vIBS'),cbsCents:money(first(values,'gCBS'),'vCBS'),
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
    cst:field(icms,'CST'),csosn:field(icms,'CSOSN')});
  return {...line,...amounts,description:field(prod,'xProd'),sku:field(prod,'cProd'),unit:field(prod,'uCom'),
    quantityMilli:decimal(field(prod,'qCom'),3),grossCents:gross?net.toString():'',icmsBaseCents:money(icms,'vBC'),
    pisBaseCents:money(first(tax,'PIS'),'vBC'),cofinsBaseCents:money(first(tax,'COFINS'),'vBC'),
    ipiBaseCents:money(first(tax,'IPI'),'vBC'),
    icmsCents:money(icms,'vICMS'),ipiCents:money(first(tax,'IPI'),'vIPI'),pisCents:money(first(tax,'PIS'),'vPIS'),
    cofinsCents:money(first(tax,'COFINS'),'vCOFINS')};
}

// Apenas leitura assistida do XML do GED. Validação de esquema e assinatura continuam no módulo oficial.
export function xmlDraft(xml:string,period:string,cnpj:string){
  if(xml.length>10485760||/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('Confira o formato e o tamanho do XML.');
  const parsed=new DOMParser().parseFromString(xml,'application/xml');
  const roots=['infNFe','infNFSe','InfNfse'].flatMap(k=>all(parsed,k));
  if(roots.length!==1||first(parsed,'parsererror'))throw new Error('Selecione um XML de NF-e, NFC-e ou NFS-e com uma única nota.');
  const root=roots[0]!,isNfe=root.localName==='infNFe',national=root.localName==='infNFSe';
  if(all(parsed,'cStat').some(e=>['101','135','151','155'].includes(e.textContent?.trim()??''))||first(parsed,'CancelamentoNfse'))
    throw new Error('O XML indica um evento ou cancelamento. Confira a situação oficial antes de prosseguir.');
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
    draft.grossAmountCents=money(total,'vNF');
    draft.taxAmountCents=money(total,'vTotTrib')||'0';
    draft.normalizedPayload={items,xmlOrigin:true};
  }else{
    const line=newTaxItem(),amount=money(root,national?'vServ':'ValorServicos');
    if(!amount)throw new Error('Valor do serviço ausente no XML.');
    const meta=line.metadata as FormData;
    const {codes,amounts}=reform(root);
    Object.assign(meta,codes);
    Object.assign(line,amounts);
    meta.operation=digits(sender)===digits(cnpj)?'SERVICO_PRESTADO':'SERVICO_TOMADO';
    meta.serviceCode=field(root,national?'cTribNac':'ItemListaServico');
    Object.assign(line,{grossCents:amount,description:field(root,national?'xDescServ':'Discriminacao'),
      municipalityCode:field(root,national?'cLocIncid':'MunicipioIncidencia'),
      issBaseCents:money(national?first(root,'valores'):root,national?'vBC':'BaseCalculo'),issCents:money(root,national?'vISSQN':'ValorIss'),
      issWithheldCents:money(root,national?'vISSQNRet':'ValorIssRetido')});
    draft.grossAmountCents=amount;
    draft.normalizedPayload={items:[line],xmlOrigin:true};
  }
  const payload=draft.normalizedPayload as FormData;
  for(const item of payload.items as FormData[]){
    item.direction=digits(sender)===digits(cnpj)?'SAIDA':'ENTRADA';
  }
  return draft;
}