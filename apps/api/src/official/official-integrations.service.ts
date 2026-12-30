import { readSefazReply } from './sefaz-reply.js';
import { parseConsultResult, parseSendResult } from './esocial-communication.js';
import { requiredRow } from '../database/required-row.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
import { DOCUMENT_STORAGE } from '../production/storage/document-storage.factory.js';
import type { DocumentStoragePort } from '../production/storage/document-storage.port.js';
import { normalizeCnpj } from '../common/cnpj.js';
import { OfficialXsdValidator } from './official-xsd-validator.js';
import { OfficialXmlSignatureVerifier } from './official-xml-signature.js';
import { OfficialGovernmentAdaptersService } from './official-government-adapters.service.js';
import { at, safeXml, scalar, decodeDocumentBytes, parseFiscalXml, validateEsocialEventXml, validateSpedText, type EsocialEventCode, type FiscalXmlKind, type ParsedFiscalXml, type SpedKind, type SpedValidationResult } from './official-formats.js';

@Injectable()
export class OfficialIntegrationsService {
  constructor(private readonly db: TenantDatabaseService, @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStoragePort, private readonly xsd: OfficialXsdValidator, private readonly signature: OfficialXmlSignatureVerifier, private readonly adapters: OfficialGovernmentAdaptersService) {}
  private tenant() { return this.db.currentTenantId(); }
  private async audit(action: string, entityType: string, entityId: string, details: Record<string, unknown>) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,core.current_user_id(),$2,$3,$4,$5::jsonb)`, [this.tenant(), action, entityType, entityId, JSON.stringify(details)]);
  }
  private async sourceDocument(id: string): Promise<{ storageKey: string; fileName: string; mediaType: string; byteSize: number | string; sha256: string; status: string; bytes: Buffer }> {
    const result = await this.db.query(`SELECT id,storage_key AS "storageKey",file_name AS "fileName",media_type AS "mediaType",byte_size AS "byteSize",sha256,status FROM docs.documents WHERE tenant_id=$1 AND id=$2`, [this.tenant(), id]);
    if (!result.rowCount || requiredRow(result).status !== 'active') throw new NotFoundException('Source document not found, inactive or outside the current tenant.');
    const row = result.rows[0] as { storageKey: string; fileName: string; mediaType: string; byteSize: number | string; sha256: string; status: string };
    const bytes = await this.storage.get(row.storageKey);
    if (bytes.length !== Number(row.byteSize)) throw new ConflictException('Stored document size does not match its GED metadata.');
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== String(row.sha256).trim().toLowerCase()) throw new ConflictException('Stored document SHA-256 does not match its GED metadata.');
    return { ...row, bytes };
  }
  async importFiscalXml(userId: string, input: { establishmentId: string; sourceDocumentId: string; expectedKind?: FiscalXmlKind }) {
    if (!input.establishmentId || !input.sourceDocumentId) throw new BadRequestException('establishmentId and sourceDocumentId are required.');
    const establishment = await this.db.query(`SELECT id,cnpj FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), input.establishmentId]);
    if (!establishment.rowCount) throw new NotFoundException('Active establishment not found.');
    const document = await this.sourceDocument(input.sourceDocumentId);
    if (document.bytes.length > 10 * 1024 * 1024) throw new BadRequestException('Fiscal XML exceeds the 10 MB limit.');
    let parsed: ParsedFiscalXml;
    try { parsed = parseFiscalXml(decodeDocumentBytes(document.bytes, document.mediaType), input.expectedKind); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Fiscal XML validation failed.'); }
    const establishmentCnpj = normalizeCnpj(String(requiredRow(establishment).cnpj));
    if (parsed.issuerCnpj !== establishmentCnpj && parsed.recipientCnpj !== establishmentCnpj) throw new ConflictException('The establishment CNPJ is neither issuer nor recipient of this fiscal document.');
    const xmlText = decodeDocumentBytes(document.bytes, document.mediaType);
    const schemaSystem = parsed.kind === 'NFE' ? 'NFE' : parsed.kind === 'NFCE' ? 'NFCE' : parsed.kind === 'CTE' ? 'CTE' : parsed.kind === 'NFSE_NACIONAL' ? 'NFSE_NACIONAL' : 'NFSE_ABRASF';
    const xsdReport = await this.xsd.validate(schemaSystem, xmlText);
    const duplicate = await this.db.query(`SELECT id FROM government.fiscal_xml_imports WHERE tenant_id=$1 AND (source_document_id=$2 OR (access_key IS NOT NULL AND access_key=$3)) LIMIT 1`, [this.tenant(), input.sourceDocumentId, parsed.accessKey]);
    if (duplicate.rowCount) throw new ConflictException('This fiscal XML document or access key has already been imported.');
    const closedPeriod = await this.db.query(`SELECT id FROM tax.period_closures WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3`, [this.tenant(), input.establishmentId, parsed.competence]);
    if (closedPeriod.rowCount) throw new ConflictException('Fiscal competence is closed; reopen it through the controlled period workflow before importing new XML.');
    const importStatus = xsdReport.valid ? 'imported' : xsdReport.schemaInstalled ? 'rejected' : 'awaiting_schema';
    let inserted: { rows: Array<Record<string, any>> };
    try { inserted = await this.db.query(`INSERT INTO government.fiscal_xml_imports(tenant_id,establishment_id,source_document_id,document_kind,access_key,document_number,series,issued_at,competence,issuer_cnpj,recipient_cnpj,gross_amount_cents,tax_amount_cents,tax_amount_basis,xml_hash,normalized_payload,status,xsd_status,schema_version,xsd_report,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20::jsonb,$21) RETURNING id,document_kind AS "documentKind",access_key AS "accessKey",document_number AS "documentNumber",series,issued_at AS "issuedAt",competence,issuer_cnpj AS "issuerCnpj",recipient_cnpj AS "recipientCnpj",gross_amount_cents AS "grossAmountCents",tax_amount_cents AS "taxAmountCents",tax_amount_basis AS "taxAmountBasis",status,xsd_status AS "xsdStatus",schema_version AS "schemaVersion",created_at AS "createdAt"`, [this.tenant(), input.establishmentId, input.sourceDocumentId, parsed.kind, parsed.accessKey, parsed.documentNumber, parsed.series, parsed.issuedAt.slice(0,10), parsed.competence, parsed.issuerCnpj, parsed.recipientCnpj, parsed.grossAmountCents, parsed.taxAmountCents, parsed.taxAmountBasis, parsed.xmlHash, JSON.stringify(parsed.normalized), importStatus, xsdReport.valid ? 'valid' : xsdReport.schemaInstalled ? 'invalid' : 'not_installed', xsdReport.schemaVersion, JSON.stringify(xsdReport), userId]); } catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === '23505') throw new ConflictException('This fiscal XML document or access key has already been imported.'); throw error; }
    await this.audit('official.fiscal_xml.imported', 'fiscal_xml_import', requiredRow(inserted).id, { documentKind: parsed.kind, competence: parsed.competence, xmlHash: parsed.xmlHash, xsdValid: xsdReport.valid, schemaVersion: xsdReport.schemaVersion });
    return { ...inserted.rows[0], validation: { xmlWellFormed: true, sha256Verified: true, establishmentMatched: true, fiscalCalculationPerformed: false, officialAuthorizationVerified: false, xsdValidationPerformed: xsdReport.valid, xsdReport } };
  }
  async listFiscalXmlImports(input: { establishmentId?: string; competence?: string; limit?: number }) {
    if (input.competence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('competence must use YYYY-MM.');
    const requested = Number(input.limit ?? 50);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(Math.trunc(requested), 1), 200) : 50;
    const result = await this.db.query(`SELECT id,establishment_id AS "establishmentId",source_document_id AS "sourceDocumentId",document_kind AS "documentKind",access_key AS "accessKey",document_number AS "documentNumber",series,issued_at AS "issuedAt",competence,issuer_cnpj AS "issuerCnpj",recipient_cnpj AS "recipientCnpj",gross_amount_cents AS "grossAmountCents",tax_amount_cents AS "taxAmountCents",tax_amount_basis AS "taxAmountBasis",status,xsd_status AS "xsdStatus",schema_version AS "schemaVersion",xsd_report AS "xsdReport",created_at AS "createdAt" FROM government.fiscal_xml_imports WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2) AND ($3::char(7) IS NULL OR competence=$3) ORDER BY created_at DESC LIMIT $4`, [this.tenant(), input.establishmentId ?? null, input.competence ?? null, limit]);
    return result.rows;
  }
  async validateSpedFile(userId: string, input: { establishmentId: string; sourceDocumentId: string; kind: SpedKind; competence: string }) {
    if (!input.establishmentId || !input.sourceDocumentId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('establishmentId, sourceDocumentId and competence YYYY-MM are required.');
    if (!['EFD_ICMS_IPI', 'EFD_CONTRIBUICOES', 'ECD', 'ECF'].includes(input.kind)) throw new BadRequestException('Unsupported SPED file type.');
    const establishment = await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), input.establishmentId]);
    if (!establishment.rowCount) throw new NotFoundException('Active establishment not found.');
    const document = await this.sourceDocument(input.sourceDocumentId);
    if (document.bytes.length > 30 * 1024 * 1024) throw new BadRequestException('SPED file exceeds the 30 MB limit.');
    let report: SpedValidationResult;
    try { report = validateSpedText(input.kind, decodeDocumentBytes(document.bytes, document.mediaType)); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'SPED validation failed.'); }
    const existing = await this.db.query(`SELECT id FROM government.submission_packages WHERE tenant_id=$1 AND source_document_id=$2 AND package_type=$3 AND environment='PVA'`, [this.tenant(), input.sourceDocumentId, input.kind]);
    if (existing.rowCount) throw new ConflictException('This source document already has a submission package of this SPED type.');
    const status = report.validStructure ? 'prepared' : 'blocked';
    const packageRow = await this.db.query(`INSERT INTO government.submission_packages(tenant_id,establishment_id,source_document_id,system_code,package_type,environment,payload_format,content_hash,validation_report,status,external_system,created_by) VALUES($1,$2,$3,'SPED',$4,'PVA','TXT',$5,$6::jsonb,$7,$8,$9) RETURNING id,system_code AS "systemCode",package_type AS "packageType",environment,payload_format AS "payloadFormat",content_hash AS "contentHash",validation_report AS "validationReport",status,external_system AS "externalSystem",created_at AS "createdAt"`, [this.tenant(), input.establishmentId, input.sourceDocumentId, input.kind, report.contentHash, JSON.stringify(report), status, `PVA_${input.kind}`, userId]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id) VALUES($1,$2,'SPED_VALIDATED',$3,$4::jsonb,$5)`, [this.tenant(), requiredRow(packageRow).id, report.validStructure ? 'SPED estruturalmente validado; handoff ao PVA obrigatório.' : 'SPED bloqueado por inconsistências estruturais.', JSON.stringify({ report }), userId]);
    await this.audit('official.sped.validated', 'submission_package', requiredRow(packageRow).id, { kind: input.kind, validStructure: report.validStructure, totalRecords: report.totalRecords });
    return { ...packageRow.rows[0], report, officialTransmissionAvailable: false, nextStep: report.validStructure ? 'IMPORT_IN_OFFICIAL_PVA_AND_RUN_LAYOUT_VALIDATION' : 'CORRECT_SOURCE_FILE' };
  }
  async prepareEsocialEvent(userId: string, input: { establishmentId: string; sourceDocumentId: string; eventCode: EsocialEventCode; competence: string; environment: 'HOMOLOGATION' | 'PRODUCTION' }) {
    if (!input.establishmentId || !input.sourceDocumentId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence)) throw new BadRequestException('establishmentId, sourceDocumentId and competence YYYY-MM are required.');
    if (!['HOMOLOGATION','PRODUCTION'].includes(input.environment)) throw new BadRequestException('eSocial environment must be HOMOLOGATION or PRODUCTION.');
    const establishment = await this.db.query(`SELECT id FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(), input.establishmentId]);
    if (!establishment.rowCount) throw new NotFoundException('Active establishment not found.');
    const document = await this.sourceDocument(input.sourceDocumentId);
    if (document.bytes.length > 10 * 1024 * 1024) throw new BadRequestException('eSocial XML exceeds the 10 MB limit.');
    let report: ReturnType<typeof validateEsocialEventXml>;
    try { report = validateEsocialEventXml(decodeDocumentBytes(document.bytes, document.mediaType), input.eventCode); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'eSocial event validation failed.'); }
    const xmlText = decodeDocumentBytes(document.bytes, document.mediaType);
    const xsdReport = report.signaturePresent ? await this.xsd.validate('ESOCIAL', xmlText) : { valid: false, schemaInstalled: false, schemaVersion: null, schemaFile: null, errors: ['Unsigned event is awaiting XMLDSig. Sign the event and prepare the signed document again for official XSD validation.'], validator: 'xmlstarlet-libxml2' as const };
    const signatureReport = report.signaturePresent ? await this.signature.verify(xmlText,report.eventTag) : { verified: false, report: 'XMLDSig Signature element is missing.' };
    const status = report.signaturePresent && (!xsdReport.valid || !signatureReport.verified) ? 'blocked' : !report.signaturePresent ? 'awaiting_signature' : 'prepared';
    const combinedReport = { ...report, xsdReport, signatureReport, xsdValid: xsdReport.valid, signatureVerified: signatureReport.verified };
    const packageRow = await this.db.query(`INSERT INTO government.submission_packages(tenant_id,establishment_id,source_document_id,system_code,package_type,environment,payload_format,content_hash,validation_report,status,external_system,created_by) VALUES($1,$2,$3,'ESOCIAL',$4,$5,'XML',$6,$7::jsonb,$8,$9,$10) RETURNING id,system_code AS "systemCode",package_type AS "packageType",environment,payload_format AS "payloadFormat",content_hash AS "contentHash",validation_report AS "validationReport",status,external_system AS "externalSystem",created_at AS "createdAt"`, [this.tenant(), input.establishmentId, input.sourceDocumentId, input.eventCode, input.environment, report.xmlHash, JSON.stringify(combinedReport), status, 'ESOCIAL_WEBSERVICE', userId]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id) VALUES($1,$2,'ESOCIAL_PREPARED',$3,$4::jsonb,$5)`, [this.tenant(), requiredRow(packageRow).id, status === 'blocked' ? 'Evento bloqueado por falha de XSD oficial ou ausência de pacote XSD.' : signatureReport.verified ? 'Evento com XSD e XMLDSig verificados; aguarda conector e procuração válidos.' : 'Evento preparado, mas ainda requer assinatura XMLDSig válida.', JSON.stringify(combinedReport), userId]);
    await this.audit('official.esocial.prepared', 'submission_package', requiredRow(packageRow).id, { eventCode: input.eventCode, signaturePresent: report.signaturePresent, signatureVerified: signatureReport.verified, xsdValid: xsdReport.valid, environment: input.environment });
    return { ...packageRow.rows[0], report: combinedReport, officialTransmissionAvailable: false, nextStep: status === 'blocked' ? 'INSTALL_CORRECT_OFFICIAL_ESOCIAL_XSD_AND_REVALIDATE' : !signatureReport.verified ? 'SIGN_AND_VERIFY_WITH_ICP_BRASIL_CERTIFICATE' : 'CONFIGURE_ESOCIAL_CONNECTOR_AND_APPROVED_PROCURATION' };
  }
  async transmitNfseDps(userId: string, input: { establishmentId: string; sourceDocumentId: string; connectorId: string; grantorCnpj: string }) {
    const establishment=await this.db.query(`SELECT id,cnpj FROM core.establishments WHERE tenant_id=$1 AND id=$2 AND status='active'`,[this.tenant(),input.establishmentId]);
    if(!establishment.rowCount) throw new NotFoundException('Active establishment not found.');
    if(normalizeCnpj(input.grantorCnpj)!==normalizeCnpj(requiredRow(establishment).cnpj)) throw new ConflictException('Grantor CNPJ must match the establishment selected for this NFS-e DPS.');
    const doc=await this.sourceDocument(input.sourceDocumentId);
    const xml=decodeDocumentBytes(doc.bytes,doc.mediaType);
    const tpAmb=scalar(at(safeXml(xml),['DPS','infDPS','tpAmb']));
    if(tpAmb==='1'||tpAmb==='2'){
      const environment=tpAmb==='2'?'HOMOLOGATION':'PRODUCTION';
      await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[this.tenant()+':DPS:'+input.sourceDocumentId.toLowerCase()+':'+environment]);
      const previous=await this.db.query(`SELECT id FROM government.submission_packages
        WHERE tenant_id=$1 AND source_document_id=$2 AND package_type='DPS' AND environment=$3`,[this.tenant(),input.sourceDocumentId,environment]);
      if(previous.rowCount)throw new ConflictException('DPS com tentativa registrada. Confira a situação antes de reenviar.');
    }
    const response=await this.adapters.emitNationalNfse({connectorId:input.connectorId,grantorCnpj:input.grantorCnpj,xmlDps:xml,operation:'emit'});
    const body=response.httpStatus>=200&&response.httpStatus<300?String(response.body):'';
    const protocol=body.match(/<(?:[A-Za-z0-9_]+:)?protocolo(?:NFSe|DPS)?\b[^>]*>([^<]+)</i)?.[1] ?? body.match(/<(?:[A-Za-z0-9_]+:)?nNFSe\b[^>]*>([^<]+)</i)?.[1] ?? null;
    const reference=response.accessKey??protocol;
    const status=reference?'submitted_externally':'blocked';
    const summary=response.accessKey?'Chave de acesso localizada para a DPS. Confira a NFS-e retornada.':
      protocol?'Protocolo recebido.':'Sem confirmação da DPS. Consulte a situação antes de retransmitir.';
    const packageRow=await this.db.query(`INSERT INTO government.submission_packages(tenant_id,establishment_id,source_document_id,system_code,package_type,environment,payload_format,content_hash,validation_report,status,external_system,external_protocol,response_summary,created_by) VALUES($1,$2,$3,'NFSE','DPS',$10,'XML',$4,$5::jsonb,$6,'NFSE_NACIONAL',$7,$8,$9) ON CONFLICT(tenant_id,source_document_id,package_type,environment) DO UPDATE SET validation_report=EXCLUDED.validation_report,status=EXCLUDED.status,external_protocol=EXCLUDED.external_protocol,response_summary=EXCLUDED.response_summary,updated_at=now() RETURNING id,status,external_protocol AS "externalProtocol",response_summary AS "responseSummary"`,[this.tenant(),input.establishmentId,input.sourceDocumentId,createHash('sha256').update(doc.bytes).digest('hex'),JSON.stringify({xsdVersion:response.schemaVersion,xsdValidated:true,signatureVerified:true,httpStatus:response.httpStatus}),status,reference,summary,userId,response.environment]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id) VALUES($1,$2,$3,$4,$5::jsonb,$6)`,[this.tenant(),requiredRow(packageRow).id,reference?'NFSE_SUBMITTED':'NFSE_RESPONSE_RECEIVED',summary,JSON.stringify({connectorId:input.connectorId,httpStatus:response.httpStatus,protocol,accessKey:response.accessKey}),userId]);
    await this.audit('official.nfse.transmission_attempt','submission_package',requiredRow(packageRow).id,{protocol,accessKey:response.accessKey,httpStatus:response.httpStatus});
    return {...packageRow.rows[0],transmissionAttempted:true,protocolDetected:Boolean(protocol),accessKey:response.accessKey,httpStatus:response.httpStatus};
  }

  async transmitEsocialSubmission(userId: string, packageId: string, input: { connectorId: string; grantorCnpj: string }) {
    const packageResult=await this.db.query(`SELECT p.id,p.source_document_id AS "sourceDocumentId",p.environment,p.status,p.content_hash AS "hash",p.package_type AS "packageType",p.validation_report AS "validationReport",e.cnpj AS "establishmentCnpj" FROM government.submission_packages p JOIN core.establishments e ON e.tenant_id=p.tenant_id AND e.id=p.establishment_id WHERE p.tenant_id=$1 AND p.id=$2 AND p.system_code='ESOCIAL' FOR UPDATE OF p`,[this.tenant(),packageId]);
    if(!packageResult.rowCount) throw new NotFoundException('eSocial submission package not found.');
    const pkg=requiredRow(packageResult);
    if(normalizeCnpj(input.grantorCnpj)!==normalizeCnpj(pkg.establishmentCnpj)) throw new ConflictException('Grantor CNPJ must match the establishment linked to this eSocial package.');
    if(pkg.status!=='prepared') throw new ConflictException('Only an XSD- and XMLDSig-verified eSocial package can be transmitted.');
    const doc=await this.sourceDocument(pkg.sourceDocumentId);
    const xml=decodeDocumentBytes(doc.bytes,doc.mediaType);
    if(createHash('sha256').update(xml,'utf8').digest('hex')!==pkg.hash)
      throw new ConflictException('O documento do GED mudou após a preparação do pacote.');
    const response=await this.adapters.sendSoap({connectorId:input.connectorId,grantorCnpj:input.grantorCnpj,scope:'ESOCIAL_SEND',xml,eventCode:pkg.packageType,expectedEnvironment:pkg.environment});
    const {code,protocol,status}=parseSendResult(response.response,response.httpStatus);
    const details={connectorId:input.connectorId,certificateId:response.certificateId,httpStatus:response.httpStatus,code,protocol};
    const summary=status==='blocked'?'Resposta inconclusiva. Confira a recepção antes de tentar novo envio.':
      status==='rejected'?'Lote rejeitado pelo eSocial.':'Lote recebido. Consulte o processamento para confirmar o recibo.';
    const updated=await this.db.query(`UPDATE government.submission_packages SET status=$3,external_system='ESOCIAL_WEBSERVICE',
      external_protocol=$4,response_summary=$5,updated_at=now() WHERE tenant_id=$1 AND id=$2
      RETURNING id,status,external_protocol AS "externalProtocol",response_summary AS "responseSummary",updated_at AS "updatedAt"`,
      [this.tenant(),packageId,status,protocol,summary]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id)
      VALUES($1,$2,$3,$4,$5::jsonb,$6)`,[this.tenant(),packageId,protocol?'ESOCIAL_SUBMITTED':'ESOCIAL_RESPONSE_RECEIVED',summary,JSON.stringify(details),userId]);
    await this.audit(protocol?'official.esocial.submitted':'official.esocial.transmission_attempt','submission_package',packageId,details);
    return {...updated.rows[0],transmissionAttempted:true,protocolDetected:Boolean(protocol),httpStatus:response.httpStatus};
  }

  async consultEsocialSubmission(userId: string, packageId: string, input: { connectorId: string; grantorCnpj: string }) {
    const packageResult=await this.db.query(`SELECT p.id,p.external_protocol AS "externalProtocol",p.status,p.environment,
      e.cnpj AS "establishmentCnpj",p.validation_report->>'eventId' AS "eventId",
      (SELECT ev.metadata->>'certificateId' FROM government.submission_events ev
        WHERE ev.tenant_id=p.tenant_id AND ev.package_id=p.id AND ev.event_code='ESOCIAL_SUBMITTED'
        ORDER BY ev.occurred_at DESC LIMIT 1) AS "certificateId"
      FROM government.submission_packages p JOIN core.establishments e ON e.tenant_id=p.tenant_id AND e.id=p.establishment_id
      WHERE p.tenant_id=$1 AND p.id=$2 AND p.system_code='ESOCIAL' FOR UPDATE OF p`,[this.tenant(),packageId]);
    if(!packageResult.rowCount) throw new NotFoundException('eSocial submission package not found.');
    const pkg=requiredRow(packageResult);
    if(normalizeCnpj(input.grantorCnpj)!==normalizeCnpj(pkg.establishmentCnpj)) throw new ConflictException('Grantor CNPJ must match the establishment linked to this eSocial package.');
    if(!pkg.externalProtocol || pkg.status!=='submitted_externally') throw new ConflictException('Only a submitted eSocial package with an external protocol can be consulted.');
    const response=await this.adapters.consultEsocial({connectorId:input.connectorId,grantorCnpj:input.grantorCnpj,protocol:pkg.externalProtocol,expectedEnvironment:pkg.environment,expectedCertificateId:pkg.certificateId});
    if(response.environment!==pkg.environment) throw new ConflictException('eSocial consultation connector environment does not match the submission environment.');
    const {code:responseCode,receipt,status:newStatus}=parseConsultResult(response.response,response.httpStatus,pkg.externalProtocol,pkg.eventId);
    const summary=receipt?'Evento processado com recibo.':newStatus==='rejected'?'Evento rejeitado.':'Sem recibo confirmado para o evento e o protocolo consultados.';
    const updated=await this.db.query(`UPDATE government.submission_packages SET status=$3,receipt_number=COALESCE($4,receipt_number),response_summary=$5,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,external_protocol AS "externalProtocol",receipt_number AS "receiptNumber",response_summary AS "responseSummary"`,[this.tenant(),packageId,newStatus,receipt,summary]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id) VALUES($1,$2,'ESOCIAL_CONSULTED',$3,$4::jsonb,$5)`,[this.tenant(),packageId,summary,JSON.stringify({connectorId:input.connectorId,httpStatus:response.httpStatus,responseCode,receiptDetected:Boolean(receipt)}),userId]);
    await this.audit('official.esocial.consulted','submission_package',packageId,{responseCode,receiptDetected:Boolean(receipt),status:newStatus});
    return {...updated.rows[0],httpStatus:response.httpStatus,responseCode,receiptDetected:Boolean(receipt)};
  }

  async transmitFiscalXml(userId: string, importId: string, input: { connectorId: string; grantorCnpj: string; environment: 'HOMOLOGATION'|'PRODUCTION' }) {
    const imported=await this.db.query(`SELECT f.id,f.establishment_id AS "establishmentId",e.cnpj AS "establishmentCnpj",f.source_document_id AS "sourceDocumentId",f.document_kind AS "documentKind",f.xsd_status AS "xsdStatus",f.schema_version AS "schemaVersion",f.xml_hash AS "xmlHash",f.issuer_cnpj AS "issuerCnpj",f.recipient_cnpj AS "recipientCnpj" FROM government.fiscal_xml_imports f JOIN core.establishments e ON e.tenant_id=f.tenant_id AND e.id=f.establishment_id WHERE f.tenant_id=$1 AND f.id=$2`,[this.tenant(),importId]);
    if(!imported.rowCount) throw new NotFoundException('Fiscal XML import not found.');
    const row=requiredRow(imported);
    if(normalizeCnpj(input.grantorCnpj)!==normalizeCnpj(row.establishmentCnpj)) throw new ConflictException('Grantor CNPJ must match the establishment linked to this fiscal document.');
    if(row.xsdStatus!=='valid') throw new ConflictException('Fiscal XML cannot be transmitted until the official XSD validation passes.');
    const expectedSystem:Record<string,string>={NFE:'SEFAZ_NFE',NFCE:'SEFAZ_NFCE',CTE:'SEFAZ_CTE'};
    const system=expectedSystem[row.documentKind];
    if(!system) throw new BadRequestException('This fiscal document type does not use the SEFAZ SOAP adapter; use the NFS-e connector for service invoices.');
    const doc=await this.sourceDocument(row.sourceDocumentId);
    const xml=decodeDocumentBytes(doc.bytes,doc.mediaType);
    const expectedRoot=row.documentKind==='CTE'?/<(?:[A-Za-z_][\w.-]*:)?enviCTe\b/i:/<(?:[A-Za-z_][\w.-]*:)?enviNFe\b/i;
    if(!expectedRoot.test(xml)) throw new ConflictException('SEFAZ transmission requires a signed enviNFe/enviCTe batch document; an imported nfeProc/procCTe document cannot be retransmitted.');
    const scope=system==='SEFAZ_NFE'?'NFE_EMIT':system==='SEFAZ_NFCE'?'NFCE_EMIT':'CTE_EMIT';
    await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[[this.tenant(),row.documentKind,row.sourceDocumentId,input.environment].join(':')]);
    const sent=await this.db.query(`SELECT 1 FROM government.submission_packages WHERE tenant_id=$1 AND source_document_id=$2 AND package_type=$3 AND environment=$4
      AND status IN ('submitted_externally','accepted')`,[this.tenant(),row.sourceDocumentId,row.documentKind,input.environment]);
    if(sent.rowCount)throw new ConflictException('Documento já enviado à SEFAZ. Confira o protocolo antes de reenviar.');
    const response=await this.adapters.sendSoap({connectorId:input.connectorId,grantorCnpj:input.grantorCnpj,scope,xml,expectedEnvironment:input.environment});
    const body=response.httpStatus>=200&&response.httpStatus<300?String(response.response):'';
    const {statusCode,protocol,status}=readSefazReply(body);
    const summary=response.httpStatus?body.slice(0,3000):'Sem resposta da SEFAZ. O documento pode ter sido recebido: consulte a chave antes de reenviar.';
    const packageResult=await this.db.query(`INSERT INTO government.submission_packages(tenant_id,establishment_id,source_document_id,system_code,package_type,environment,payload_format,content_hash,validation_report,status,external_system,external_protocol,receipt_number,response_summary,created_by) VALUES($1,$2,$3,'SEFAZ',$4,$13,'XML',$5,$6::jsonb,$7,$8,$9,$10,$11,$12) ON CONFLICT(tenant_id,source_document_id,package_type,environment) DO UPDATE SET validation_report=EXCLUDED.validation_report,external_system=EXCLUDED.external_system,external_protocol=EXCLUDED.external_protocol,receipt_number=EXCLUDED.receipt_number,response_summary=EXCLUDED.response_summary,status=EXCLUDED.status,updated_at=now() RETURNING id,status,external_protocol AS "externalProtocol",receipt_number AS "receiptNumber",response_summary AS "responseSummary"`,[this.tenant(),row.establishmentId,row.sourceDocumentId,row.documentKind,row.xmlHash,JSON.stringify({xsdValidated:true,schemaVersion:row.schemaVersion,signatureVerified:true,httpStatus:response.httpStatus,statusCode,environment:response.environment}),status,system,protocol,status==='accepted'?protocol:null,summary,userId,response.environment]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id) VALUES($1,$2,$3,$4,$5::jsonb,$6)`,[this.tenant(),requiredRow(packageResult).id,protocol?'SEFAZ_SUBMITTED':'SEFAZ_RESPONSE_RECEIVED',protocol?'Documento enviado à SEFAZ; protocolo identificado.':'Resposta SEFAZ recebida sem protocolo identificável; pacote permanece preparado.',JSON.stringify({connectorId:input.connectorId,httpStatus:response.httpStatus,statusCode,protocol}),userId]);
    await this.audit('official.sefaz.transmission_attempt','submission_package',requiredRow(packageResult).id,{system,protocol,statusCode,httpStatus:response.httpStatus});
    return {...packageResult.rows[0],transmissionAttempted:true,protocolDetected:Boolean(protocol),statusCode,httpStatus:response.httpStatus};
  }

  async listSubmissionPackages(input: { systemCode?: string; status?: string; limit?: number }) {
    const requested = Number(input.limit ?? 50);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(Math.trunc(requested), 1), 200) : 50;
    const result = await this.db.query(`SELECT id,establishment_id AS "establishmentId",source_document_id AS "sourceDocumentId",system_code AS "systemCode",package_type AS "packageType",environment,payload_format AS "payloadFormat",content_hash AS "contentHash",validation_report AS "validationReport",status,external_system AS "externalSystem",external_protocol AS "externalProtocol",receipt_number AS "receiptNumber",response_summary AS "responseSummary",created_at AS "createdAt",updated_at AS "updatedAt" FROM government.submission_packages WHERE tenant_id=$1 AND ($2::text IS NULL OR system_code=$2) AND ($3::text IS NULL OR status=$3) ORDER BY created_at DESC LIMIT $4`, [this.tenant(), input.systemCode ?? null, input.status ?? null, limit]);
    return result.rows;
  }
  async registerExternalResult(userId: string, id: string, input: { result: 'submitted' | 'accepted' | 'rejected'; externalSystem: string; protocol?: string; receiptNumber?: string; responseSummary?: string }) {
    if (!['submitted','accepted','rejected'].includes(input.result)) throw new BadRequestException('External result must be submitted, accepted or rejected.');
    if (!input.externalSystem?.trim()) throw new BadRequestException('externalSystem is required.');
    if (input.result === 'submitted' && !input.protocol?.trim()) throw new BadRequestException('A protocol number is required for an externally submitted package.');
    if (input.result === 'accepted' && !input.receiptNumber?.trim()) throw new BadRequestException('An official receipt number is required to record acceptance.');
    if (input.result === 'rejected' && !input.responseSummary?.trim()) throw new BadRequestException('A rejection summary is required.');
    const current = await this.db.query(`SELECT id,status,system_code AS "systemCode",package_type AS "packageType",validation_report AS "validationReport" FROM government.submission_packages WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(), id]);
    if (!current.rowCount) throw new NotFoundException('Official submission package not found.');
    if (['accepted', 'rejected'].includes(requiredRow(current).status)) throw new ConflictException('A finalized external submission cannot be changed.');
    if (requiredRow(current).status === 'blocked') throw new ConflictException('A blocked package cannot be registered as submitted or accepted; correct and revalidate the source file first.');
    if (input.result === 'submitted' && requiredRow(current).systemCode === 'ESOCIAL') {
      const report = requiredRow(current).validationReport ?? {};
      if (report.xsdValid !== true || report.signatureVerified !== true) throw new ConflictException('eSocial external submission is blocked until the official XSD and XMLDSig certificate chain have both been verified.');
    }
    if (input.result !== 'submitted' && requiredRow(current).status !== 'submitted_externally') throw new ConflictException('External acceptance or rejection can only be recorded after an external submission protocol has been registered.');
    const nextStatus = input.result === 'submitted' ? 'submitted_externally' : input.result;
    const updated = await this.db.query(`UPDATE government.submission_packages SET status=$3,external_system=$4,external_protocol=COALESCE($5,external_protocol),receipt_number=COALESCE($6,receipt_number),response_summary=COALESCE($7,response_summary),updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,external_system AS "externalSystem",external_protocol AS "externalProtocol",receipt_number AS "receiptNumber",response_summary AS "responseSummary",updated_at AS "updatedAt"`, [this.tenant(), id, nextStatus, input.externalSystem.trim().toUpperCase(), input.protocol?.trim() ?? null, input.receiptNumber?.trim() ?? null, input.responseSummary?.trim() ?? null]);
    await this.db.query(`INSERT INTO government.submission_events(tenant_id,package_id,event_code,description,metadata,actor_user_id) VALUES($1,$2,$3,$4,$5::jsonb,$6)`, [this.tenant(), id, `EXTERNAL_${input.result.toUpperCase()}`, `Resultado registrado manualmente a partir do sistema externo ${input.externalSystem}.`, JSON.stringify({ protocol: input.protocol ?? null, receiptNumber: input.receiptNumber ?? null, responseSummary: input.responseSummary ?? null }), userId]);
    await this.audit('official.submission.external_result', 'submission_package', id, { result: input.result, externalSystem: input.externalSystem });
    return updated.rows[0];
  }
  async validateSourceXml(userId: string, input: { sourceDocumentId: string; system: 'NFE'|'NFCE'|'CTE'|'NFSE_NACIONAL'|'NFSE_ABRASF'|'ESOCIAL' }) {
    const document = await this.sourceDocument(input.sourceDocumentId);
    const xml = decodeDocumentBytes(document.bytes, document.mediaType);
    const report = await this.xsd.validate(input.system, xml);
    await this.db.query(`INSERT INTO government.xsd_validation_runs(tenant_id,source_document_id,system_code,schema_version,schema_package_hash,document_hash,valid,report,validated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`, [this.tenant(),input.sourceDocumentId,input.system,report.schemaVersion??'NOT_INSTALLED',report.schemaPackageHash ?? createHash('sha256').update('OFFICIAL_SCHEMA_NOT_INSTALLED').digest('hex'),createHash('sha256').update(document.bytes).digest('hex'),report.valid,JSON.stringify(report),userId]);
    await this.audit('official.xsd.validation', 'document', input.sourceDocumentId, { system: input.system, valid: report.valid, schemaVersion: report.schemaVersion });
    return report;
  }

  async registerPvaEvidence(userId: string, input: { packageId: string; pvaCode: 'EFD_ICMS_IPI'|'EFD_CONTRIBUICOES'|'ECD'|'ECF'; pvaVersion: string; validationStatus: 'validated'|'validated_with_warnings'|'rejected'; reportDocumentId: string; signedFileDocumentId?: string; receiptDocumentId?: string; receiptNumber?: string }) {
    const versions: Record<string,string[]> = { EFD_ICMS_IPI:['6.2.1'], EFD_CONTRIBUICOES:['6.2.0'], ECD:['10.4.1'], ECF:['12.2.9'] };
    if (!versions[input.pvaCode]?.includes(input.pvaVersion)) throw new BadRequestException(`PVA version ${input.pvaVersion} is not in the approved registry for ${input.pvaCode}.`);
    const packageRow = await this.db.query(`SELECT id,system_code,package_type,status FROM government.submission_packages WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [this.tenant(),input.packageId]);
    if (!packageRow.rowCount || requiredRow(packageRow).system_code !== 'SPED' || requiredRow(packageRow).package_type !== input.pvaCode) throw new NotFoundException('SPED submission package not found or does not match the PVA type.');
    if (input.validationStatus !== 'rejected' && !input.signedFileDocumentId) throw new BadRequestException('A signed file exported by the official PVA is required for a successful PVA validation record.');
    for (const id of [input.reportDocumentId,input.signedFileDocumentId,input.receiptDocumentId].filter(Boolean) as string[]) {
      const doc = await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active'`, [this.tenant(),id]);
      if (!doc.rowCount) throw new NotFoundException(`PVA evidence document ${id} is not available in the current tenant.`);
    }
    const result = await this.db.query(`INSERT INTO government.pva_validation_evidence(tenant_id,submission_package_id,pva_code,pva_version,validation_status,report_document_id,signed_file_document_id,receipt_document_id,receipt_number,validated_by,validated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()) RETURNING id,pva_code AS "pvaCode",pva_version AS "pvaVersion",validation_status AS "validationStatus",receipt_number AS "receiptNumber",validated_at AS "validatedAt"`, [this.tenant(),input.packageId,input.pvaCode,input.pvaVersion,input.validationStatus,input.reportDocumentId,input.signedFileDocumentId??null,input.receiptDocumentId??null,input.receiptNumber??null,userId]);
    await this.audit('official.pva.evidence.registered','pva_validation_evidence',requiredRow(result).id,{packageId:input.packageId,pvaCode:input.pvaCode,pvaVersion:input.pvaVersion,validationStatus:input.validationStatus});
    return result.rows[0];
  }

  capabilities() {
    return [
      { system: 'NF_E_NFC_E_CTE_NFSE', capability: 'XML_PARSE_XSD_AND_MTLS_ADAPTERS', available: true, liveTransmission: 'connector_and_procuration_required', next: 'INSTALL_OFFICIAL_XSD_PACKS_AND_CONFIGURE_STATE_OR_MUNICIPAL_CONNECTOR' },
      { system: 'EFD_ICMS_IPI', capability: 'STRUCTURAL_VALIDATION', available: true, liveTransmission: false, next: 'PVA_LAYOUT_VALIDATION_AND_SIGNED_SUBMISSION' },
      { system: 'EFD_CONTRIBUICOES', capability: 'STRUCTURAL_VALIDATION', available: true, liveTransmission: false, next: 'PVA_LAYOUT_VALIDATION_AND_SIGNED_SUBMISSION' },
      { system: 'ECD', capability: 'STRUCTURAL_VALIDATION_AND_PVA_HANDOFF', available: true, liveTransmission: false, next: 'ECD_LAYOUT_PACK_PVA_AND_CERTIFICATE' },
      { system: 'ECF', capability: 'STRUCTURAL_VALIDATION_AND_PVA_HANDOFF', available: true, liveTransmission: false, next: 'ECF_LAYOUT_PACK_PVA_AND_CERTIFICATE' },
      { system: 'ESOCIAL', capability: 'XSD_XMLDSIG_MTLS_SOAP_ADAPTER', available: true, liveTransmission: 'connector_and_procuration_required', next: 'INSTALL_OFFICIAL_XSD_AND_CONFIGURE_PRODUCTION_RESTRICTED_ENDPOINT' },
      { system: 'REDESIM_JUNTAS_PREFEITURAS', capability: 'CONFIGURABLE_MTLS_REST_ADAPTER', available: true, liveTransmission: 'provider_credentials_required', next: 'CONFIGURE_STATE_JUNTA_AND_MUNICIPAL_PROVIDER_ENDPOINTS' },
      { system: 'SPED_PVA', capability: 'OFFICIAL_PVA_HANDOFF_AND_EVIDENCE', available: true, liveTransmission: 'official_desktop_pva_required', pvaVersions: { EFD_ICMS_IPI: '6.2.1', EFD_CONTRIBUICOES: '6.2.0', ECD: '10.4.1', ECF: '12.2.9' }, next: 'VALIDATE_SIGN_AND_TRANSMIT_IN_OFFICIAL_PVA_THEN_REGISTER_RECEIPT' }
    ];
  }
}
