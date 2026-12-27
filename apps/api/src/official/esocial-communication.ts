import { BadRequestException } from '@nestjs/common';
import { normalizeCnpj } from '../common/cnpj.js';
import { at, object, safeXml, scalar, validateEsocialEventXml, type EsocialEventCode } from './official-formats.js';

// Pacote de Comunicação eSocial 1.6. The WSDL and the inner documents use different namespaces.
const service='http://www.esocial.gov.br/servicos/empregador/lote/eventos/envio';
const schema='http://www.esocial.gov.br/schema/lote/eventos/envio';
const consult='/consulta/retornoProcessamento';
const groups:Record<EsocialEventCode,number>={
  'S-1000':1,'S-1005':1,'S-1010':1,'S-1020':1,
  'S-2200':2,'S-2205':2,'S-2206':2,'S-2230':2,'S-2299':2,'S-2300':2,'S-2399':2,'S-2500':2,'S-2501':2,
  'S-1200':3,'S-1210':3,'S-1298':3,'S-1299':3
};
const validProtocol=/^[A-Za-z0-9.-]{8,80}$/;
export type Environment='HOMOLOGATION'|'PRODUCTION';
export function checkEnvironment(environment:string, value:string|null){
  if(!['HOMOLOGATION','PRODUCTION'].includes(environment)||value!==(environment==='HOMOLOGATION'?'2':'1'))
    throw new BadRequestException('O ambiente do XML (tpAmb) deve coincidir com o do conector e do pacote.');
}
export function checkEndpoint(system:string,environment:string,url:string){
  const host=new URL(url).hostname.toLowerCase();
  const restricted=host==='webservices.producaorestrita.esocial.gov.br'||host==='sefin.producaorestrita.nfse.gov.br';
  const live=['webservices.envio.esocial.gov.br','webservices.consulta.esocial.gov.br','sefin.nfse.gov.br'].includes(host);
  if((restricted&&environment!=='HOMOLOGATION')||(live&&environment!=='PRODUCTION')||
     (system==='ESOCIAL'&&environment==='HOMOLOGATION'&&host!=='webservices.producaorestrita.esocial.gov.br')||
     (system==='NFSE_NACIONAL'&&environment==='HOMOLOGATION'&&host!=='sefin.producaorestrita.nfse.gov.br'))
    throw new BadRequestException('Endereço do serviço incompatível com o ambiente selecionado.');
}

function soap(operation:'EnviarLoteEventos'|'ConsultarLoteEventos',doc:string){
  const send=operation==='EnviarLoteEventos';
  const ns=service+(send?'':consult)+'/v1_1_0';
  const parameter=send?'loteEventos':'consulta';
  const action=ns+'/Servico'+operation+'/'+operation;
  const message='<'+operation+' xmlns="'+ns+'"><'+parameter+'>'+doc+'</'+parameter+'></'+operation+'>';
  const body='<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>'+
    message+'</soap:Body></soap:Envelope>';
  return {headers:{'content-type':'text/xml; charset=utf-8',soapaction:'"'+action+'"',accept:'text/xml'},body};
}
export function esocialSend(input:{eventCode?:string;xml:string;grantorCnpj:string},environment:Environment,subject:string,transmitter?:unknown){
  const code=input.eventCode as EsocialEventCode;
  if(!Object.hasOwn(groups,code))throw new BadRequestException('Informe o código do evento do eSocial.');
  const {eventId,eventTag}=validateEsocialEventXml(input.xml,code);
  const doc=safeXml(input.xml);
  const event=at(doc,['eSocial',eventTag]);
  const cnpj=normalizeCnpj(input.grantorCnpj);
  const employer=scalar(at(event,['ideEmpregador','nrInsc']));
  if(!employer||!/^(?:\d{8}|\d{14})$/.test(employer)||![cnpj,cnpj.slice(0,8)].includes(employer)||
     scalar(at(event,['ideEmpregador','tpInsc']))!=='1')
    throw new BadRequestException('O empregador do evento diverge do estabelecimento selecionado.');
  checkEnvironment(environment,scalar(at(event,['ideEvento','tpAmb'])));
  const fromSubject=subject.match(/(?:^|[\n,])\s*CN=[^\n,]*:(\d{14}|\d{11})(?=$|[\n,])/)?.[1];
  const sender=typeof transmitter==='string'?transmitter:fromSubject;
  if(!sender||!/^(?:\d{11}|\d{14})$/.test(sender)||(fromSubject&&fromSubject!==sender))
    throw new BadRequestException('Confira a inscrição do transmissor com o certificado do conector.');
  // Preserve the original signed XML bytes inside the lote, apart from its document declaration.
  const signed=input.xml.trim().replace(/^<\?xml\s[^?]*\?>\s*/,'');
  const lote='<eSocial xmlns="'+schema+'/v1_1_1"><envioLoteEventos grupo="'+groups[code]+'">'+
    '<ideEmpregador><tpInsc>1</tpInsc><nrInsc>'+employer+'</nrInsc></ideEmpregador>'+
    '<ideTransmissor><tpInsc>'+(sender.length===11?'2':'1')+'</tpInsc><nrInsc>'+sender+'</nrInsc></ideTransmissor>'+
    '<eventos><evento Id="'+eventId+'">'+signed+'</evento></eventos></envioLoteEventos></eSocial>';
  return soap('EnviarLoteEventos',lote);
}
export function esocialConsult(protocol:string){
  if(!validProtocol.test(protocol))throw new BadRequestException('Protocolo de consulta inválido.');
  return soap('ConsultarLoteEventos','<eSocial xmlns="'+schema+consult+'/v1_0_0"><consultaLoteEventos><protocoloEnvio>'+
    protocol+'</protocoloEnvio></consultaLoteEventos></eSocial>');
}

function responseNode(body:string,httpStatus:number,consulting:boolean){
  if(httpStatus<200||httpStatus>=300)return;
  const operation=consulting?'ConsultarLoteEventos':'EnviarLoteEventos';
  try{
    const soapBody=at(safeXml(body),['Envelope','Body']);
    if(!soapBody||at(soapBody,['Fault'])!==undefined)return;
    return at(soapBody,[operation+'Response',operation+'Result','eSocial',
      consulting?'retornoProcessamentoLoteEventos':'retornoEnvioLoteEventos']);
  }catch{return;}
}
export function parseSendResult(body:string,httpStatus:number){
  const node=responseNode(body,httpStatus,false);
  const code=scalar(at(node,['status','cdResposta']));
  const protocol=scalar(at(node,['dadosRecepcaoLote','protocoloEnvio']));
  if((code==='201'||code==='202')&&protocol&&validProtocol.test(protocol))return {code,protocol,status:'submitted_externally'};
  return {code,protocol:null,status:code&&/^4\d\d$/.test(code)?'rejected':'blocked'};
}
export function parseConsultResult(body:string,httpStatus:number,protocol:string,eventId:string){
  const node=responseNode(body,httpStatus,true);
  const code=scalar(at(node,['status','cdResposta']));
  const pending={code,receipt:null,status:'submitted_externally'};
  if(!['201','202'].includes(code??'')||scalar(at(node,['dadosRecepcaoLote','protocoloEnvio']))!==protocol)return pending;
  const detail=object(at(node,['retornoEventos','evento']));
  if(!detail||!eventId||detail['@_Id']!==eventId)return pending;
  const result=at(detail,['retornoEvento','eSocial','retornoEvento']);
  const outcome=scalar(at(result,['processamento','cdResposta']));
  if(outcome&&/^4\d\d$/.test(outcome))return {code,receipt:null,status:'rejected'};
  const receipt=scalar(at(result,['recibo','nrRecibo']));
  if(!receipt||!validProtocol.test(receipt)||!['201','202'].includes(outcome??''))return pending;
  return {code,receipt,status:'accepted'};
}
