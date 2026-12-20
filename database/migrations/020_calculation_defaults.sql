BEGIN;
CREATE TABLE engine.calculation_defaults (
  tenant_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  preferences jsonb NOT NULL CHECK(jsonb_typeof(preferences)='object'),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,establishment_id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,updated_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
ALTER TABLE engine.calculation_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE engine.calculation_defaults FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_defaults ON engine.calculation_defaults
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY tenant_defaults_boundary ON engine.calculation_defaults AS RESTRICTIVE
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
GRANT SELECT, INSERT, UPDATE ON engine.calculation_defaults TO orbe_app;
COMMIT;
