import { checkEndpoint } from './esocial-communication.js';
import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import { createSecureContext } from 'node:tls';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';

export interface StoredCredentialMaterial { pfx: Buffer; passphrase: string; id: string; subject: string; validUntil: string; revocationStatus: string; }

@Injectable()
export class OfficialSecurityService {
  constructor(private readonly db: TenantDatabaseService) {}
  private tenant() { return this.db.currentTenantId(); }
  private key(): Buffer {
    const raw = process.env.ORBE_PII_ENCRYPTION_KEY;
    if (!raw) throw new Error('ORBE_PII_ENCRYPTION_KEY is required for government certificate storage.');
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32 || key.toString('base64') !== raw) throw new Error('ORBE_PII_ENCRYPTION_KEY must be canonical base64 for 32 bytes.');
    return key;
  }
  private encrypt(value: Buffer, aad: string) {
    const nonce = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', this.key(), nonce);
    cipher.setAAD(Buffer.from(aad)); const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
    return { ciphertext, nonce, tag: cipher.getAuthTag() };
  }
  private decrypt(ciphertext: Buffer, nonce: Buffer, tag: Buffer, aad: string) {
    const decipher = createDecipheriv('aes-256-gcm', this.key(), nonce); decipher.setAAD(Buffer.from(aad)); decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }
  private async certificateFromPfx(pfx: Buffer, passphrase: string): Promise<{ certificate: X509Certificate; pem: string }> {
    createSecureContext({ pfx, passphrase, minVersion: 'TLSv1.2' });
    const dir = await mkdtemp(join(tmpdir(), 'orbe-pfx-')); const file = join(dir, 'credential.p12');
    try {
      await writeFile(file, pfx, { mode: 0o600 });
      const pem = await new Promise<string>((resolve, reject) => {
        const child = spawn(process.env.ORBE_OPENSSL_BIN ?? 'openssl', ['pkcs12','-in',file,'-clcerts','-nokeys','-passin','stdin'], { stdio: ['pipe','pipe','pipe'], windowsHide: true });
        const stdout: Buffer[] = []; const stderr: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk)); child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
        child.on('error', reject); child.on('close', (code) => code === 0 ? resolve(Buffer.concat(stdout).toString('utf8')) : reject(new Error(Buffer.concat(stderr).toString('utf8').slice(0,1000) || 'Unable to inspect PKCS#12 certificate.')));
        child.stdin.end(`${passphrase}\n`);
      });
      const match = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
      if (!match) throw new Error('PKCS#12 does not contain a client certificate.');
      return { certificate: new X509Certificate(match[0]), pem: match[0] };
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  private async verifyCertificateRevocation(certificatePem:string):Promise<{status:'good'|'unknown';checkedAt:string|null}> {
    const ca=process.env.ORBE_ICP_BRASIL_CA_BUNDLE;const crl=process.env.ORBE_ICP_BRASIL_CRL_FILE;
    if(!ca||!crl)return {status:'unknown',checkedAt:null};
    const dir=await mkdtemp(join(tmpdir(),'orbe-crl-check-'));const certPath=join(dir,'certificate.pem');
    try{
      await writeFile(certPath,certificatePem,{mode:0o600});
      await new Promise<void>((resolveRun,reject)=>{const child=spawn(process.env.ORBE_OPENSSL_BIN??'openssl',['verify','-CAfile',ca,'-CRLfile',crl,'-crl_check_all',certPath],{stdio:['ignore','pipe','pipe'],windowsHide:true});const out:Buffer[]=[];const err:Buffer[]=[];child.stdout.on('data',(c:Buffer)=>out.push(c));child.stderr.on('data',(c:Buffer)=>err.push(c));child.on('error',reject);child.on('close',(code)=>code===0?resolveRun():reject(new Error(Buffer.concat(err).toString('utf8')||Buffer.concat(out).toString('utf8')||'Certificate revocation check failed.')));});
      return {status:'good',checkedAt:new Date().toISOString()};
    }catch(error){throw new BadRequestException(`ICP-Brasil certificate revocation check failed: ${error instanceof Error?error.message:String(error)}`);}finally{await rm(dir,{recursive:true,force:true});}
  }

  async createCredential(userId: string, input: { name: string; pfxBase64: string; passphrase: string; purposes: string[] }) {
    if (!input.name?.trim() || !input.pfxBase64 || typeof input.passphrase !== 'string') throw new BadRequestException('name, pfxBase64 and passphrase are required.');
    const pfx = Buffer.from(input.pfxBase64, 'base64');
    if (!pfx.length || pfx.length > 10 * 1024 * 1024 || pfx.toString('base64').replace(/=+$/,'') !== input.pfxBase64.replace(/=+$/,'')) throw new BadRequestException('PKCS#12 file is invalid or exceeds 10 MB.');
    const purposes = [...new Set(input.purposes ?? [])];
    const allowed = new Set(['NFE','NFCE','CTE','NFSE','ESOCIAL','SPED','REDESIM','JUNTA_COMERCIAL']);
    if (!purposes.length || purposes.some((item) => !allowed.has(item))) throw new BadRequestException('At least one supported certificate purpose is required.');
    let certificate: X509Certificate; let certificatePem='';
    try { const inspected=await this.certificateFromPfx(pfx, input.passphrase); certificate=inspected.certificate; certificatePem=inspected.pem; }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid PKCS#12 certificate or passphrase.'); }
    const validFrom = new Date(certificate.validFrom); const validTo = new Date(certificate.validTo); const now = new Date();
    const revocationStatus=await this.verifyCertificateRevocation(certificatePem);
    if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime()) || validFrom > now || validTo <= now) throw new BadRequestException('Certificate is not currently valid.');
    const id = randomUUID();
    const payload = Buffer.from(JSON.stringify({ pfxBase64: pfx.toString('base64'), passphrase: input.passphrase }), 'utf8');
    const encrypted = this.encrypt(payload, `${this.tenant()}:${id}:government-credential:v1`);
    const pfxHash = createHash('sha256').update(pfx).digest('hex');
    const fingerprint = certificate.fingerprint256.replace(/:/g,'').toLowerCase();
    const result = await this.db.query(`INSERT INTO government.integration_credentials(tenant_id,id,credential_name,purposes,encrypted_payload,nonce,auth_tag,pfx_sha256,certificate_subject,certificate_issuer,certificate_serial,certificate_fingerprint,valid_from,valid_until,revocation_status,revocation_checked_at,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id,credential_name AS name,purposes,certificate_subject AS subject,certificate_issuer AS issuer,certificate_serial AS serial,certificate_fingerprint AS fingerprint,valid_from AS "validFrom",valid_until AS "validUntil",revocation_status AS "revocationStatus",revocation_checked_at AS "revocationCheckedAt",status,created_at AS "createdAt"`, [this.tenant(),id,input.name.trim(),purposes,encrypted.ciphertext,encrypted.nonce,encrypted.tag,pfxHash,certificate.subject,certificate.issuer,certificate.serialNumber,fingerprint,validFrom.toISOString(),validTo.toISOString(),revocationStatus.status,revocationStatus.checkedAt,userId]);
    return requiredRow(result);
  }
  async listCredentials() {
    const result = await this.db.query(`SELECT id,credential_name AS name,purposes,certificate_subject AS subject,certificate_issuer AS issuer,certificate_serial AS serial,certificate_fingerprint AS fingerprint,valid_from AS "validFrom",valid_until AS "validUntil",revocation_status AS "revocationStatus",revocation_checked_at AS "revocationCheckedAt",status,created_at AS "createdAt" FROM government.integration_credentials WHERE tenant_id=$1 ORDER BY created_at DESC`, [this.tenant()]);
    return result.rows;
  }
  async credentialMaterial(id: string, purpose: string): Promise<StoredCredentialMaterial> {
    const result = await this.db.query(`SELECT id,purposes,encrypted_payload,nonce,auth_tag,certificate_subject AS subject,valid_until AS "validUntil",revocation_status AS "revocationStatus",status FROM government.integration_credentials WHERE tenant_id=$1 AND id=$2`, [this.tenant(),id]);
    if (!result.rowCount) throw new NotFoundException('Government certificate not found.');
    const row = requiredRow(result);
    if (row.status !== 'active' || new Date(row.validUntil).getTime() <= Date.now()) throw new ConflictException('Government certificate is inactive or expired.');
    if(process.env.NODE_ENV==='production' && process.env.ORBE_REQUIRE_CERT_REVOCATION_CHECK!=='false' && row.revocationStatus!=='good') throw new ConflictException('Production government calls require a current successful ICP-Brasil certificate revocation check.');
    if (!(row.purposes as string[]).includes(purpose)) throw new ConflictException(`Certificate is not authorized for ${purpose}.`);
    const plaintext = this.decrypt(row.encrypted_payload, row.nonce, row.auth_tag, `${this.tenant()}:${id}:government-credential:v1`);
    const payload = JSON.parse(plaintext.toString('utf8')) as { pfxBase64: string; passphrase: string };
    const pfx = Buffer.from(payload.pfxBase64,'base64');
    createSecureContext({ pfx, passphrase: payload.passphrase, minVersion: 'TLSv1.2' });
    return { pfx, passphrase: payload.passphrase, id, subject: row.subject, validUntil: new Date(row.validUntil).toISOString(), revocationStatus: row.revocationStatus };
  }
  async createProcuration(userId: string, input: { credentialId: string; grantorCnpj: string; representativeCnpj: string; scopes: string[]; validFrom: string; validUntil: string; evidenceDocumentId: string }) {
    const grantor = normalizeCnpj(input.grantorCnpj); const representative = normalizeCnpj(input.representativeCnpj);
    const credential=await this.db.query(`SELECT id,status,certificate_subject AS subject,valid_until AS "validUntil" FROM government.integration_credentials WHERE tenant_id=$1 AND id=$2`,[this.tenant(),input.credentialId]);
    if(!credential.rowCount || requiredRow(credential).status!=='active' || new Date(requiredRow(credential).validUntil).getTime()<=Date.now()) throw new ConflictException('An active, unexpired ICP-Brasil certificate must be linked to the procuration.');
    const subject=String(requiredRow(credential).subject);
    const subjectCnpj=subject.match(/(?:serialNumber|SERIALNUMBER)\s*=\s*(?:[^0-9A-Z]*)([0-9A-Z]{12}[0-9]{2})/i)?.[1];
    if(subjectCnpj && normalizeCnpj(subjectCnpj)!==representative) throw new BadRequestException('Procuration representative CNPJ does not match the certificate subject serial number.');
    if (!isValidCnpj(grantor) || !isValidCnpj(representative) || grantor === representative) throw new BadRequestException('Grantor and representative CNPJs must be valid and different.');
    const allowedScopes = new Set(['NFE_EMIT','NFE_CANCEL','NFCE_EMIT','CTE_EMIT','NFSE_EMIT','NFSE_READ','NFSE_EVENT','ESOCIAL_SEND','ESOCIAL_READ','SPED_TRANSMIT','REDESIM_VIABILITY','REDESIM_REGISTER','REDESIM_LICENSE','JUNTA_REGISTER','JUNTA_CONSULT','PREFEITURA_LICENSING']);
    if (!input.scopes?.length || input.scopes.some((scope)=>!allowedScopes.has(scope)) || !input.evidenceDocumentId) throw new BadRequestException('Scopes must be selected from the supported government authorization catalog, and evidenceDocumentId is required.');
    const from = new Date(input.validFrom); const until = new Date(input.validUntil);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(until.getTime()) || until < from || until <= new Date()) throw new BadRequestException('Procuration validity interval is invalid or expired.');
    const doc = await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(),input.evidenceDocumentId]);
    if (!doc.rowCount) throw new NotFoundException('Active procuration evidence document not found.');
    const result = await this.db.query(`INSERT INTO government.integration_procurations(tenant_id,credential_id,grantor_cnpj,representative_cnpj,scopes,valid_from,valid_until,evidence_document_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,grantor_cnpj AS "grantorCnpj",representative_cnpj AS "representativeCnpj",scopes,valid_from AS "validFrom",valid_until AS "validUntil",status,evidence_document_id AS "evidenceDocumentId",created_at AS "createdAt"`, [this.tenant(),input.credentialId,grantor,representative,input.scopes,from.toISOString().slice(0,10),until.toISOString().slice(0,10),input.evidenceDocumentId,userId]);
    return requiredRow(result);
  }
  async approveProcuration(userId: string, id: string, approved: boolean) {
    const result = await this.db.query(`UPDATE government.integration_procurations SET status=$3,approved_by=$4,approved_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status='pending_review' RETURNING id,status,grantor_cnpj AS "grantorCnpj",representative_cnpj AS "representativeCnpj",scopes,valid_until AS "validUntil"`, [this.tenant(),id,approved?'active':'rejected',userId]);
    if (!result.rowCount) throw new NotFoundException('Pending procuration not found.');
    return requiredRow(result);
  }
  async assertGrantorEstablishment(cnpj: string) {
    const normalized=normalizeCnpj(cnpj);
    if(!isValidCnpj(normalized)) throw new BadRequestException('A valid grantor CNPJ is required.');
    const result=await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND cnpj=$2 AND status='active' LIMIT 1`,[this.tenant(),normalized]);
    if(!result.rowCount) throw new NotFoundException('Grantor CNPJ is not an active establishment in the current tenant.');
  }

  async assertProcuration(id: string | null | undefined, grantorCnpj: string, scope: string) {
    if (!id) throw new ConflictException('An approved electronic procuration is required for this government operation.');
    const result = await this.db.query(`SELECT id FROM government.integration_procurations WHERE tenant_id=$1 AND id=$2 AND grantor_cnpj=$3 AND status='active' AND valid_from<=current_date AND valid_until>=current_date AND $4=ANY(scopes)`, [this.tenant(),id,normalizeCnpj(grantorCnpj),scope]);
    if (!result.rowCount) throw new ConflictException('No active approved procuration grants this operation for the selected CNPJ.');
  }
  async createConnector(userId: string, input: { systemCode: string; jurisdiction: string; environment: 'HOMOLOGATION'|'PRODUCTION'; endpointUrl?: string; apiVersion: string; certificateId?: string; procurationId?: string; soapAction?: string; extraConfig?: Record<string,unknown> }) {
    const defaultEndpoints:Record<string,string>={
      ESOCIAL_PRODUCTION:'https://webservices.envio.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc',
      ESOCIAL_HOMOLOGATION:'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc',
      NFSE_NACIONAL_1_01_HOMOLOGATION:'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional',
      NFSE_NACIONAL_1_01_PRODUCTION:'https://sefin.nfse.gov.br/SefinNacional',
      NFSE_NACIONAL_1_02_PRODUCTION:'https://sefin.nfse.gov.br/v2'
    };
    const defaultKey=input.systemCode==='ESOCIAL'?`ESOCIAL_${input.environment}`:input.systemCode==='NFSE_NACIONAL'?`NFSE_NACIONAL_${input.apiVersion.replace('v','').replace('.','_')}_${input.environment}`:'';
    const endpointUrl=input.endpointUrl?.trim() || defaultEndpoints[defaultKey];
    if(!endpointUrl) throw new BadRequestException('endpointUrl is required for this government system and jurisdiction.');
    const url = new URL(endpointUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new BadRequestException('Government connector endpoint must be HTTPS and cannot contain embedded credentials.');
    const allowed = new Set((process.env.ORBE_GOVERNMENT_ALLOWED_HOSTS ?? '').split(',').map((host)=>host.trim().toLowerCase()).filter(Boolean));
    if (!allowed.has(url.hostname.toLowerCase())) throw new BadRequestException(`Host ${url.hostname} is not in ORBE_GOVERNMENT_ALLOWED_HOSTS.`);
    checkEndpoint(input.systemCode,input.environment,endpointUrl);
    const allowedSystems = ['SEFAZ_NFE','SEFAZ_NFCE','SEFAZ_CTE','NFSE_NACIONAL','NFSE_MUNICIPAL','ESOCIAL','REDESIM','JUNTA_COMERCIAL','PREFEITURA'];
    if (!allowedSystems.includes(input.systemCode)) throw new BadRequestException('Unsupported government system code.');
    if(input.soapAction && (input.soapAction.length>512 || /[\r\n\"]/.test(input.soapAction))) throw new BadRequestException('SOAPAction must be a valid URI without control characters or quotes.');
    const extra= input.extraConfig ?? {};
    if(input.systemCode==='ESOCIAL' && typeof extra.consultEndpointUrl!=='string'){extra.consultEndpointUrl=input.environment==='PRODUCTION'?'https://webservices.consulta.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc':'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc';}
    const forbiddenKey = (value:unknown):boolean => { if(!value || typeof value!=='object') return false; return Object.entries(value as Record<string,unknown>).some(([key,nested]) => /(secret|password|token|passphrase|private.?key|pfx|certificate.?data)/i.test(key) || forbiddenKey(nested)); };
    if(forbiddenKey(extra)) throw new BadRequestException('Do not store secrets or certificate material in connector extraConfig; use the encrypted credential vault.');
    if(typeof extra.consultEndpointUrl==='string'){const consult=new URL(extra.consultEndpointUrl);if(consult.protocol!=='https:'||!allowed.has(consult.hostname.toLowerCase())||consult.username||consult.password||consult.hash)throw new BadRequestException('consultEndpointUrl must be HTTPS and its host must be in ORBE_GOVERNMENT_ALLOWED_HOSTS.');}
    if(input.systemCode==='ESOCIAL'&&typeof extra.consultEndpointUrl==='string')
      checkEndpoint(input.systemCode,input.environment,extra.consultEndpointUrl);
    if(typeof extra.consultSoapAction==='string'&&(extra.consultSoapAction.length>512||/[\r\n\"]/.test(extra.consultSoapAction)))throw new BadRequestException('consultSoapAction must be a URI without control characters or quotes.');
    for(const key of ['soapBodyNamespace','esocialSoapNamespace','esocialConsultNamespace']){const value=extra[key];if(value!==undefined&&(typeof value!=='string'||!/^https:\/\//.test(value)||/[\"'<>\r\n]/.test(value)))throw new BadRequestException(`${key} must be a valid HTTPS XML namespace URI.`);}
    const result = await this.db.query(`INSERT INTO government.connector_configs(tenant_id,system_code,jurisdiction,environment,endpoint_url,api_version,certificate_id,procuration_id,soap_action,extra_config,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING id,system_code AS "systemCode",jurisdiction,environment,endpoint_url AS "endpointUrl",api_version AS "apiVersion",certificate_id AS "certificateId",procuration_id AS "procurationId",status`, [this.tenant(),input.systemCode,input.jurisdiction.trim().toUpperCase(),input.environment,url.toString(),input.apiVersion,input.certificateId??null,input.procurationId??null,input.soapAction??null,JSON.stringify(extra),userId]);
    return requiredRow(result);
  }
  async listConnectors() {
    const result = await this.db.query(`SELECT id,system_code AS "systemCode",jurisdiction,environment,endpoint_url AS "endpointUrl",api_version AS "apiVersion",certificate_id AS "certificateId",procuration_id AS "procurationId",status,last_tested_at AS "lastTestedAt",last_test_status AS "lastTestStatus",last_test_summary AS "lastTestSummary" FROM government.connector_configs WHERE tenant_id=$1 ORDER BY system_code,jurisdiction,environment`, [this.tenant()]);
    return result.rows;
  }
  async connectorForTest(id: string) {
    const result = await this.db.query(`SELECT id,system_code AS "systemCode",jurisdiction,environment,endpoint_url AS "endpointUrl",api_version AS "apiVersion",certificate_id AS "certificateId",procuration_id AS "procurationId",soap_action AS "soapAction",extra_config AS "extraConfig",status FROM government.connector_configs WHERE tenant_id=$1 AND id=$2 AND status IN ('draft','active')`, [this.tenant(),id]);
    if (!result.rowCount) throw new NotFoundException('Government connector not found.');
    return requiredRow(result);
  }

  async connector(id: string) {
    const result = await this.db.query(`SELECT id,system_code AS "systemCode",jurisdiction,environment,endpoint_url AS "endpointUrl",api_version AS "apiVersion",certificate_id AS "certificateId",procuration_id AS "procurationId",soap_action AS "soapAction",extra_config AS "extraConfig",status FROM government.connector_configs WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(),id]);
    if (!result.rowCount) throw new NotFoundException('Active government connector not found.');
    return requiredRow(result);
  }
  async activateConnector(id: string) {
    const result = await this.db.query(`SELECT id,system_code AS "systemCode",certificate_id AS "certificateId",procuration_id AS "procurationId",environment,last_test_status AS "lastTestStatus" FROM government.connector_configs WHERE tenant_id=$1 AND id=$2 AND status='draft'`, [this.tenant(),id]);
    if (!result.rowCount) throw new NotFoundException('Draft government connector not found.');
    const row=requiredRow(result);
    if(row.lastTestStatus!=='success') throw new ConflictException('Run a successful TLS/mTLS connector test before activation.');
    if (!row.certificateId || (row.systemCode!=='ESOCIAL' && !row.procurationId)) throw new ConflictException('Connector activation requires a valid client certificate and, except for eSocial, an approved procuration.');
    const purposes:Record<string,string>={SEFAZ_NFE:'NFE',SEFAZ_NFCE:'NFCE',SEFAZ_CTE:'CTE',NFSE_NACIONAL:'NFSE',NFSE_MUNICIPAL:'NFSE',ESOCIAL:'ESOCIAL',REDESIM:'REDESIM',JUNTA_COMERCIAL:'REDESIM',PREFEITURA:'NFSE'};
    await this.credentialMaterial(row.certificateId,purposes[row.systemCode]??row.systemCode);
    if(row.environment==='PRODUCTION' && process.env.ORBE_REQUIRE_CERT_REVOCATION_CHECK!=='false'){const rev=await this.db.query(`SELECT revocation_status FROM government.integration_credentials WHERE tenant_id=$1 AND id=$2`,[this.tenant(),row.certificateId]);if(rev.rows[0]?.revocation_status!=='good')throw new ConflictException('Production connector activation requires a successful ICP-Brasil CRL revocation check. Configure ORBE_ICP_BRASIL_CRL_FILE and re-import the certificate.');}
    if(row.procurationId){const procuration=await this.db.query(`SELECT id FROM government.integration_procurations WHERE tenant_id=$1 AND id=$2 AND credential_id=$3 AND status='active' AND valid_from<=current_date AND valid_until>=current_date`,[this.tenant(),row.procurationId,row.certificateId]);if(!procuration.rowCount) throw new ConflictException('Connector procuration is not approved, is not linked to its certificate or has expired.');}
    const updated=await this.db.query(`UPDATE government.connector_configs SET status='active',updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,system_code AS "systemCode",environment`,[this.tenant(),id]);
    return updated.rows[0];
  }

  async updateConnectorTest(id: string, success: boolean, summary: string) {
    await this.db.query(`UPDATE government.connector_configs SET last_tested_at=now(),last_test_status=$3,last_test_summary=$4,updated_at=now() WHERE tenant_id=$1 AND id=$2`, [this.tenant(),id,success?'success':'failed',summary.slice(0,2000)]);
  }
}
