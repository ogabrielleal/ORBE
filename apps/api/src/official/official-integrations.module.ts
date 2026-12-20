import { Module } from '@nestjs/common';
import { ProductionModule } from '../production/production.module.js';
import { OfficialIntegrationsController } from './official-integrations.controller.js';
import { OfficialIntegrationsService } from './official-integrations.service.js';
import { OfficialXsdValidator } from './official-xsd-validator.js';
import { OfficialXmlSignatureVerifier } from './official-xml-signature.js';
import { OfficialSecurityService } from './official-security.service.js';
import { GovernmentTransport } from './government-transport.js';
import { OfficialGovernmentAdaptersService } from './official-government-adapters.service.js';
import { OfficialXmlSigner } from './official-xml-signer.js';

@Module({ imports: [ProductionModule], controllers: [OfficialIntegrationsController], providers: [OfficialIntegrationsService, OfficialXsdValidator, OfficialXmlSignatureVerifier, OfficialSecurityService, GovernmentTransport, OfficialGovernmentAdaptersService, OfficialXmlSigner], exports: [OfficialIntegrationsService, OfficialSecurityService, OfficialGovernmentAdaptersService] })
export class OfficialIntegrationsModule {}
