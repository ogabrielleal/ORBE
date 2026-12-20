-- Local development only. Run as postgres after migration and Keycloak user creation.
BEGIN;
INSERT INTO core.tenants (id, slug, legal_name, trade_name, deployment_mode, status)
VALUES ('00000000-0000-4000-8000-000000000001', 'orbe-demo', 'ORBE Escritorio de Demonstracao', 'ORBE Demo', :'deployment_mode', 'active')
ON CONFLICT (slug) DO UPDATE
SET legal_name = EXCLUDED.legal_name,
    trade_name = EXCLUDED.trade_name,
    deployment_mode = EXCLUDED.deployment_mode,
    status = 'active';

INSERT INTO core.users (idp_subject, email, full_name, status)
VALUES (:'idp_subject', :'email', :'full_name', 'active')
ON CONFLICT (idp_subject) DO UPDATE
SET email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    status = 'active';

INSERT INTO core.tenant_memberships (tenant_id, user_id, status, joined_at)
SELECT t.id, u.id, 'active', now()
FROM core.tenants t
CROSS JOIN core.users u
WHERE t.slug = 'orbe-demo'
  AND u.idp_subject = :'idp_subject'
ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active';

INSERT INTO core.roles (code, name, scope)
VALUES ('partner-admin', 'Administrador do parceiro', 'tenant')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.membership_roles (tenant_id, user_id, role_id, department_code)
SELECT m.tenant_id, m.user_id, r.id, 'ALL'
FROM core.tenant_memberships m
JOIN core.tenants t ON t.id = m.tenant_id
JOIN core.users u ON u.id = m.user_id
JOIN core.roles r ON r.code IN ('partner-admin', 'orbe-manager')
WHERE t.slug = 'orbe-demo'
  AND u.idp_subject = :'idp_subject'
ON CONFLICT DO NOTHING;

INSERT INTO core.permissions(code,description) VALUES
('modules.read','Consultar recursos dos módulos'),
('modules.write','Criar e atualizar recursos dos módulos'),
('modules.delete','Excluir logicamente recursos dos módulos')
ON CONFLICT(code) DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-admin' AND p.code IN ('modules.read','modules.write','modules.delete')
ON CONFLICT DO NOTHING;


-- Development-only platform administrator bootstrap. Production administrators
-- must be granted through a separately approved break-glass procedure.
INSERT INTO core.platform_admins(user_id,status)
SELECT id,'active' FROM core.users WHERE idp_subject = :'idp_subject'
ON CONFLICT (user_id) DO UPDATE SET status='active';

INSERT INTO core.tenant_settings(tenant_id)
SELECT id FROM core.tenants WHERE slug='orbe-demo'
ON CONFLICT (tenant_id) DO NOTHING;
INSERT INTO core.tenant_limits(tenant_id)
SELECT id FROM core.tenants WHERE slug='orbe-demo'
ON CONFLICT (tenant_id) DO NOTHING;
INSERT INTO core.tenant_branding(tenant_id,display_name)
SELECT id,'ORBE Demo' FROM core.tenants WHERE slug='orbe-demo'
ON CONFLICT (tenant_id) DO NOTHING;

-- Independent reviewer for local approval workflows. No platform admin grant.
INSERT INTO core.users (idp_subject,email,full_name,status)
VALUES (:'review_subject','revisor@orbe.local','Revisor Local','active')
ON CONFLICT (idp_subject) DO NOTHING;
INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at)
SELECT t.id,u.id,'active',now() FROM core.tenants t CROSS JOIN core.users u
WHERE t.slug='orbe-demo' AND u.idp_subject=:'review_subject'
ON CONFLICT DO NOTHING;
INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
SELECT t.id,u.id,r.id,'ALL' FROM core.tenants t CROSS JOIN core.users u CROSS JOIN core.roles r
WHERE t.slug='orbe-demo' AND u.idp_subject=:'review_subject' AND r.code='orbe-coordinator'
ON CONFLICT DO NOTHING;

-- Exercise normal entitlement checks without contacting a payment provider.
INSERT INTO saas.plans(code,name,status,is_public)
VALUES ('orbe-demo-local','Demonstração local','active',false)
ON CONFLICT (code) DO NOTHING;
INSERT INTO saas.plan_versions(plan_id,version,billing_interval,amount_cents,status,effective_at,published_at)
SELECT id,1,'year',0,'draft',NULL,NULL FROM saas.plans WHERE code='orbe-demo-local'
ON CONFLICT (plan_id,version) DO NOTHING;
INSERT INTO saas.plan_features(plan_version_id,feature_code)
SELECT v.id,f.code FROM saas.plans p JOIN saas.plan_versions v ON v.plan_id=p.id
CROSS JOIN saas.features f WHERE p.code='orbe-demo-local' AND v.version=1 AND v.status='draft'
ON CONFLICT DO NOTHING;
UPDATE saas.plan_versions SET status='published',effective_at=now(),published_at=now()
WHERE plan_id=(SELECT id FROM saas.plans WHERE code='orbe-demo-local') AND version=1 AND status='draft';
INSERT INTO saas.subscriptions(tenant_id,plan_version_id,status,current_period_start,current_period_end)
SELECT t.id,v.id,'active',now(),now()+interval '1 year'
FROM core.tenants t CROSS JOIN saas.plans p JOIN saas.plan_versions v ON v.plan_id=p.id
WHERE t.slug='orbe-demo' AND p.code='orbe-demo-local' AND v.version=1
ON CONFLICT DO NOTHING;
COMMIT;
