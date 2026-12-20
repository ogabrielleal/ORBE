-- P3 official integrations: certificate vault, mandates, connector endpoints,
-- XSD validation evidence and PVA validation evidence.
BEGIN;
SET ROLE orbe_owner;
CREATE SCHEMA IF NOT EXISTS government;

CREATE TABLE IF NOT EXISTS government.integration_credentials (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  credential_name text NOT NULL,
  purposes text[] NOT NULL DEFAULT '{}',
  encrypted_payload bytea NOT NULL,
  nonce bytea NOT NULL CHECK(octet_length(nonce)=12),
  auth_tag bytea NOT NULL CHECK(octet_length(auth_tag)=16),
  encryption_version smallint NOT NULL DEFAULT 1,
  pfx_sha256 char(64) NOT NULL,
  certificate_subject text NOT NULL,
  certificate_issuer text NOT NULL,
  certificate_serial text NOT NULL,
  certificate_fingerprint char(64) NOT NULL,
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  revocation_status text NOT NULL DEFAULT 'unknown' CHECK(revocation_status IN ('unknown','good','revoked','unavailable')),
  revocation_checked_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','expired','revoked')),
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,uploaded_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(valid_until > valid_from)
);
CREATE INDEX IF NOT EXISTS ix_gov_credentials_status ON government.integration_credentials(tenant_id,status,valid_until);

CREATE TABLE IF NOT EXISTS government.integration_procurations (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  credential_id uuid,
  grantor_cnpj varchar(14) NOT NULL,
  representative_cnpj varchar(14) NOT NULL,
  scopes text[] NOT NULL,
  valid_from date NOT NULL,
  valid_until date NOT NULL,
  evidence_document_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review','active','rejected','expired','revoked')),
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,credential_id) REFERENCES government.integration_credentials(tenant_id,id),
  FOREIGN KEY(tenant_id,evidence_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(grantor_cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  CHECK(representative_cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  CHECK(grantor_cnpj <> representative_cnpj),
  CHECK(valid_until >= valid_from),
  CHECK(status <> 'active' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_gov_procurations_scope ON government.integration_procurations(tenant_id,grantor_cnpj,status,valid_until);

CREATE TABLE IF NOT EXISTS government.connector_configs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  system_code text NOT NULL CHECK(system_code IN ('SEFAZ_NFE','SEFAZ_NFCE','SEFAZ_CTE','NFSE_NACIONAL','NFSE_MUNICIPAL','ESOCIAL','REDESIM','JUNTA_COMERCIAL','PREFEITURA')),
  jurisdiction text NOT NULL,
  environment text NOT NULL CHECK(environment IN ('HOMOLOGATION','PRODUCTION')),
  endpoint_url text NOT NULL,
  api_version text NOT NULL,
  certificate_id uuid,
  procuration_id uuid,
  soap_action text,
  extra_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','suspended','retired')),
  last_tested_at timestamptz,
  last_test_status text CHECK(last_test_status IN ('success','failed')),
  last_test_summary text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,certificate_id) REFERENCES government.integration_credentials(tenant_id,id),
  FOREIGN KEY(tenant_id,procuration_id) REFERENCES government.integration_procurations(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  UNIQUE(tenant_id,system_code,jurisdiction,environment,api_version)
);
CREATE INDEX IF NOT EXISTS ix_gov_connectors_active ON government.connector_configs(tenant_id,system_code,status,environment);

CREATE TABLE IF NOT EXISTS government.xsd_validation_runs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_document_id uuid NOT NULL,
  system_code text NOT NULL,
  schema_version text NOT NULL,
  schema_package_hash char(64) NOT NULL,
  document_hash char(64) NOT NULL,
  valid boolean NOT NULL,
  report jsonb NOT NULL,
  validated_by uuid NOT NULL,
  validated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,validated_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_gov_xsd_runs_document ON government.xsd_validation_runs(tenant_id,source_document_id,validated_at DESC);

CREATE TABLE IF NOT EXISTS government.pva_validation_evidence (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  submission_package_id uuid NOT NULL,
  pva_code text NOT NULL CHECK(pva_code IN ('EFD_ICMS_IPI','EFD_CONTRIBUICOES','ECD','ECF')),
  pva_version text NOT NULL,
  validation_status text NOT NULL CHECK(validation_status IN ('validated','validated_with_warnings','rejected')),
  report_document_id uuid NOT NULL,
  signed_file_document_id uuid,
  receipt_document_id uuid,
  receipt_number text,
  validated_by uuid NOT NULL,
  validated_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,submission_package_id) REFERENCES government.submission_packages(tenant_id,id),
  FOREIGN KEY(tenant_id,report_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,signed_file_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,receipt_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,validated_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(validation_status <> 'validated' OR signed_file_document_id IS NOT NULL),
  CHECK(receipt_number IS NULL OR length(receipt_number)>0)
);

DO $$ DECLARE t regclass; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'government.integration_credentials'::regclass,
    'government.integration_procurations'::regclass,
    'government.connector_configs'::regclass,
    'government.xsd_validation_runs'::regclass,
    'government.pva_validation_evidence'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_active_member ON %s',t);
    EXECUTE format('CREATE POLICY tenant_active_member ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_boundary_restrictive ON %s',t);
    EXECUTE format('CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
  END LOOP;
END $$;


ALTER TABLE government.fiscal_xml_imports DROP CONSTRAINT IF EXISTS fiscal_xml_imports_document_kind_check;
ALTER TABLE government.fiscal_xml_imports ADD CONSTRAINT fiscal_xml_imports_document_kind_check CHECK(document_kind IN ('NFE','NFCE','CTE','NFSE_ABRASF','NFSE_NACIONAL'));

ALTER TABLE government.fiscal_xml_imports
  ADD COLUMN IF NOT EXISTS xsd_status text NOT NULL DEFAULT 'not_installed' CHECK(xsd_status IN ('valid','invalid','not_installed')),
  ADD COLUMN IF NOT EXISTS schema_version text,
  ADD COLUMN IF NOT EXISTS xsd_report jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE government.fiscal_xml_imports DROP CONSTRAINT IF EXISTS fiscal_xml_imports_status_check;
ALTER TABLE government.fiscal_xml_imports ADD CONSTRAINT fiscal_xml_imports_status_check CHECK(status IN ('imported','awaiting_schema','reviewed','rejected','posted'));


ALTER TABLE government.submission_packages DROP CONSTRAINT IF EXISTS submission_packages_tenant_id_source_document_id_package_type_key;
ALTER TABLE government.submission_packages ADD CONSTRAINT submission_packages_tenant_source_package_environment_key UNIQUE(tenant_id,source_document_id,package_type,environment);

ALTER TABLE government.submission_packages DROP CONSTRAINT IF EXISTS submission_packages_system_code_check;
ALTER TABLE government.submission_packages ADD CONSTRAINT submission_packages_system_code_check CHECK(system_code IN ('SPED','ESOCIAL','SEFAZ','NFSE','REDESIM','JUNTA_COMERCIAL','PREFEITURA'));

INSERT INTO core.permissions(code,description) VALUES
 ('official.credentials.manage','Cadastrar e administrar certificados de integração'),
 ('official.procurations.manage','Cadastrar e aprovar procurações e autorizações'),
 ('official.connectors.manage','Configurar conectores governamentais'),
 ('official.connectors.execute','Executar integrações governamentais autorizadas'),
 ('official.xsd.validate','Executar validação XSD oficial'),
 ('official.pva.evidence','Registrar evidências de validação e transmissão pelo PVA')
ON CONFLICT(code) DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-manager','orbe-coordinator') AND p.code IN (
 'official.credentials.manage','official.procurations.manage','official.connectors.manage','official.connectors.execute','official.xsd.validate','official.pva.evidence'
) ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-reviewer' AND p.code IN ('official.xsd.validate','official.pva.evidence') ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA government TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON government.integration_credentials,government.integration_procurations,government.connector_configs,government.xsd_validation_runs,government.pva_validation_evidence TO orbe_app;
COMMIT;
