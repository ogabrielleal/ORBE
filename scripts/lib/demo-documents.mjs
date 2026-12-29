// Synthetic fixtures for ORBE's importer. No signatures, protocols or fiscal validity.
export const months=['2026-10','2026-11','2026-12'];
const activities=[
  ['Serviços','6201501','SERVICO_PRESTADO'],
  ['Comércio','4751201','REVENDA'],
  ['Indústria','3101200','INDUSTRIALIZACAO']
];
export function registration(base){
  const digit=s=>{
    const sum=[...s].reduce((n,c,i)=>n+Number(c)*(s.length<12?s.length+1-i:2+(s.length-1-i)%8),0);
    return (11-sum%11)%11%10;
  };
  base+=digit(base);
  return base+digit(base);
}
const brands=['Ipê','Aurora','Pinha','Orvalho','Brisa','Serra','Cedro','Horizonte','Lua','Estrela','Jatobá','Pontal'];
export const companies=['SIMPLES','REAL','PRESUMIDO'].flatMap((regime,r)=>
  ['Serviços','Comércio','Indústria','Mista'].map((sector,i)=>{
    const id=r*4+i+1,selected=i===3?activities:[activities[i]];
    const title=['Simples Nacional','Lucro Real','Lucro Presumido'][r];
    return {id,regime,cnpj:registration(String(99026000+id)+'0001'),trade:brands[id-1]+' '+sector,
      name:brands[id-1]+' '+sector+' · '+title+' · TESTE',cnaes:selected.map(a=>a[1]),operations:selected.map(a=>a[2])};
  }));
const retail=[['Mouse óptico USB','84716053',48],['Teclado USB','84716052',95],['Monitor LED','85285200',790],
  ['Cabo de rede','85444200',24],['Notebook','84713012',2600],['Memória RAM','84733042',180]];
const factory=[['Mesa de madeira','94036000',420],['Armário de escritório','94033000',680],['Estante de madeira','94036000',350],
  ['Criado-mudo de madeira','94035000',220],['Balcão de cozinha','94034000',510],['Escrivaninha de madeira','94033000',380]];
const services=['Desenvolvimento de aplicativo','Programação de relatórios','Desenvolvimento de integração',
  'Programação do portal','Desenvolvimento do painel','Programação de rotinas'];
const pad=(n,size)=>String(n).padStart(size,'0');
const cash=cents=>Math.floor(cents/100)+'.'+pad(cents%100,2);
function reform(value,regular){
  if(!regular)return '';
  return '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>'+cash(value)+'</vBC>'+
    '<vIBS>'+cash(Math.round(value/1000))+'</vIBS><gCBS><vCBS>'+cash(Math.round(value*9/1000))+'</vCBS></gCBS></gIBSCBS></IBSCBS>';
}
function accessKey(date,sender,number){
  const key='35'+date.slice(2,4)+date.slice(5,7)+sender+'55001'+pad(number,9)+'1'+pad(number*7,8);
  const sum=[...key].reverse().reduce((n,v,i)=>n+Number(v)*(2+i%8),0);
  return key+((11-sum%11)%11%10);
}
export function sample(company,month,index){
  const incoming=index>=18;
  const operation=incoming?(index%3===0?'SERVICO_TOMADO':'COMPRA'):company.operations[index%company.operations.length];
  const number=company.id*10000+Number(month.slice(5))*100+index+1;
  const date=month+'-'+pad(1+(index*13+company.id)%28,2)+'T10:15:00-03:00';
  const other={cnpj:registration(String(99028000+number%37)+'0001'),trade:'Parceiro fictício '+number%37};
  const [from,to]=incoming?[other,company]:[company,other];
  const party=c=>'<CNPJ>'+c.cnpj+'</CNPJ><xNome>'+c.trade+' TESTE SEM VALOR FISCAL</xNome>';
  const regular=from.regime!=='SIMPLES';
  const header='<?xml version="1.0" encoding="UTF-8"?><!-- SIMULACAO SEM VALOR FISCAL -->';
  if(operation.startsWith('SERVICO')){
    const value=(150+number%79*25)*100;
    return header+'<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS'+from.cnpj+pad(number,12)+'">'+
      '<nNFSe>'+number+'</nNFSe><dhEmi>'+date+'</dhEmi><emit>'+party(from)+'</emit><toma>'+party(to)+'</toma>'+
      '<cLocIncid>3550308</cLocIncid><cTribNac>010201</cTribNac><xDescServ>'+services[number%6]+'</xDescServ>'+
      '<valores><vServ>'+cash(value)+'</vServ><vBC>'+cash(value)+'</vBC><vISSQN>'+cash(value*3/100)+'</vISSQN></valores>'+
      reform(value,regular)+'</infNFSe></NFSe>';
  }
  const made=operation==='INDUSTRIALIZACAO';
  let total=0;
  const items=Array.from({length:2+number%4},(_,i)=>{
    const [name,ncm,price]=(made?factory:retail)[(i+number)%6];
    const qty=1+(i+number)%5,value=price*qty*100;
    total+=value;
    const icms=regular?'<ICMS00><CST>00</CST><vBC>'+cash(value)+'</vBC><vICMS>'+cash(value*18/100)+'</vICMS></ICMS00>':
      '<ICMSSN102><CSOSN>102</CSOSN></ICMSSN102>';
    return '<det nItem="'+(i+1)+'"><prod><cProd>'+(made?'IND':'SKU')+(1+(i+number)%6)+'</cProd><xProd>'+name+'</xProd>'+
      '<NCM>'+ncm+'</NCM><CFOP>'+(made?'5101':'5102')+'</CFOP><uCom>UN</uCom><qCom>'+qty+'.0000</qCom>'+
      '<vUnCom>'+price+'.00</vUnCom><vProd>'+cash(value)+'</vProd></prod><imposto><ICMS>'+icms+'</ICMS>'+
      reform(value,regular)+'</imposto></det>';
  }).join('');
  return header+'<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="4.00" Id="NFe'+accessKey(date,from.cnpj,number)+'">'+
    '<ide><natOp>'+operation+'</natOp><mod>55</mod><serie>1</serie><nNF>'+number+'</nNF><dhEmi>'+date+'</dhEmi><tpAmb>2</tpAmb></ide>'+
    '<emit>'+party(from)+'<enderEmit><UF>SP</UF></enderEmit></emit><dest>'+party(to)+'<enderDest><UF>SP</UF></enderDest></dest>'+
    items+'<total><ICMSTot><vProd>'+cash(total)+'</vProd><vNF>'+cash(total)+'</vNF></ICMSTot></total></infNFe></NFe>';
}
