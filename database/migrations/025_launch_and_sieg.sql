BEGIN;
SET LOCAL lock_timeout='5s';
-- Existing versions and pending orders retain their original prices.
INSERT INTO saas.plans(code,name,description,status,is_public)
VALUES ('pix-profissional','Profissional','ERP mensal · Pix Inter','active',false),
       ('pix-enterprise','Enterprise','ERP mensal · Pix Inter','active',false);
WITH offers(code,version,regular,launch,seats,companies,gb) AS (
  VALUES ('pix-essencial',2,14990,9990,2,10,10),
         ('pix-profissional',1,29990,19990,5,30,30),
         ('pix-escritorio',2,59990,39990,10,75,100),
         ('pix-enterprise',1,99990,79990,20,150,250)
), versions AS (
  INSERT INTO saas.plan_versions(plan_id,version,billing_interval,currency,amount_cents,trial_days,grace_days,
      max_users,max_client_accounts,max_establishments,max_storage_bytes,metadata)
  SELECT p.id,o.version,'month','BRL',o.regular,0,7,o.seats,o.companies,o.companies,o.gb*1073741824::bigint,
    jsonb_build_object('campaign','launch-v1','launchCents',o.launch,'launchMonths',6)
  FROM offers o JOIN saas.plans p USING(code) RETURNING id
)
INSERT INTO saas.plan_features(plan_version_id,feature_code,enabled,included_quantity,overage_unit_amount_cents,config)
SELECT v.id,f.feature_code,f.enabled,f.included_quantity,f.overage_unit_amount_cents,f.config FROM versions v
CROSS JOIN saas.plan_features f JOIN saas.plan_versions old ON old.id=f.plan_version_id
JOIN saas.plans p ON p.id=old.plan_id WHERE p.code='pix-escritorio' AND old.version=1;
INSERT INTO saas.features(code,name,description)
VALUES ('integration.sieg','SIEG Hub','Importação de documentos fiscais com conta SIEG do escritório');
INSERT INTO saas.plan_features(plan_version_id,feature_code,enabled)
SELECT v.id,'integration.sieg',true FROM saas.plan_versions v JOIN saas.plans p ON p.id=v.plan_id
 WHERE v.metadata->>'campaign'='launch-v1' AND p.code<>'pix-essencial';
INSERT INTO saas.addons(code,name,description,status)
VALUES ('sieg-hub','Conector SIEG Hub','Requer assinatura própria da SIEG','active');
INSERT INTO saas.addon_versions(addon_id,version,amount_cents,billing_interval)
 SELECT id,1,3990,'month' FROM saas.addons WHERE code='sieg-hub';
INSERT INTO saas.addon_features(addon_version_id,feature_code)
 SELECT v.id,'integration.sieg' FROM saas.addon_versions v JOIN saas.addons a ON a.id=v.addon_id WHERE a.code='sieg-hub';
UPDATE saas.addon_versions SET status='published',published_at=now() WHERE addon_id=(SELECT id FROM saas.addons WHERE code='sieg-hub');
INSERT INTO saas.plan_addons(plan_version_id,addon_id)
 SELECT v.id,a.id FROM saas.plan_versions v JOIN saas.plans p ON p.id=v.plan_id CROSS JOIN saas.addons a
 WHERE p.code='pix-essencial' AND v.metadata->>'campaign'='launch-v1' AND a.code='sieg-hub';
UPDATE saas.plan_versions SET status='published',published_at=now(),effective_at=now()
WHERE metadata->>'campaign'='launch-v1' AND status='draft';

CREATE TABLE integration.sieg_connections(
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  establishment_id uuid NOT NULL,
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  PRIMARY KEY(tenant_id,establishment_id),
  state_hash text UNIQUE, initiated_by uuid REFERENCES core.users(id), state_until timestamptz,
  encrypted_token text, expires_at timestamptz, refresh_at timestamptz,
  connected_by uuid REFERENCES core.users(id), client_hash text,
  CHECK((encrypted_token IS NULL)=(expires_at IS NULL))
);
ALTER TABLE integration.sieg_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.sieg_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY sieg_office ON integration.sieg_connections TO orbe_app
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)
    AND EXISTS (SELECT 1 FROM core.establishments e WHERE e.tenant_id=core.current_tenant_id() AND e.id=establishment_id AND e.status='active'));
CREATE POLICY sieg_worker ON integration.sieg_connections TO orbe_app
  USING (core.current_tenant_id() IS NULL AND core.is_platform_admin())
  WITH CHECK (core.current_tenant_id() IS NULL AND core.is_platform_admin());
GRANT SELECT,INSERT,UPDATE,DELETE ON integration.sieg_connections TO orbe_app;
COMMIT;
