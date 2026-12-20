-- P3 official file formats and government submission tracking.
-- This migration prepares, validates and tracks artifacts. It does not claim
-- that SEFAZ, SPED PVA, eSocial or Junta Comercial transmission is available.
BEGIN;
SET ROLE orbe_owner;

CREATE SCHEMA IF NOT EXISTS government;

CREATE TABLE IF NOT EXISTS government.fiscal_xml_imports (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  source_document_id uuid NOT NULL,
  document_kind text NOT NULL CHECK(document_kind IN ('NFE','NFCE','CTE','NFSE_ABRASF')),
  access_key text,
  document_number text NOT NULL,
  series text,
  issued_at date NOT NULL,
  competence char(7) NOT NULL CHECK(competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  issuer_cnpj varchar(14),
  recipient_cnpj varchar(14),
  gross_amount_cents bigint NOT NULL CHECK(gross_amount_cents >= 0),
  tax_amount_cents bigint NOT NULL CHECK(tax_amount_cents >= 0),
  tax_amount_basis text NOT NULL CHECK(tax_amount_basis IN ('V_TOT_TRIB','V_ICMS','ISS')),
  xml_hash char(64) NOT NULL,
  normalized_payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'imported' CHECK(status IN ('imported','reviewed','rejected','posted')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,source_document_id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(issuer_cnpj IS NULL OR issuer_cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  CHECK(recipient_cnpj IS NULL OR recipient_cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_gov_fiscal_xml_access_key
  ON government.fiscal_xml_imports(tenant_id,access_key) WHERE access_key IS NOT NULL AND access_key <> '';
CREATE INDEX IF NOT EXISTS ix_gov_fiscal_xml_competence
  ON government.fiscal_xml_imports(tenant_id,establishment_id,competence,created_at DESC);

CREATE TABLE IF NOT EXISTS government.submission_packages (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  source_document_id uuid NOT NULL,
  system_code text NOT NULL CHECK(system_code IN ('SPED','ESOCIAL')),
  package_type text NOT NULL,
  environment text NOT NULL CHECK(environment IN ('PVA','HOMOLOGATION','PRODUCTION')),
  payload_format text NOT NULL CHECK(payload_format IN ('TXT','XML')),
  content_hash char(64) NOT NULL,
  validation_report jsonb NOT NULL,
  status text NOT NULL CHECK(status IN ('prepared','blocked','awaiting_signature','awaiting_signature_verification','submitted_externally','accepted','rejected')),
  external_system text NOT NULL,
  external_protocol text,
  receipt_number text,
  response_summary text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,source_document_id,package_type),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK((status <> 'accepted') OR (receipt_number IS NOT NULL AND length(receipt_number)>0)),
  CHECK((status <> 'submitted_externally') OR (external_protocol IS NOT NULL AND length(external_protocol)>0))
);
CREATE INDEX IF NOT EXISTS ix_gov_submission_queue
  ON government.submission_packages(tenant_id,system_code,status,created_at DESC);

CREATE TABLE IF NOT EXISTS government.submission_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  package_id uuid NOT NULL,
  event_code text NOT NULL,
  description text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,package_id) REFERENCES government.submission_packages(tenant_id,id),
  FOREIGN KEY(tenant_id,actor_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_gov_submission_events
  ON government.submission_events(tenant_id,package_id,occurred_at DESC);

DO $$ DECLARE t regclass; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'government.fiscal_xml_imports'::regclass,
    'government.submission_packages'::regclass,
    'government.submission_events'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_active_member ON %s',t);
    EXECUTE format('CREATE POLICY tenant_active_member ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_boundary_restrictive ON %s',t);
    EXECUTE format('CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
  END LOOP;
END $$;

INSERT INTO core.permissions(code,description) VALUES
 ('official.submission.read','Consultar pacotes de obrigações oficiais'),
 ('official.submission.manage','Preparar e registrar resultados de obrigações oficiais'),
 ('fiscal.xml.import','Importar XML fiscal validado'),
 ('fiscal.xml.read','Consultar XML fiscais importados'),
 ('fiscal.sped.validate','Validar arquivos SPED, ECD e ECF'),
 ('payroll.esocial.prepare','Preparar eventos eSocial para assinatura e transmissão')
ON CONFLICT(code) DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-manager','orbe-coordinator') AND p.code IN (
 'official.submission.read','official.submission.manage','fiscal.xml.import','fiscal.xml.read','fiscal.sped.validate','payroll.esocial.prepare'
) ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-analyst' AND p.code IN ('official.submission.read','fiscal.xml.import','fiscal.xml.read','fiscal.sped.validate','payroll.esocial.prepare')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-reviewer' AND p.code IN ('official.submission.read','official.submission.manage','fiscal.xml.read')
ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA government TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON government.fiscal_xml_imports,government.submission_packages,government.submission_events TO orbe_app;

COMMIT;
