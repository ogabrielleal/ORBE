import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSiegXml,type Channel} from '../src/production/sieg-xml.js';

const issuer='12345678000199',buyer='00000000000100';
const key='352601'+issuer+'57'+'1'.repeat(22);
const freight='<CTe><infCte Id="CTe'+key+'"><ide><tpAmb>1</tpAmb><mod>57</mod><nCT>45</nCT><dhEmi>2026-01-20</dhEmi>'+
  '<natOp>Transporte</natOp><CFOP>5353</CFOP><toma3><toma>0</toma></toma3></ide><emit><CNPJ>'+issuer+'</CNPJ></emit>'+
  '<rem><CNPJ>'+buyer+'</CNPJ></rem><vPrest><vTPrest>51.90</vTPrest></vPrest></infCte></CTe>';
const scan=(xml:string,channel:Partial<Channel>={},cnpj=issuer)=>readSiegXml(Buffer.from(xml),{model:'CTE',role:'CnpjEmit',events:false,...channel},cnpj);

test('CT-e reconhece o tomador e o remetente e mantém centavos e competência de emissão',()=>{
  for(const role of ['CnpjTom','CnpjRem'] as const){
    const doc=scan(freight,{role},buyer);
    assert.equal(doc.key,key);
    assert.equal(doc.invoice?.competence,'2026-01');
    assert.equal(doc.invoice?.grossAmountCents,'5190');
    assert.equal(doc.invoice?.recipientCnpj,buyer);
  }
  assert.throws(()=>scan(freight,{role:'CnpjDest'},buyer));
  assert.throws(()=>scan(freight,{role:'CnpjTom'},issuer));
  assert.equal(scan(freight.replace('51.90','51.901')).invoice,undefined);
});
test('NF-e e NFS-e preservam o regime do fornecedor e a CBS do Simples',()=>{
  const id='352703'+issuer+'55'+'1'.repeat(22);
  const nfe='<NFe><infNFe Id="NFe'+id+'"><ide><tpAmb>1</tpAmb><mod>55</mod><nNF>1</nNF><dhEmi>2027-03-10</dhEmi><natOp>COMPRA</natOp></ide>'+
    '<emit><CNPJ>'+issuer+'</CNPJ><CRT>1</CRT></emit><dest><CNPJ>'+buyer+'</CNPJ></dest><det><prod><xProd>Caneta</xProd><vProd>100.00</vProd></prod>'+
    '<imposto><IBSCBS><gTribSN><gIBSSN><pIBSSN>0.02</pIBSSN><vIBSSN>0.02</vIBSSN></gIBSSN><gCBSSN><pCBSSN>1.75</pCBSSN><vCBSSN>1.75</vCBSSN></gCBSSN></gTribSN></IBSCBS></imposto></det>'+
    '<total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>';
  const read=(xml:string,model:'NFE'|'NFSE')=>scan(xml,{model,role:'CnpjDest'},buyer).invoice!.normalizedPayload as any;
  const goods=read(nfe,'NFE');
  assert.deepEqual([goods.crt,goods.items[0].direction,goods.items[0].ibsSimplesCents,goods.items[0].cbsSimplesCents],['1','ENTRADA','2','175']);
  assert.equal(read(nfe.replace('</CRT>','</CRT><tpRegimeIBSCBS>1</tpRegimeIBSCBS>'),'NFE').reformRegime,'1');
  const service='<NFSe><infNFSe Id="NFS00000001"><nNFSe>1</nNFSe><dhProc>2027-03-10</dhProc><emit><CNPJ>'+issuer+'</CNPJ></emit>'+
    '<DPS><infDPS><prest><regTrib><opSimpNac>3</opSimpNac></regTrib></prest><toma><CNPJ>'+buyer+'</CNPJ></toma><serv><xDescServ>Limpeza</xDescServ></serv>'+
    '<valores><vServ>100.00</vServ></valores></infDPS></DPS></infNFSe></NFSe>';
  assert.equal(read(service,'NFSE').simplesOption,'3');
});
test('NF-e e NFS-e preservam ICMS à parte, crédito do Simples e retenção de ISS',()=>{
  const id='352703'+issuer+'55'+'1'.repeat(22);
  const nfe=(icms:string,more='')=>'<NFe><infNFe Id="NFe'+id+'"><ide><tpAmb>1</tpAmb><mod>55</mod><nNF>1</nNF><dhEmi>2027-03-10</dhEmi><natOp>COMPRA</natOp></ide>'+
    '<emit><CNPJ>'+issuer+'</CNPJ><CRT>1</CRT></emit><dest><CNPJ>'+buyer+'</CNPJ></dest><det><prod><xProd>Caneta</xProd><vProd>100.00</vProd></prod>'+
    '<imposto><ICMS>'+icms+'</ICMS>'+more+'</imposto></det><total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>';
  const read=(xml:string,model:'NFE'|'NFSE')=>(scan(xml,{model,role:'CnpjDest'},buyer).invoice!.normalizedPayload as any).items[0];
  assert.equal(read(nfe('<ICMSSN101><CSOSN>101</CSOSN><vCredICMSSN>1.36</vCredICMSSN></ICMSSN101>'),'NFE').icmsSimplesCents,'136');
  const mixed=read(nfe('<ICMS10><CST>10</CST><vBC>100.00</vBC><vICMS>18.00</vICMS><vFCP>2.00</vFCP><vICMSST>5.00</vICMSST><vFCPST>0.50</vFCPST></ICMS10>',
    '<ICMSUFDest><vFCPUFDest>1.00</vFCPUFDest><vICMSUFDest>6.00</vICMSUFDest></ICMSUFDest>'),'NFE');
  assert.deepEqual([mixed.icmsCents,mixed.icmsStCents,mixed.icmsDifalCents,mixed.icmsFcpCents],['1800','550','700','200']);
  const nfse=(city:string)=>'<NFSe><infNFSe Id="NFS00000001"><nNFSe>1</nNFSe><dhProc>2027-03-10</dhProc><emit><CNPJ>'+issuer+'</CNPJ></emit><valores><vBC>100.00</vBC><vISSQN>5.00</vISSQN></valores>'+
    '<DPS><infDPS><toma><CNPJ>'+buyer+'</CNPJ></toma><valores><vServ>100.00</vServ><trib><tribMun>'+city+'</tribMun></trib></valores></infDPS></DPS></infNFSe></NFSe>';
  const plain=read(nfse('<tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN>'),'NFSE'),kept=read(nfse('<tribISSQN>1</tribISSQN><tpRetISSQN>2</tpRetISSQN>'),'NFSE');
  assert.deepEqual([plain.issCents,plain.issWithheldCents,plain.metadata.issTreatment,kept.issWithheldCents],['500',undefined,undefined,'500']);
  assert.equal(read(nfse('<tribISSQN>3</tribISSQN><tpRetISSQN>1</tpRetISSQN>'),'NFSE').metadata.issTreatment,'EXEMPT');
});
test('Rejeita XML ambíguo, ambiente de teste, protocolo ausente ou de outra chave',()=>{
  for(const xml of [freight.replace('tpAmb>1','tpAmb>2'),freight.replace('</CTe>','<infCFe/></CTe>'),
    '<cteProc>'+freight+'</cteProc>','<!DOCTYPE CTe>'+freight,
    '<cteProc>'+freight+'<protCTe><infProt><cStat>100</cStat><chCTe>outra</chCTe><tpAmb>1</tpAmb></infProt></protCTe></cteProc>']){
    assert.throws(()=>scan(xml));
  }
});
test('Cancelamento de NFC-e por substituição exige retorno registrado e compatível',()=>{
  const original=key.slice(0,20)+'65'+key.slice(22);
  const shared='<chNFe>'+original+'</chNFe><tpAmb>1</tpAmb><tpEvento>110112</tpEvento><nSeqEvento>1</nSeqEvento>';
  const xml='<procEventoNFe><evento><infEvento>'+shared+'<CNPJ>'+issuer+'</CNPJ></infEvento></evento><retEvento><infEvento>'+
    shared+'<cStat>135</cStat><nProt>123456789012345</nProt></infEvento></retEvento></procEventoNFe>';
  const read=(s:string)=>scan(s,{model:'NFCE',events:true});
  assert.equal(read(xml).kind,'cancellation');
  for(const bad of [xml.replace('135','136'),xml.replace('nSeqEvento>1','nSeqEvento>2'),xml.replace(issuer,buyer),xml.replace('110112','110111')])
    assert.throws(()=>read(bad));
});
test('NFS-e ABRASF só aceita confirmação vinculada à mesma nota e ao prestador',()=>{
  const xml='<CompNfse><Nfse><InfNfse Id="NFSE0001"><Numero>1</Numero><PrestadorServico><Cnpj>'+issuer+'</Cnpj></PrestadorServico></InfNfse></Nfse>'+
    '<NfseCancelamento><Confirmacao><Pedido><InfPedidoCancelamento><IdentificacaoNfse><Numero>1</Numero><Cnpj>'+issuer+
    '</Cnpj></IdentificacaoNfse></InfPedidoCancelamento></Pedido><DataHora>2026-01-03</DataHora></Confirmacao></NfseCancelamento></CompNfse>';
  assert.equal(scan(xml,{model:'NFSE'}).kind,'cancellation');
  assert.throws(()=>scan(xml.replace('Numero>1','Numero>2'),{model:'NFSE'}));
  assert.throws(()=>scan(xml.replace(issuer,buyer),{model:'NFSE'}));
});
test('NF-e com IPI e ICMS-ST por fora guarda o total da nota e a soma dos itens',()=>{
  const id='352702'+issuer+'55'+'1'.repeat(22);
  const nfe=(total:string)=>'<NFe><infNFe Id="NFe'+id+'"><ide><tpAmb>1</tpAmb><mod>55</mod><nNF>1</nNF><dhEmi>2027-02-10</dhEmi><natOp>COMPRA</natOp></ide>'+
    '<emit><CNPJ>'+issuer+'</CNPJ><CRT>3</CRT></emit><dest><CNPJ>'+buyer+'</CNPJ></dest><det><prod><xProd>Mesa</xProd><CFOP>5101</CFOP><vProd>100.00</vProd></prod>'+
    '<imposto><ICMS><ICMS10><CST>10</CST><vBC>100.00</vBC><vICMS>18.00</vICMS><vICMSST>7.00</vICMSST></ICMS10></ICMS><IPI><IPITrib><CST>50</CST><vBC>100.00</vBC><vIPI>5.00</vIPI></IPITrib></IPI></imposto></det>'+
    '<total><ICMSTot><vNF>'+total+'</vNF></ICMSTot></total></infNFe></NFe>';
  const load=(total:string)=>scan(nfe(total),{model:'NFE',role:'CnpjDest'},buyer).invoice;
  const invoice=load('112.00')!,payload=invoice.normalizedPayload as any;
  assert.deepEqual([invoice.grossAmountCents,payload.invoiceTotalCents,payload.items[0].ipiCents,payload.items[0].metadata.ipiCst],['10000','11200','500','50']);
  assert.equal(load('113.00'),undefined);
});
