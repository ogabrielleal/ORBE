import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { OfficialIntegrationsService } from './official-integrations.service.js';
import { OfficialSecurityService } from './official-security.service.js';
import { OfficialGovernmentAdaptersService } from './official-government-adapters.service.js';
import type { EsocialEventCode } from './official-formats.js';

@Controller('tenants/current/official')
export class OfficialIntegrationsController {
  constructor(
    private readonly service: OfficialIntegrationsService,
    private readonly security: OfficialSecurityService,
    private readonly adapters: OfficialGovernmentAdaptersService
  ) {}

  @Get('capabilities') @RequirePermissions('official.submission.read')
  capabilities() { return this.service.capabilities(); }

  @Post('fiscal/xml/import') @RequireFeatures('department.fiscal') @RequirePermissions('fiscal.xml.import')
  importFiscalXml(@Req() req: AuthenticatedRequest, @Body() body: { establishmentId: string; sourceDocumentId: string; expectedKind?: 'NFE'|'NFCE'|'CTE'|'NFSE_ABRASF'|'NFSE_NACIONAL' }) { return this.service.importFiscalXml(req.user!.id, body); }

  @Get('fiscal/xml/imports') @RequireFeatures('department.fiscal') @RequirePermissions('fiscal.xml.read')
  fiscalXmlImports(@Query('establishmentId') establishmentId?: string, @Query('competence') competence?: string, @Query('limit') limit?: string) { return this.service.listFiscalXmlImports({ establishmentId, competence, limit: Number(limit ?? 50) }); }

  @Post('xml/validate') @RequirePermissions('official.xsd.validate')
  validateXml(@Req() req: AuthenticatedRequest, @Body() body: { sourceDocumentId: string; system: 'NFE'|'NFCE'|'CTE'|'NFSE_NACIONAL'|'NFSE_ABRASF'|'ESOCIAL' }) { return this.service.validateSourceXml(req.user!.id, body); }

  @Post('sped/validate') @RequireFeatures('department.fiscal') @RequirePermissions('fiscal.sped.validate')
  validateSped(@Req() req: AuthenticatedRequest, @Body() body: { establishmentId: string; sourceDocumentId: string; kind: 'EFD_ICMS_IPI'|'EFD_CONTRIBUICOES'|'ECD'|'ECF'; competence: string }) { return this.service.validateSpedFile(req.user!.id, body); }

  @Post('sped/pva-evidence') @RequirePermissions('official.pva.evidence')
  registerPvaEvidence(@Req() req: AuthenticatedRequest, @Body() body: { packageId: string; pvaCode: 'EFD_ICMS_IPI'|'EFD_CONTRIBUICOES'|'ECD'|'ECF'; pvaVersion: string; validationStatus: 'validated'|'validated_with_warnings'|'rejected'; reportDocumentId: string; signedFileDocumentId?: string; receiptDocumentId?: string; receiptNumber?: string }) { return this.service.registerPvaEvidence(req.user!.id, body); }

  @Post('esocial/prepare') @RequireFeatures('department.payroll') @RequirePermissions('payroll.esocial.prepare')
  prepareEsocial(@Req() req: AuthenticatedRequest, @Body() body: { establishmentId: string; sourceDocumentId: string; eventCode: EsocialEventCode; competence: string; environment: 'HOMOLOGATION'|'PRODUCTION' }) { return this.service.prepareEsocialEvent(req.user!.id, body); }

  @Get('esocial/submissions') @RequireFeatures('department.payroll') @RequirePermissions('official.submission.read')
  esocialSubmissions(@Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listSubmissionPackages({ systemCode: 'ESOCIAL', status, limit: Number(limit ?? 50) }); }

  @Post('esocial/submissions/:id/transmit') @RequireFeatures('department.payroll') @RequirePermissions('official.connectors.execute')
  transmitEsocial(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { connectorId: string; grantorCnpj: string }) { return this.service.transmitEsocialSubmission(req.user!.id,id,body); }

  @Post('esocial/submissions/:id/consult') @RequireFeatures('department.payroll') @RequirePermissions('official.connectors.execute')
  consultEsocial(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { connectorId: string; grantorCnpj: string }) { return this.service.consultEsocialSubmission(req.user!.id,id,body); }

  @Post('esocial/submissions/:id/register-external-result') @RequireFeatures('department.payroll') @RequirePermissions('official.submission.manage')
  registerEsocialExternalResult(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { result: 'submitted'|'accepted'|'rejected'; externalSystem: string; protocol?: string; receiptNumber?: string; responseSummary?: string }) { return this.service.registerExternalResult(req.user!.id, id, body); }

  @Get('submissions') @RequirePermissions('official.submission.read')
  submissions(@Query('systemCode') systemCode?: string, @Query('status') status?: string, @Query('limit') limit?: string) { return this.service.listSubmissionPackages({ systemCode, status, limit: Number(limit ?? 50) }); }

  @Post('submissions/:id/register-external-result') @RequirePermissions('official.submission.manage')
  registerExternalResult(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { result: 'submitted'|'accepted'|'rejected'; externalSystem: string; protocol?: string; receiptNumber?: string; responseSummary?: string }) { return this.service.registerExternalResult(req.user!.id, id, body); }

  @Post('credentials') @RequirePermissions('official.credentials.manage')
  createCredential(@Req() req: AuthenticatedRequest, @Body() body: { name: string; pfxBase64: string; passphrase: string; purposes: string[] }) { return this.security.createCredential(req.user!.id, body); }

  @Get('credentials') @RequirePermissions('official.credentials.manage')
  listCredentials() { return this.security.listCredentials(); }

  @Post('procurations') @RequirePermissions('official.procurations.manage')
  createProcuration(@Req() req: AuthenticatedRequest, @Body() body: { credentialId: string; grantorCnpj: string; representativeCnpj: string; scopes: string[]; validFrom: string; validUntil: string; evidenceDocumentId: string }) { return this.security.createProcuration(req.user!.id, body); }

  @Post('procurations/:id/approve') @RequirePermissions('official.procurations.manage')
  approveProcuration(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { approved: boolean }) { return this.security.approveProcuration(req.user!.id, id, body.approved === true); }

  @Post('connectors') @RequirePermissions('official.connectors.manage')
  createConnector(@Req() req: AuthenticatedRequest, @Body() body: { systemCode: string; jurisdiction: string; environment: 'HOMOLOGATION'|'PRODUCTION'; endpointUrl?: string; apiVersion: string; certificateId?: string; procurationId?: string; soapAction?: string; extraConfig?: Record<string,unknown> }) { return this.security.createConnector(req.user!.id, body); }

  @Get('connectors') @RequirePermissions('official.connectors.manage')
  listConnectors() { return this.security.listConnectors(); }

  @Post('connectors/:id/activate') @RequirePermissions('official.connectors.manage')
  activateConnector(@Param('id') id: string) { return this.security.activateConnector(id); }

  @Post('connectors/:id/test') @RequirePermissions('official.connectors.execute')
  testConnector(@Param('id') id: string) { return this.adapters.testConnector(id); }

  @Post('esocial/sign') @RequireFeatures('department.payroll') @RequirePermissions('payroll.esocial.prepare')
  signEsocialXml(@Body() body: { credentialId: string; xml: string; eventTag: string }) { return this.adapters.signEsocialXml(body); }

  @Post('connectors/:id/nfse/emit') @RequireFeatures('department.fiscal') @RequirePermissions('official.connectors.execute')
  emitNationalNfse(@Req() req: AuthenticatedRequest, @Body() body: { establishmentId: string; sourceDocumentId: string; grantorCnpj: string }, @Param('id') connectorId: string) { return this.service.transmitNfseDps(req.user!.id,{ ...body, connectorId }); }

  @Post('connectors/:id/nfse/consult') @RequireFeatures('department.fiscal') @RequirePermissions('official.connectors.execute')
  consultNationalNfse(@Body() body: { grantorCnpj: string; accessKey: string }, @Param('id') connectorId: string) { return this.adapters.consultNationalNfse({ ...body, connectorId }); }

  @Post('connectors/:id/nfse/dps-consult') @RequireFeatures('department.fiscal') @RequirePermissions('official.connectors.execute')
  consultDps(@Body() body: { grantorCnpj: string; dpsId: string; method: 'GET'|'HEAD' }, @Param('id') connectorId: string) { return this.adapters.consultDps({ ...body, connectorId }); }

  @Post('connectors/:id/nfse/municipal-parameters') @RequireFeatures('department.fiscal') @RequirePermissions('official.connectors.execute')
  municipalParameters(@Body() body: { grantorCnpj: string; municipalityCode: string; serviceCode?: string; subject: 'agreement'|'service'|'taxpayer' }, @Param('id') connectorId: string) { return this.adapters.getNationalNfseMunicipalParameters({ ...body, connectorId }); }

  @Post('connectors/:id/nfse/events') @RequireFeatures('department.fiscal') @RequirePermissions('official.connectors.execute')
  registerNfseEvent(@Body() body: { grantorCnpj: string; accessKey: string; eventPayload: Record<string,unknown>; signedEventXml: string }, @Param('id') connectorId: string) { return this.adapters.registerNationalNfseEvent({ ...body, connectorId }); }

  @Post('fiscal/xml/imports/:id/transmit') @RequireFeatures('department.fiscal') @RequirePermissions('official.connectors.execute')
  transmitFiscalXml(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: { connectorId: string; grantorCnpj: string; environment: 'HOMOLOGATION'|'PRODUCTION' }) { return this.service.transmitFiscalXml(req.user!.id,id,body); }

  @Post('connectors/:id/soap') @RequirePermissions('official.connectors.execute')
  sendSoap(@Param('id') connectorId: string, @Body() body: { grantorCnpj: string; scope: string; xml: string; eventCode?:EsocialEventCode; expectedEnvironment?:'HOMOLOGATION'|'PRODUCTION' }) { return this.adapters.sendSoap({ ...body, connectorId }); }

  @Post('connectors/:id/rest') @RequirePermissions('official.connectors.execute')
  sendConfiguredRest(@Param('id') connectorId: string, @Body() body: { grantorCnpj: string; scope: string; payload: Record<string,unknown> }) { return this.adapters.sendConfiguredRest({ ...body, connectorId }); }
}
