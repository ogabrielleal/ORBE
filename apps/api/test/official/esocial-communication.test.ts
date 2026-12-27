import assert from 'node:assert/strict';
import test from 'node:test';
import {checkEndpoint,esocialConsult,esocialSend,parseConsultResult,parseSendResult} from '../../src/official/esocial-communication.js';
import {OfficialGovernmentAdaptersService} from '../../src/official/official-government-adapters.service.js';

const grantorCnpj='11222333000181';
const eventId='ID'+'1'.repeat(34);
const env='HOMOLOGATION';
const protocol='1.2.202612.00000000001';
const subject='CN=Simulado:'+grantorCnpj;
const endpointUrl='https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc';
const consultEndpointUrl='https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc';
function event(tag='evtRemun'){
  return '<?xml version="1.0"?><eSocial xmlns="http://www.esocial.gov.br/schema/evt/'+tag+'/v_S_01_03_00">'+
    '<'+tag+' Id="'+eventId+'"><ideEvento><tpAmb>2</tpAmb></ideEvento><ideEmpregador>'+
    '<tpInsc>1</tpInsc><nrInsc>11222333</nrInsc></ideEmpregador></'+tag+'></eSocial>';
}
const payload={eventCode:'S-1200',xml:event(),grantorCnpj};
const endpoint={id:'simulado',certificateId:'cert-test',systemCode:'ESOCIAL',environment:env,endpointUrl,extraConfig:{consultEndpointUrl}};

function fixture(connector=endpoint){
  const calls:Array<{url:string;body:string}>=[];
  const transport={request:async (request:{url:string;body:string})=>{
    calls.push(request);return {status:200,body:Buffer.from('simulated')};
  }};
  const security={connector:async()=>connector,credentialMaterial:async()=>({subject,id:connector.certificateId}),
    assertGrantorEstablishment:async()=>{},assertProcuration:async()=>{}};
  const xsd={validate:async()=>({valid:true})};
  const signature={verify:async()=>({verified:true})};
  const adapters=new OfficialGovernmentAdaptersService(transport as never,security as never,xsd as never,signature as never,{} as never);
  return {adapters,calls};
}

test('SOAP 1.1 groups tables, non-periodic events and payroll separately and preserves the signed content',()=>{
  for(const [eventCode,tag,group] of [['S-1000','evtInfoEmpregador',1],['S-2200','evtAdmissao',2],['S-1200','evtRemun',3]] as const){
    const xml=event(tag);
    const {body,headers}=esocialSend({grantorCnpj,eventCode,xml},env,subject);
    assert.ok(body.includes('grupo="'+group+'"'));
    assert.equal(body.match(/<\?xml/g)?.length,1);
    assert.ok(body.includes('<evento Id="'+eventId+'">'+xml.slice(xml.indexOf('<eSocial'))+'</evento>'));
    assert.ok(body.includes('<ideTransmissor><tpInsc>1</tpInsc><nrInsc>'+grantorCnpj+'</nrInsc>'));
    assert.match(headers.soapaction,/ServicoEnviarLoteEventos\/EnviarLoteEventos"/);
  }
  assert.match(esocialConsult(protocol).headers.soapaction,/ServicoConsultarLoteEventos\/ConsultarLoteEventos"/);
  assert.throws(()=>esocialConsult('<invalido>'));
});

test('mismatched employer, transmitter, environment and production endpoint are refused before transport',()=>{
  assert.throws(()=>esocialSend({...payload,grantorCnpj:'12345678000100'},env,subject),/empregador/);
  assert.throws(()=>esocialSend(payload,env,subject,'12345678000100'),/transmissor/);
  assert.throws(()=>esocialSend(payload,'PRODUCTION',subject),/tpAmb/);
  assert.throws(()=>checkEndpoint('ESOCIAL',env,'https://webservices.envio.esocial.gov.br'));
  assert.throws(()=>checkEndpoint('NFSE_NACIONAL',env,'https://sefin.nfse.gov.br'));
  assert.throws(()=>checkEndpoint('ESOCIAL','PRODUCTION',endpointUrl));
});

test('adapters use injected test transport and check environment and certificate before consultation',async()=>{
  const {calls,adapters}=fixture();
  const query={grantorCnpj,protocol,connectorId:endpoint.id,expectedEnvironment:'HOMOLOGATION' as const};
  await assert.rejects(adapters.consultEsocial({...query,expectedEnvironment:'PRODUCTION'}),/Ambiente/);
  await assert.rejects(adapters.consultEsocial({...query,expectedCertificateId:'another'}),/certificado/);
  assert.equal(calls.length,0);
  await adapters.sendSoap({...payload,connectorId:endpoint.id,scope:'ESOCIAL_SEND',expectedEnvironment:env});
  await adapters.consultEsocial({...query,expectedCertificateId:endpoint.certificateId});
  assert.deepEqual(calls.map(c=>c.url),[endpointUrl,consultEndpointUrl]);
  assert.ok(calls[1]!.body.includes('<protocoloEnvio>'+protocol+'</protocoloEnvio>'));
});

function reply(send:boolean,content:string){
  const method=send?'EnviarLoteEventos':'ConsultarLoteEventos';
  const result=send?'retornoEnvioLoteEventos':'retornoProcessamentoLoteEventos';
  return '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><'+method+'Response><'+method+
    'Result><eSocial><'+result+'>'+content+'</'+result+'></eSocial></'+method+'Result></'+method+'Response></s:Body></s:Envelope>';
}
const success='<status><cdResposta>201</cdResposta></status><dadosRecepcaoLote><protocoloEnvio>'+protocol+'</protocoloEnvio></dadosRecepcaoLote>';
test('protocol alone never means accepted and an ambiguous response must not leave the package ready to resend',()=>{
  assert.equal(parseSendResult(reply(true,success),200).status,'submitted_externally');
  assert.equal(parseSendResult(reply(true,success),403).status,'blocked');
  assert.equal(parseSendResult('',0).status,'blocked');
  assert.equal(parseSendResult('<fault><protocoloEnvio>'+protocol+'</protocoloEnvio></fault>',200).status,'blocked');
  assert.equal(parseSendResult(reply(true,success.replace('201','401')),200).status,'rejected');
});
test('receipt is tied to the protocol and the specific processed event',()=>{
  const receipt='1.2.0000000000123456789';
  const detail='<retornoEventos><evento Id="'+eventId+'"><retornoEvento><eSocial><retornoEvento>'+
    '<processamento><cdResposta>201</cdResposta></processamento><recibo><nrRecibo>'+receipt+'</nrRecibo></recibo>'+
    '</retornoEvento></eSocial></retornoEvento></evento></retornoEventos>';
  const check=(xml:string,status=200)=>parseConsultResult(reply(false,xml),status,protocol,eventId);
  assert.equal(check(success+detail).receipt,receipt);
  assert.equal(check(success+detail.replace('201','401')).status,'rejected');
  assert.equal(check(success.replace('201','101')+detail).receipt,null);
  assert.equal(check(success+detail.replace(eventId,'different')).receipt,null);
  assert.equal(check(success.replace(protocol,'different')+detail).receipt,null);
  assert.equal(check(success+detail,500).receipt,null);
  assert.equal(check(success+detail.replace(receipt,'')).status,'submitted_externally');
});
test('NFS-e Nacional refuses a production DPS against a test connector before any call',async()=>{
  const {calls,adapters}=fixture({...endpoint,systemCode:'NFSE_NACIONAL',endpointUrl:'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional'});
  await assert.rejects(adapters.emitNationalNfse({connectorId:endpoint.id,grantorCnpj,operation:'emit',
    xmlDps:'<DPS><infDPS><tpAmb>1</tpAmb></infDPS></DPS>'}),/tpAmb/);
  assert.equal(calls.length,0);
});

test('SEFAZ rejects a production XML in a test batch, even when only one of the documents mismatches',async()=>{
  const {calls,adapters}=fixture({...endpoint,systemCode:'SEFAZ_NFE',endpointUrl:'https://test.invalid'});
  const invoice=(env:string)=>'<NFe><infNFe><ide><tpAmb>'+env+'</tpAmb></ide></infNFe></NFe>';
  await assert.rejects(adapters.sendSoap({connectorId:endpoint.id,scope:'NFE_EMIT',grantorCnpj,expectedEnvironment:env,
    xml:'<enviNFe>'+invoice('2')+invoice('1')+'</enviNFe>'}),/tpAmb/);
  assert.equal(calls.length,0);
});
