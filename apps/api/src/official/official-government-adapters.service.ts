import { BadRequestException, Injectable } from '@nestjs/common';
import { GovernmentTransport } from './government-transport.js';
import { OfficialSecurityService } from './official-security.service.js';
import { OfficialXsdValidator } from './official-xsd-validator.js';
import { OfficialXmlSignatureVerifier } from './official-xml-signature.js';
import { OfficialXmlSigner } from './official-xml-signer.js';

const SOAP_SYSTEMS = new Set(['SEFAZ_NFE','SEFAZ_NFCE','SEFAZ_CTE','ESOCIAL','JUNTA_COMERCIAL','NFSE_MUNICIPAL']);
function safeXmlBody(xml: string) {
  if (!xml?.trim() || Buffer.byteLength(xml,'utf8') > 10*1024*1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new BadRequestException('XML body is empty, too large or contains forbidden DTD/entity declarations.');
  if (!xml.trimStart().startsWith('<')) throw new BadRequestException('XML body is malformed.');
}
function soapEnvelope(xml: string) {
  return `<?xml version="1.0" encoding="UTF-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Header/><soap12:Body>${xml}</soap12:Body></soap12:Envelope>`;
}

function wrapSoapBody(systemCode:string,xml:string,extra:Record<string,unknown>) {
  if(systemCode==='ESOCIAL') {
    const namespace=String(extra.esocialSoapNamespace??'http://www.esocial.gov.br/servicos/empregador/enviarloteeventos/v1_1_0');
    return `<EnviarLoteEventos xmlns="${namespace}"><loteEventos grupo="1"><evento>${xml}</evento></loteEventos></EnviarLoteEventos>`;
  }
  const defaultElement=systemCode==='SEFAZ_CTE'?'cteDadosMsg':systemCode==='SEFAZ_NFE'||systemCode==='SEFAZ_NFCE'?'nfeDadosMsg':'';
  const element=String(extra.soapBodyElement??defaultElement);
  if(!element) throw new BadRequestException(`Connector ${systemCode} must define extraConfig.soapBodyElement for its provider-specific SOAP contract.`);
  const namespace=String(extra.soapBodyNamespace??'');
  if(!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(element) || (namespace && !/^https:\/\//.test(namespace))) throw new BadRequestException('Invalid SOAP body element or namespace in connector configuration.');
  return `<${element}${namespace?` xmlns="${namespace}"`:''}>${xml}</${element}>`;
}

@Injectable()
export class OfficialGovernmentAdaptersService {
  constructor(private readonly transport: GovernmentTransport, private readonly security: OfficialSecurityService, private readonly xsd: OfficialXsdValidator, private readonly signature: OfficialXmlSignatureVerifier, private readonly signer: OfficialXmlSigner) {}

  async signEsocialXml(input:{credentialId:string;xml:string;eventTag:string}) {
    const credential=await this.security.credentialMaterial(input.credentialId,'ESOCIAL');
    const signed=await this.signer.signEsocial(input.xml,credential.pfx,credential.passphrase,input.eventTag);
    const xsd=await this.xsd.validate('ESOCIAL',signed);
    if(!xsd.valid) throw new BadRequestException(`Generated eSocial XML failed official XSD validation: ${xsd.errors.join('; ')}`);
    const verification=await this.signature.verify(signed);
    if(!verification.verified) throw new BadRequestException(`Generated XMLDSig could not be verified against the configured ICP-Brasil trust bundle: ${verification.report}`);
    return {signedXml:signed,certificateSubject:credential.subject,certificateValidUntil:credential.validUntil,revocationCheck:credential.revocationStatus,xsdVersion:xsd.schemaVersion,signatureVerified:true};
  }

  async testConnector(connectorId: string) {
    const connector = await this.security.connectorForTest(connectorId);
    if (!connector.certificateId) throw new BadRequestException('Connector has no client certificate configured.');
    const purpose = this.certificatePurpose(connector.systemCode);
    const credential = await this.security.credentialMaterial(connector.certificateId,purpose);
    const response = await this.transport.request({url:connector.endpointUrl,method:'HEAD',tls:{pfx:credential.pfx,passphrase:credential.passphrase},timeoutMs:15_000,maxResponseBytes:64*1024});
    const primaryOk = response.status < 400 || response.status === 405;
    const checks=[{endpoint:'send',status:response.status,ok:primaryOk}];
    if(connector.systemCode==='ESOCIAL' && typeof connector.extraConfig?.consultEndpointUrl==='string'){
      const consult=await this.transport.request({url:connector.extraConfig.consultEndpointUrl,method:'HEAD',tls:{pfx:credential.pfx,passphrase:credential.passphrase},timeoutMs:15_000,maxResponseBytes:64*1024});
      checks.push({endpoint:'consult',status:consult.status,ok:consult.status<400||consult.status===405});
    }
    const success=checks.every((item)=>item.ok);
    await this.security.updateConnectorTest(connectorId,success,checks.map((item)=>`${item.endpoint}: HTTP ${item.status}`).join('; '));
    return {connectorId,reachable:success,checks,certificateSubject:credential.subject,certificateValidUntil:credential.validUntil,revocationCheck:credential.revocationStatus};
  }

  async emitNationalNfse(input: {connectorId:string;grantorCnpj:string;xmlDps:string;operation:'emit'|'consult'|'consult-dps'}) {
    const connector=await this.security.connector(input.connectorId);
    if (!['NFSE_NACIONAL','NFSE_MUNICIPAL'].includes(connector.systemCode)) throw new BadRequestException('Selected connector is not an NFS-e connector.');
    const credential=await this.security.credentialMaterial(connector.certificateId,'NFSE');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,input.operation==='emit'?'NFSE_EMIT':'NFSE_READ');
    if (input.operation==='emit') {
      safeXmlBody(input.xmlDps);
      const schema=await this.xsd.validate('NFSE_NACIONAL',input.xmlDps,connector.apiVersion);
      if (!schema.valid) throw new BadRequestException(`NFS-e DPS XSD validation failed or official schema is unavailable: ${schema.errors.join('; ')}`);
      const signature=await this.signature.verify(input.xmlDps);
      if(!signature.verified) throw new BadRequestException(`NFS-e DPS XMLDSig verification failed: ${signature.report}`);
      const response=await this.transport.request({url:new URL('nfse', connector.endpointUrl.endsWith('/') ? connector.endpointUrl : `${connector.endpointUrl}/`).toString(),method:'POST',tls:{pfx:credential.pfx,passphrase:credential.passphrase},headers:{'content-type':'application/xml; charset=utf-8','accept':'application/xml'},body:input.xmlDps});
      return {httpStatus:response.status,environment:connector.environment,body:response.body.toString('utf8'),schemaVersion:schema.schemaVersion,transmissionAttempted:true,officialReceiptDetected:response.status>=200&&response.status<300};
    }
    throw new BadRequestException('Consult operations require an access key or DPS identifier; use the dedicated consultation endpoint.');
  }

  async getNationalNfseMunicipalParameters(input:{connectorId:string;grantorCnpj:string;municipalityCode:string;serviceCode?:string;subject:'agreement'|'service'|'taxpayer'}) {
    if(!/^\d{7}$/.test(input.municipalityCode)) throw new BadRequestException('Municipality code must be a seven-digit IBGE code.');
    if(input.subject==='service' && !input.serviceCode) throw new BadRequestException('serviceCode is required for service parameters.');
    const connector=await this.security.connector(input.connectorId);
    if(connector.systemCode!=='NFSE_NACIONAL') throw new BadRequestException('Municipal parameter lookup requires an NFS-e Nacional connector.');
    const credential=await this.security.credentialMaterial(connector.certificateId,'NFSE');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,'NFSE_READ');
    const suffix=input.subject==='agreement'?`parametros_municipais/${input.municipalityCode}/convenio`:input.subject==='service'?`parametros_municipais/${input.municipalityCode}/${encodeURIComponent(input.serviceCode!)}`:`parametros_municipais/${input.municipalityCode}/${encodeURIComponent(input.grantorCnpj)}`;
    const url=new URL(suffix,connector.endpointUrl.endsWith('/')?connector.endpointUrl:`${connector.endpointUrl}/`).toString();
    return this.transport.json({url,method:'GET',tls:{pfx:credential.pfx,passphrase:credential.passphrase}});
  }

  async consultDps(input:{connectorId:string;grantorCnpj:string;dpsId:string;method:'GET'|'HEAD'}) {
    if(!/^[A-Z0-9]{30,80}$/i.test(input.dpsId)) throw new BadRequestException('DPS identifier has an invalid format.');
    const connector=await this.security.connector(input.connectorId);
    if(connector.systemCode!=='NFSE_NACIONAL') throw new BadRequestException('DPS consultation requires an NFS-e Nacional connector.');
    const credential=await this.security.credentialMaterial(connector.certificateId,'NFSE');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,'NFSE_READ');
    const url=new URL(`dps/${encodeURIComponent(input.dpsId)}`,connector.endpointUrl.endsWith('/')?connector.endpointUrl:`${connector.endpointUrl}/`).toString();
    const response=await this.transport.request({url,method:input.method,tls:{pfx:credential.pfx,passphrase:credential.passphrase},headers:{accept:'application/xml, application/json'}});
    return {httpStatus:response.status,body:response.body.toString('utf8')};
  }

  async registerNationalNfseEvent(input:{connectorId:string;grantorCnpj:string;accessKey:string;eventPayload:Record<string,unknown>;signedEventXml:string}) {
    if(!/^[A-Z0-9]{40,60}$/i.test(input.accessKey)) throw new BadRequestException('Invalid NFS-e access key.');
    safeXmlBody(input.signedEventXml);
    if(!/<(?:[A-Za-z0-9_]+:)?Signature\b/.test(input.signedEventXml)) throw new BadRequestException('NFS-e event XML must contain an XMLDSig Signature element.');
    const signature=await this.signature.verify(input.signedEventXml);
    if(!signature.verified) throw new BadRequestException(`NFS-e event XMLDSig verification failed: ${signature.report}`);
    const connector=await this.security.connector(input.connectorId);
    if(connector.systemCode!=='NFSE_NACIONAL') throw new BadRequestException('NFS-e event submission requires an NFS-e Nacional connector.');
    const schema=await this.xsd.validate('NFSE_NACIONAL',input.signedEventXml,connector.apiVersion);
    if(!schema.valid) throw new BadRequestException(`NFS-e event XML failed official XSD validation: ${schema.errors.join('; ')}`);
    const credential=await this.security.credentialMaterial(connector.certificateId,'NFSE');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,'NFSE_EVENT');
    const containsSignedXml=(value:unknown):boolean=>typeof value==='string'?value.includes(input.signedEventXml):Array.isArray(value)?value.some(containsSignedXml):Boolean(value&&typeof value==='object'&&Object.values(value as Record<string,unknown>).some(containsSignedXml));
    if(!containsSignedXml(input.eventPayload)) throw new BadRequestException('The official NFS-e event JSON payload must include the exact signed event XML defined by the current event layout.');
    const payload=input.eventPayload;
    const url=new URL(`nfse/${encodeURIComponent(input.accessKey)}/eventos`,connector.endpointUrl.endsWith('/')?connector.endpointUrl:`${connector.endpointUrl}/`).toString();
    return this.transport.json({url,method:'POST',tls:{pfx:credential.pfx,passphrase:credential.passphrase},payload});
  }

  async consultNationalNfse(input:{connectorId:string;grantorCnpj:string;accessKey:string}) {
    if(!/^[A-Z0-9]{40,60}$/i.test(input.accessKey)) throw new BadRequestException('Invalid NFS-e access key.');
    const connector=await this.security.connector(input.connectorId);
    if(!['NFSE_NACIONAL','NFSE_MUNICIPAL'].includes(connector.systemCode)) throw new BadRequestException('Selected connector is not an NFS-e connector.');
    const credential=await this.security.credentialMaterial(connector.certificateId,'NFSE');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,'NFSE_READ');
    const response=await this.transport.request({url:new URL(`nfse/${encodeURIComponent(input.accessKey)}`, connector.endpointUrl.endsWith('/') ? connector.endpointUrl : `${connector.endpointUrl}/`).toString(),method:'GET',tls:{pfx:credential.pfx,passphrase:credential.passphrase},headers:{accept:'application/xml'}});
    return {httpStatus:response.status,body:response.body.toString('utf8')};
  }

  async sendSoap(input:{connectorId:string;grantorCnpj:string;scope:string;xml:string;eventCode?:string;expectedEnvironment?:'HOMOLOGATION'|'PRODUCTION'}) {
    safeXmlBody(input.xml);
    const connector=await this.security.connector(input.connectorId);
    if(!SOAP_SYSTEMS.has(connector.systemCode)) throw new BadRequestException('Selected connector does not use the SOAP adapter.');
    if(input.expectedEnvironment && connector.environment!==input.expectedEnvironment) throw new BadRequestException(`Connector environment ${connector.environment} does not match package environment ${input.expectedEnvironment}.`);
    const purpose=this.certificatePurpose(connector.systemCode);
    const credential=await this.security.credentialMaterial(connector.certificateId,purpose);
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    const requiredScope:Record<string,string>={SEFAZ_NFE:'NFE_EMIT',SEFAZ_NFCE:'NFCE_EMIT',SEFAZ_CTE:'CTE_EMIT',ESOCIAL:'ESOCIAL_SEND',JUNTA_COMERCIAL:'JUNTA_REGISTER',NFSE_MUNICIPAL:'NFSE_EMIT'};
    const scope=requiredScope[connector.systemCode];
    if(!scope || input.scope!==scope) throw new BadRequestException(`Connector ${connector.systemCode} requires authorization scope ${scope??'configured by provider'}.`);
    if(connector.systemCode!=='ESOCIAL') await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,scope);
    let schemaSystem: 'NFE'|'NFCE'|'CTE'|'ESOCIAL'|'NFSE_ABRASF'|null=null;
    if(connector.systemCode==='SEFAZ_NFE') schemaSystem='NFE';
    if(connector.systemCode==='SEFAZ_NFCE') schemaSystem='NFCE';
    if(connector.systemCode==='SEFAZ_CTE') schemaSystem='CTE';
    if(connector.systemCode==='ESOCIAL') schemaSystem='ESOCIAL';
    if(connector.systemCode==='NFSE_MUNICIPAL') schemaSystem='NFSE_ABRASF';
    if(schemaSystem){
      const schema=await this.xsd.validate(schemaSystem,input.xml);
      if(!schema.valid) throw new BadRequestException(`Official XSD validation failed or schema package is missing: ${schema.errors.join('; ')}`);
      const sig=await this.signature.verify(input.xml);
      if(!sig.verified) throw new BadRequestException(`${schemaSystem} XMLDSig verification failed: ${sig.report}`);
    }
    const bodyXml=wrapSoapBody(connector.systemCode,input.xml,connector.extraConfig??{});
    const response=await this.transport.request({url:connector.endpointUrl,method:'POST',tls:{pfx:credential.pfx,passphrase:credential.passphrase},headers:{'content-type':`application/soap+xml; charset=utf-8${connector.soapAction?`; action="${connector.soapAction.replace(/"/g,'')}"`:''}`,'accept':'application/soap+xml, text/xml'},body:soapEnvelope(bodyXml)});
    return {systemCode:connector.systemCode,environment:connector.environment,httpStatus:response.status,response:response.body.toString('utf8'),schemaValidated:Boolean(schemaSystem),signatureVerified:Boolean(schemaSystem),transmissionAttempted:true};
  }

  async consultEsocial(input:{connectorId:string;grantorCnpj:string;protocol:string}) {
    if(!/^[A-Z0-9.-]{8,80}$/i.test(input.protocol)) throw new BadRequestException('Invalid eSocial transmission protocol.');
    const connector=await this.security.connector(input.connectorId);
    if(connector.systemCode!=='ESOCIAL') throw new BadRequestException('eSocial consultation requires an eSocial connector.');
    const consultUrl=connector.extraConfig?.consultEndpointUrl;
    if(typeof consultUrl!=='string' || !consultUrl) throw new BadRequestException('Configure extraConfig.consultEndpointUrl with the official eSocial consultation WebService URL.');
    const credential=await this.security.credentialMaterial(connector.certificateId,'ESOCIAL');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    // eSocial requires the same client certificate used for transmission; the official developer manual does not require a separate procuration link.
    const namespace=String(connector.extraConfig?.esocialConsultNamespace??'http://www.esocial.gov.br/servicos/empregador/consultarloteeventos/v1_1_0');
    const body=`<ConsultarLoteEventos xmlns="${namespace}"><consulta><protocoloEnvio>${input.protocol}</protocoloEnvio></consulta></ConsultarLoteEventos>`;
    const envelope=`<?xml version="1.0" encoding="UTF-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Header/><soap12:Body>${body}</soap12:Body></soap12:Envelope>`;
    const action=String(connector.extraConfig?.consultSoapAction??'');
    const response=await this.transport.request({url:consultUrl,method:'POST',tls:{pfx:credential.pfx,passphrase:credential.passphrase},headers:{'content-type':`application/soap+xml; charset=utf-8${action?`; action="${action.replace(/[\"\r\n]/g,'')}"`:''}`,'accept':'application/soap+xml, text/xml'},body:envelope});
    return {httpStatus:response.status,environment:connector.environment,response:response.body.toString('utf8'),protocol:input.protocol};
  }

  async sendConfiguredRest(input:{connectorId:string;grantorCnpj:string;scope:string;payload:Record<string,unknown>}) {
    const connector=await this.security.connector(input.connectorId);
    if(!['REDESIM','JUNTA_COMERCIAL','PREFEITURA','NFSE_MUNICIPAL'].includes(connector.systemCode)) throw new BadRequestException('Selected connector does not support configured REST submission.');
    const credential=await this.security.credentialMaterial(connector.certificateId,connector.systemCode==='PREFEITURA'?'NFSE':'REDESIM');
    await this.security.assertGrantorEstablishment(input.grantorCnpj);
    const requiredScope:Record<string,string>={REDESIM:'REDESIM_REGISTER',JUNTA_COMERCIAL:'JUNTA_REGISTER',PREFEITURA:'PREFEITURA_LICENSING',NFSE_MUNICIPAL:'NFSE_EMIT'};
    const scope=requiredScope[connector.systemCode];
    if(!scope || input.scope!==scope) throw new BadRequestException(`Connector ${connector.systemCode} requires authorization scope ${scope??'configured by provider'}.`);
    await this.security.assertProcuration(connector.procurationId,input.grantorCnpj,scope);
    const result=await this.transport.json({url:connector.endpointUrl,method:'POST',tls:{pfx:credential.pfx,passphrase:credential.passphrase},payload:input.payload});
    return {systemCode:connector.systemCode,...result,transmissionAttempted:true};
  }

  async validateXml(input:{system:'NFE'|'NFCE'|'CTE'|'NFSE_NACIONAL'|'NFSE_ABRASF'|'ESOCIAL';xml:string}) {
    safeXmlBody(input.xml);
    const result=await this.xsd.validate(input.system,input.xml);
    return {...result,officialSchemaValidation:result.valid};
  }

  private certificatePurpose(systemCode:string):string {
    if(systemCode==='SEFAZ_NFE') return 'NFE'; if(systemCode==='SEFAZ_NFCE') return 'NFCE'; if(systemCode==='SEFAZ_CTE') return 'CTE';
    if(systemCode==='ESOCIAL') return 'ESOCIAL'; if(systemCode.startsWith('NFSE')) return 'NFSE';
    if(systemCode==='REDESIM'||systemCode==='JUNTA_COMERCIAL') return 'REDESIM'; return systemCode;
  }
}
