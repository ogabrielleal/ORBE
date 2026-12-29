BEGIN;
SET LOCAL lock_timeout='5s';

-- The same invoice can be a sale and a purchase for two clients of one office.
ALTER TABLE tax.fiscal_documents
  ADD UNIQUE(tenant_id,establishment_id,document_key),
  ADD UNIQUE(tenant_id,establishment_id,content_hash),
  DROP CONSTRAINT fiscal_documents_tenant_id_document_key_key,
  DROP CONSTRAINT fiscal_documents_tenant_id_content_hash_key,
  DROP CONSTRAINT fiscal_documents_document_type_check,
  ADD CONSTRAINT fiscal_documents_document_type_check CHECK(document_type IN ('NFE','NFCE','NFSE','CTE','CFE','OTHER'));

CREATE TABLE integration.sieg_sync(
  tenant_id uuid NOT NULL, establishment_id uuid NOT NULL, actor uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT true, next_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz, lease uuid, step integer NOT NULL DEFAULT 0, cursors jsonb NOT NULL DEFAULT '{}',
  last_error text, skipped integer NOT NULL DEFAULT 0,
  PRIMARY KEY(tenant_id,establishment_id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,actor) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX sieg_due ON integration.sieg_sync(next_at) WHERE enabled;
CREATE TABLE integration.sieg_files(
  tenant_id uuid NOT NULL, establishment_id uuid NOT NULL, source_id uuid NOT NULL,
  document_key text NOT NULL, model text NOT NULL, kind text NOT NULL CHECK(kind IN ('document','cancellation')),
  outcome text NOT NULL CHECK(outcome IN ('received','review','closed','event','existing')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,establishment_id,source_id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,source_id) REFERENCES docs.documents(tenant_id,id)
);
CREATE INDEX sieg_key ON integration.sieg_files(tenant_id,establishment_id,document_key,kind);
ALTER TABLE integration.sieg_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.sieg_sync FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.sieg_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.sieg_files FORCE ROW LEVEL SECURITY;
CREATE POLICY sync_office ON integration.sieg_sync TO orbe_app
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY sync_worker ON integration.sieg_sync TO orbe_app
  USING (core.current_tenant_id() IS NULL AND core.is_platform_admin())
  WITH CHECK (core.current_tenant_id() IS NULL AND core.is_platform_admin());
CREATE POLICY sync_files ON integration.sieg_files TO orbe_app
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
GRANT SELECT,INSERT,UPDATE ON integration.sieg_sync TO orbe_app;
GRANT SELECT,INSERT ON integration.sieg_files TO orbe_app;

CREATE FUNCTION integration.sieg_cancelled(t uuid,e uuid,k text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM integration.sieg_files WHERE tenant_id=t AND establishment_id=e AND document_key=k AND kind='cancellation')
$$;
REVOKE ALL ON FUNCTION integration.sieg_cancelled(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION integration.sieg_cancelled(uuid,uuid,text) TO orbe_app;
COMMIT;
