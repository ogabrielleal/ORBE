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
