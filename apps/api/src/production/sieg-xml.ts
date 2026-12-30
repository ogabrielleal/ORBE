import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {isRealIsoDate} from '../engines/money.js';
import type {FiscalDocumentInput} from '../engines/department-operations.js';

export const models={NFE:1,CTE:2,NFSE:3,NFCE:4,CFE:5} as const;
export type Model=keyof typeof models;
export type Role='CnpjEmit'|'CnpjDest'|'CnpjTom'|'CnpjRem';
export type Channel={model:Model;role:Role;events:boolean};
export type ReadXml={key:string;kind:'document'|'cancellation';issuer:string;date:string;
  invoice?:Omit<FiscalDocumentInput,'sourceDocumentId'|'contentHash'>};
const fiscalModel={NFE:'55',NFCE:'65',CTE:'57',CFE:'59'};
const clean=(value:unknown)=>typeof value==='string'?value.replace(/[.\/-]/g,''):'';
function ensure(ok:unknown):asserts ok{if(!ok)throw Error('XML incompatível com a consulta.');}
function number(value:unknown,places=2){
  if(value==null||value==='')return undefined;
  ensure(typeof value==='string'&&/^\d{1,15}(?:\.\d{1,12})?$/.test(value));
  const [n,f='']=value.split('.');
  ensure(!/[1-9]/.test(f.slice(places)));
  return BigInt(n!+f.padEnd(places,'0').slice(0,places)).toString();
}
/** Undefined when nothing is owed, so that invoices without these taxes keep their shape. */
function sum(...values:string[]){
  const total=values.reduce((n,v)=>n+BigInt(number(v)??0),0n);
  return total?String(total):undefined;
}
/** National layout: tpRetISSQN and tribISSQN. ABRASF: IssRetido and ExigibilidadeISS. */
function iss(root:any){
  const tax=number(field(root,'vISSQN')||field(root,'ValorIss'));
  const kept=['2','3'].includes(field(root,'tpRetISSQN'))||field(root,'IssRetido')==='1';
  const free=['2','3','4'].includes(field(root,'tribISSQN'))||['2','3','4','5'].includes(field(root,'ExigibilidadeISS'));
  return {issCents:tax,issWithheldCents:number(field(root,'vISSQNRet')||field(root,'ValorIssRetido'))??(kept?tax:undefined),free};
}
function field(node:any,key:string,depth=0):string{
  if(!node||typeof node!=='object'||depth>32)return '';
  if(typeof node[key]==='string')return node[key];
  for(const val of Object.values(node)){
    const result=field(val,key,depth+1);
    if(result)return result;
  }
  return '';
}
function parties(root:any,model:Model){
  const service=model==='NFSE';
  const dps=root.DPS?.infDPS??root.infDPS??root;
  const emit=root.emit??(service?root.PrestadorServico??root.Prestador??dps.prest:undefined);
  const dest=service?dps.toma??root.TomadorServico??root.Tomador:root.dest;
  const toma=root.ide?.toma3?.toma;
  const tomador=root.ide?.toma4??({0:root.rem,1:root.exped,2:root.receb,3:root.dest} as Record<string,unknown>)[toma];
  const cnpj=(x:any)=>clean(field(x,'CNPJ')||field(x,'Cnpj'));
  return {CnpjEmit:cnpj(emit),CnpjDest:cnpj(dest),CnpjRem:cnpj(root.rem),CnpjTom:cnpj(tomador)};
}
function item(det:any,model:Model,operation:string,origin?:string,destination?:string){
  const cte=model==='CTE',sat=model==='CFE',p=det.prod,tax=cte?det.imp:det.imposto;
  const reform=tax?.IBSCBS,group=reform?.gIBSCBS,icms=tax?.ICMS;
  const gross=number(cte?det.vPrest?.vTPrest:sat?det.vItem??p?.vProd:p?.vProd);
  ensure(gross!=null);
  let net=BigInt(gross);
  if(!cte&&!(sat&&det.vItem)){
    for(const name of ['vFrete','vSeg','vOutro','vAcresSubtot'])net+=BigInt(number(p?.[name])??0);
    for(const name of ['vDesc','vRatDesc'])net-=BigInt(number(p?.[name])??0);
  }
  ensure(net>=0n);
  return {grossCents:String(net),description:cte?'Transporte · '+operation:p?.xProd,sku:p?.cProd,gtin:/^\d+$/.test(p?.cEAN??'')?p.cEAN:undefined,
    quantityMilli:number(p?.qCom,3),unit:p?.uCom,
    icmsBaseCents:number(field(icms,'vBC')),icmsCents:number(field(icms,'vICMS')),
    icmsSimplesCents:number(field(icms,'vCredICMSSN')),icmsStBaseCents:number(field(icms,'vBCST')),icmsStCents:sum(field(icms,'vICMSST'),field(icms,'vFCPST')),
    icmsDifalCents:sum(field(tax?.ICMSUFDest,'vICMSUFDest'),field(tax?.ICMSUFDest,'vFCPUFDest')),icmsFcpCents:sum(field(icms,'vFCP')),
    pisBaseCents:number(field(tax?.PIS,'vBC')),pisCents:number(field(tax?.PIS,'vPIS')),
    cofinsBaseCents:number(field(tax?.COFINS,'vBC')),cofinsCents:number(field(tax?.COFINS,'vCOFINS')),
    ipiBaseCents:number(field(tax?.IPI,'vBC')),ipiCents:number(field(tax?.IPI,'vIPI')),
    reformBaseCents:number(group?.vBC),ibsCents:number(group?.vIBS),cbsCents:number(group?.gCBS?.vCBS),
    ibsSimplesCents:number(field(reform?.gTribSN,'vIBSSN')),cbsSimplesCents:number(field(reform?.gTribSN,'vCBSSN')),
    isBaseCents:number(tax?.IS?.vBCIS),isCents:number(tax?.IS?.vIS),
    metadata:{operation,origin,destination,cfop:cte?det.ide?.CFOP:p?.CFOP,ncm:p?.NCM,cest:p?.CEST,cst:field(icms,'CST'),goodsOrigin:field(icms,'orig')||undefined,ipiCst:field(tax?.IPI,'CST')||undefined,
      csosn:field(icms,'CSOSN'),reformCst:reform?.CST,taxClass:reform?.cClassTrib,isClass:tax?.IS?.cClassTribIS}};
}
function cancellation(tree:any,model:Model):ReadXml{
  if(model==='CFE'){
    const node=tree.CFeCanc?.infCFe;
    const key=String(node?.['@_chCanc']??'').replace(/^CFe/,'');
    ensure(/^\d{44}$/.test(key)&&key.slice(20,22)==='59'&&node?.ide&&clean(node.emit?.CNPJ)===key.slice(6,20));
    return {key,issuer:key.slice(6,20),kind:'cancellation',date:''};
  }
  if(model==='NFSE'){
    const confirm=tree.CompNfse?.NfseCancelamento?.Confirmacao??tree.NfseCancelamento?.Confirmacao;
    const id=confirm?.Pedido?.InfPedidoCancelamento?.IdentificacaoNfse;
    const key=tree.CompNfse?.Nfse?.InfNfse?.['@_Id'];
    const issuer=clean(field(id,'Cnpj')||field(id,'CNPJ'));
    ensure(id?.Numero&&typeof key==='string'&&key.length>=8&&key.length<=160&&confirm.DataHora&&id.Numero===tree.CompNfse.Nfse.InfNfse.Numero);
    ensure(issuer&&issuer===parties(tree.CompNfse.Nfse.InfNfse,model).CnpjEmit);
    return {key,issuer,kind:'cancellation',date:''};
  }
  const cte=model==='CTE',proc=cte?tree.procEventoCTe:tree.procEventoNFe;
  const req=(cte?proc?.eventoCTe:proc?.evento)?.infEvento;
  const ret=(cte?proc?.retEventoCTe:proc?.retEvento)?.infEvento;
  const tag=cte?'chCTe':'chNFe',key=req?.[tag];
  ensure(typeof key==='string'&&/^\d{44}$/.test(key)&&key.slice(20,22)===fiscalModel[model]&&ret?.[tag]===key);
  ensure(req.tpEvento===ret.tpEvento&&(req.tpEvento==='110111'||(model==='NFCE'&&req.tpEvento==='110112')));
  ensure(['135','155'].includes(ret.cStat)&&/^\d{15}$/.test(ret.nProt)&&req.nSeqEvento&&req.nSeqEvento===ret.nSeqEvento);
  ensure(req.tpAmb===ret.tpAmb&&req.tpAmb==='1'&&clean(req.CNPJ)===key.slice(6,20));
  return {key,issuer:key.slice(6,20),kind:'cancellation',date:''};
}

export function readSiegXml(bytes:Buffer,channel:Channel,cnpj:string):ReadXml{
  const {model,role,events}=channel;
  const latin=/encoding=["'](iso-8859-1|windows-1252)["']/i.test(bytes.subarray(0,150).toString());
  const xml=new TextDecoder(latin?'windows-1252':'utf-8',{fatal:true}).decode(bytes);
  ensure(!/<!DOCTYPE|<!ENTITY/i.test(xml)&&XMLValidator.validate(xml)===true);
  const tree=new XMLParser({removeNSPrefix:true,ignoreAttributes:false,processEntities:false,parseTagValue:false}).parse(xml);
  ensure(Object.keys(tree).filter(k=>!k.startsWith('?')).length===1);
  const nodeNames=Array.from(xml.matchAll(/<(?:[\w.-]+:)?(infNFe|infCte|infCFe|infNFSe|InfNfse)(?=[\s/>])/g));
  ensure(nodeNames.length<=1);
  if(events||tree.CFeCanc||tree.CompNfse?.NfseCancelamento){
    if(model!=='CFE'&&model!=='NFSE')ensure(nodeNames.length===0);
    const event=cancellation(tree,model);
    if(model==='CFE')ensure(tree.CFeCanc.infCFe.ide.tpAmb==='1');
    if(role==='CnpjEmit')ensure(event.issuer===cnpj);
    return event; // Other roles must be matched against a local original before storage.
  }
  const cte=model==='CTE',sat=model==='CFE',service=model==='NFSE';
  const root=cte?(tree.cteProc?.CTe??tree.CTe)?.infCte:sat?tree.CFe?.infCFe:
    service?(tree.NFSe?.infNFSe??tree.CompNfse?.Nfse?.InfNfse??tree.Nfse?.InfNfse):
    (tree.nfeProc?.NFe??tree.NFe)?.infNFe;
  ensure(root&&!Array.isArray(root)&&nodeNames.length===1);
  ensure(!field(tree,'cStat')||['100','150'].includes(field(tree,'cStat')));
  const partiesByRole=parties(root,model),issuer=partiesByRole.CnpjEmit;
  ensure(partiesByRole[role]===cnpj&&/^\d{14}$/.test(cnpj));
  const ide=root.ide??root;
  const key=String(root['@_Id']??'').replace(/^(NFe|CTe|CFe)/,'');
  ensure(service?(!field(root,'tpAmb')||field(root,'tpAmb')==='1'):ide.tpAmb==='1');
  if(service)ensure(key.length>=8&&key.length<=160);
  else{
    ensure(/^\d{44}$/.test(key)&&key.slice(20,22)===fiscalModel[model]&&issuer===key.slice(6,20)&&ide.mod===fiscalModel[model]);
    const prot=cte?tree.cteProc?.protCTe?.infProt:tree.nfeProc?.protNFe?.infProt;
    if(tree.cteProc||tree.nfeProc)ensure(prot);
    if(prot)ensure(['100','150'].includes(prot.cStat)&&prot[cte?'chCTe':'chNFe']===key&&prot.tpAmb===ide.tpAmb);
  }
  ensure(!field(tree,'tpEvento')&&!field(tree,'CancelamentoNfse'));
  const date=String(field(ide,'dhEmi')||ide.dEmi||root.DataEmissao||root.dhProc||'').slice(0,10)
    .replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  ensure(isRealIsoDate(date));
  const result:ReadXml={key,date,issuer,kind:'document'};
  try{
    const operation=ide.natOp||(sat?'VENDA':service?(issuer===cnpj?'SERVICO_PRESTADO':'SERVICO_TOMADO'):'');
    const gross=number(service?field(root,'vServ')||field(root,'ValorServicos'):cte?root.vPrest?.vTPrest:sat?root.total?.vCFe:root.total?.ICMSTot?.vNF);
    ensure(gross&&operation);
    const lines=cte?[root]:Array.isArray(root.det)?root.det:[root.det];
    ensure(lines.length>0&&lines.length<=990);
    const {free,...city}=service?iss(root):{free:false};
    const items=service?[{grossCents:gross,description:field(root,'xDescServ')||field(root,'Discriminacao'),
      issBaseCents:number(field(root,'vBC')||field(root,'BaseCalculo')),...city,
      metadata:{operation,...(free?{issTreatment:'EXEMPT'}:{}),serviceCode:field(root,'cTribNac')||field(root,'ItemListaServico'),
        // City where the ISS is due, which can differ from the one of the provider.
        ...(/^\d{7}$/.test(field(root,'cLocIncid')||field(root,'MunicipioIncidencia'))?{municipalityCode:field(root,'cLocIncid')||field(root,'MunicipioIncidencia')}:{})}}]:
      lines.map((d:any)=>item(d,model,operation,...(cte?[]:[root.emit?.enderEmit?.UF,root.dest?.enderDest?.UF])));
    const value=items.reduce((s:bigint,i:{grossCents:string})=>s+BigInt(i.grossCents),0n);
    // The total of the invoice includes IPI and ICMS-ST, which are charged on top and are not part of the operation value.
    const onTop=items.reduce((s:bigint,i:{ipiCents?:string;icmsStCents?:string})=>s+BigInt(i.ipiCents??0)+BigInt(i.icmsStCents??0),0n);
    ensure(value===BigInt(gross)||(onTop>0n&&value+onTop===BigInt(gross)));
    result.invoice={documentKey:key,documentType:model,documentNumber:ide.nNF??ide.nCT??ide.nCFe??root.nNFSe??root.Numero,
      series:ide.serie??ide.nserieSAT,issuerCnpj:issuer||undefined,
      recipientCnpj:(role==='CnpjEmit'?partiesByRole.CnpjDest:cnpj)||undefined,issuedAt:date,competence:date.slice(0,7),
      grossAmountCents:String(value),taxAmountCents:number(field(root.total,'vTotTrib'))??'0',
      normalizedPayload:{xmlOrigin:true,...(value===BigInt(gross)?{}:{invoiceTotalCents:gross}),provider:'SIEG',role,environment:ide.tpAmb,crt:root.emit?.CRT,reformRegime:root.emit?.tpRegimeIBSCBS??ide.tpRegimeIBSCBS,simplesOption:service?field(root,'opSimpNac')||undefined:undefined,idDest:ide.idDest,items:items.map((row:object)=>({...row,direction:issuer===cnpj?'SAIDA':'ENTRADA'}))}};
  }catch{/* Keep the source for manual correction when values cannot be normalized safely. */}
  return result;
}
