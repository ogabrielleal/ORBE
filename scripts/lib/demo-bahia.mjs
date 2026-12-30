// Fictitious companies of Bahia for January and February 2027. No signatures, protocols or fiscal validity.
import assert from 'node:assert/strict';
import {registration} from './demo-documents.mjs';

export const months=['2027-01','2027-02'];
export const companies=[
  {id:1,regime:'SIMPLES',trade:'Dendê Comércio',label:'Simples Nacional',city:'2927408',cnaes:['4751201']},
  {id:2,regime:'PRESUMIDO',trade:'Itapuã Comércio',label:'Lucro Presumido',city:'2910800',cnaes:['4751201']},
  {id:3,regime:'REAL',trade:'Abaeté Mista',label:'Lucro Real',city:'2905701',cnaes:['3101200','4751201']}
].map(c=>({...c,cnpj:registration(String(99027000+c.id)+'0001'),name:c.trade+' · '+c.label+' · TESTE BA'}));

const codes={BA:'29',SP:'35',GO:'52',MG:'31',PE:'26'};
const interstate={SP:700,MG:700,GO:1200,PE:1200};
const mouse=['Mouse óptico USB','84716053',48],notebook=['Notebook','84713012',2600],cable=['Cabo de rede','85444200',24];
const desk=['Mesa de madeira','94036000',420],shelf=['Estante de madeira','94036000',350];
const buy=(uf,items,extra={})=>({incoming:true,uf,items,...extra}),sell=(uf,items,extra={})=>({uf,items,...extra});
/** Each entry is one invoice. Quantities change with the month, so that no two documents are the same. */
export function plan(company,month){
  const n=Number(month.slice(5)),regular=company.regime!=='SIMPLES',real=company.regime==='REAL';
  return [
    sell('BA',[[...notebook,3+n],[...mouse,10*n]]),sell('BA',[[...cable,40+n]]),sell('PE',[[...notebook,2]]),
    ...(real?[sell('BA',[[...desk,8+n],[...shelf,6]],{operation:'INDUSTRIALIZACAO',ipiBps:325})]:[]),
    buy('SP',[[...notebook,n],[...mouse,20]],{use:'RESALE'}),buy('GO',[[...cable,100*n]],{use:'RESALE'}),
    buy('SP',[[...mouse,30+n]],{imported:true,use:'RESALE'}),buy('BA',[[...cable,50]],{use:'RESALE'}),
    buy('SP',[['Papel A4','48025610',25,10+n]],{use:'USE'}),buy('MG',[['Empilhadeira manual','84272090',3000,1]],{use:'ASSET'}),
    ...(real?[buy('SP',[['Chapa de madeira','44101210',90,20+n]],{use:'INPUT',ipiBps:500})]:[]),
    // Services taken by a company in the actual profit have no rule of PIS and Cofins yet, so only the others have one.
    ...(real?[]:[{incoming:true,service:true,amount:1000+100*n,withheld:true}])
  ].map((doc,index)=>({...doc,index,regular:doc.incoming||regular}));
}
const pad=(n,size)=>String(n).padStart(size,'0'),cash=cents=>Math.floor(cents/100)+'.'+pad(cents%100,2),share=(cents,bps)=>Math.round(cents*bps/10000);
function accessKey(uf,date,sender,number){
  const key=codes[uf]+date.slice(2,4)+date.slice(5,7)+sender+'55001'+pad(number,9)+'1'+pad(number*7,8);
  return key+((11-[...key].reverse().reduce((n,v,i)=>n+Number(v)*(2+i%8),0)%11)%11%10);
}
export function sample(company,month,doc){
  const number=700000+company.id*10000+Number(month.slice(5))*100+doc.index+1,date=month+'-'+pad(2+doc.index*2,2)+'T10:15:00-03:00';
  const other={cnpj:registration(String(99029000+doc.index)+'0001'),trade:'Parceiro fictício da Bahia '+(doc.index+1)};
  const [from,to]=doc.incoming?[other,company]:[company,other],[origin,destination]=doc.incoming?[doc.uf,'BA']:['BA',doc.uf];
  const party=c=>'<CNPJ>'+c.cnpj+'</CNPJ><xNome>'+c.trade+' TESTE SEM VALOR FISCAL</xNome>';
  const header='<?xml version="1.0" encoding="UTF-8"?><!-- SIMULACAO SEM VALOR FISCAL -->';
  if(doc.service){
    const value=doc.amount*100,iss=share(value,500);
    return header+'<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS'+from.cnpj+pad(number,12)+'"><nNFSe>'+number+'</nNFSe><dhEmi>'+date+'</dhEmi>'+
      '<emit>'+party(from)+'</emit><toma>'+party(to)+'</toma><cLocIncid>'+company.city+'</cLocIncid><cTribNac>010701</cTribNac><xDescServ>Suporte técnico em informática</xDescServ>'+
      '<tpRetISSQN>2</tpRetISSQN><valores><vServ>'+cash(value)+'</vServ><vBC>'+cash(value)+'</vBC><vISSQN>'+cash(iss)+'</vISSQN></valores></infNFSe></NFSe>';
  }
  const operation=doc.incoming?'COMPRA':doc.operation??'REVENDA',inside=origin===destination;
  const bps=inside?2050:doc.imported?400:interstate[doc.incoming?origin:destination];
  let total=0,charged=0;
  const items=doc.items.map(([name,ncm,price,qty],i)=>{
    const value=price*qty*100,ipi=share(value,doc.ipiBps??0),tax=(tag,rate)=>'<'+tag+'><'+tag+'Aliq><CST>01</CST><vBC>'+cash(value)+'</vBC><v'+tag+'>'+cash(share(value,rate))+'</v'+tag+'></'+tag+'Aliq></'+tag+'>';
    total+=value;charged+=ipi;
    const goods='<orig>'+(doc.imported?1:0)+'</orig>';
    return '<det nItem="'+(i+1)+'"><prod><cProd>'+ncm+'</cProd><xProd>'+name+'</xProd><NCM>'+ncm+'</NCM><CFOP>'+(inside?5:6)+(operation==='INDUSTRIALIZACAO'?'101':'102')+'</CFOP><uCom>UN</uCom>'+
      '<qCom>'+qty+'.0000</qCom><vUnCom>'+price+'.00</vUnCom><vProd>'+cash(value)+'</vProd></prod><imposto><ICMS>'+
      (doc.regular?'<ICMS00>'+goods+'<CST>00</CST><vBC>'+cash(value)+'</vBC><vICMS>'+cash(share(value,bps))+'</vICMS></ICMS00>':'<ICMSSN102>'+goods+'<CSOSN>102</CSOSN></ICMSSN102>')+'</ICMS>'+
      (ipi?'<IPI><IPITrib><CST>50</CST><vBC>'+cash(value)+'</vBC><vIPI>'+cash(ipi)+'</vIPI></IPITrib></IPI>':'')+
      (doc.regular?tax('PIS',company.regime==='REAL'?165:65)+tax('COFINS',company.regime==='REAL'?760:300):'')+'</imposto></det>';
  }).join('');
  return header+'<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="4.00" Id="NFe'+accessKey(origin,date,from.cnpj,number)+'"><ide><natOp>'+operation+'</natOp><mod>55</mod><serie>1</serie>'+
    '<nNF>'+number+'</nNF><dhEmi>'+date+'</dhEmi><tpAmb>2</tpAmb></ide><emit>'+party(from)+'<enderEmit><UF>'+origin+'</UF></enderEmit><CRT>'+(doc.regular?3:1)+'</CRT></emit>'+
    '<dest>'+party(to)+'<enderDest><UF>'+destination+'</UF></enderDest></dest>'+items+'<total><ICMSTot><vProd>'+cash(total)+'</vProd><vIPI>'+cash(charged)+'</vIPI><vNF>'+cash(total+charged)+'</vNF></ICMSTot></total></infNFe></NFe>';
}

/** Adds the companies, with one lot of sales and one of purchases in each month. Existing records are never changed. */
export async function installBahia({db,one,tenant,user,as,engine,defaults,documents,profiles,parse}){
  const existing=await db.query('SELECT legal_name AS name FROM core.establishments WHERE tenant_id=$1 AND cnpj=ANY($2)',[tenant,companies.map(c=>c.cnpj)]);
  if(existing.rowCount){
    assert.equal(existing.rowCount,companies.length,'Há cadastro prévio incompleto. Dados preservados.');
    console.log('As empresas da Bahia já existem. Nada foi alterado.');
    return 0;
  }
  const {id:reviewer}=await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(user,reviewer);
  let count=0;
  for(const company of companies){
    const {name,trade,regime,cnpj,city}=company;
    const account=await one('INSERT INTO crm.client_accounts(tenant_id,legal_name,trade_name) VALUES($1,$2,$3) RETURNING id',[tenant,name,trade]);
    const {id}=await one(`INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name,trade_name,tax_regime_code,state,municipality_code)
      VALUES($1,$2,$3,$4,$5,$6,'BA',$7) RETURNING id`,[tenant,account.id,cnpj,name,trade,regime,city]);
    await profiles.saveTaxProfile(id,{taxRegimeCode:regime,cnaes:company.cnaes,effectiveFrom:'2027-01-01'});
    await profiles.saveAccountingProfile(id,{chartCode:'TESTE26'});
    await defaults.save({establishmentId:id,revision:0,preferences:{fiscalPack:'TESTE26-'+regime,regimeCode:regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR',
      taxCode:regime==='SIMPLES'?'DAS':'ICMS',issCity:city}},{user:{id:user}});
    for(const competence of months)for(const incoming of [false,true]){
      const period={establishmentId:id,competence},notes=plan(company,competence).filter(d=>!!d.incoming===incoming),files=[];
      for(const note of notes){
        const xml=sample(company,competence,note),doc=await documents.uploadDocument(user,{fileName:'BA'+company.id+'-'+competence+'-'+(note.index+1)+'.xml',
          mediaType:'application/xml',departmentCode:'FISCAL',classification:'internal',base64:Buffer.from(xml).toString('base64')});
        assert.ok(!doc.duplicate);
        files.push({xml,sourceDocumentId:doc.id,contentHash:doc.sha256});
      }
      const body=await parse(period,cnpj,files),batch=await engine.createFiscalDocumentBatch(user,body);
      const docs=await engine.listFiscalDocuments({batchId:batch.id});
      assert.equal(docs.length,notes.length);
      await as(reviewer);
      try{
        for(const [i,note] of notes.entries()){
          const source=files[i].sourceDocumentId,{id:docId}=await one('SELECT id FROM tax.fiscal_documents WHERE tenant_id=$1 AND source_document_id=$2',[tenant,source]);
          const corrections=note.use?note.items.map((_,n)=>({index:n+1,field:'purchaseUse',before:'',after:note.use})):undefined;
          await engine.reviewFiscalDocument(reviewer,docId,'validated','Conferência automática de dados sintéticos.',corrections);
        }
      }finally{await as(user);}
      count+=docs.length;
    }
    console.log(name,count,'XMLs acumulados');
  }
  return count;
}
