-- Manual smoke test for ORBE Foundation & Administration.
-- Run against a disposable database after migrations 001 and 002.
-- This test creates two tenants and verifies that a user in tenant A cannot read tenant B's rows.
\set ON_ERROR_STOP on
\getenv context_secret ORBE_CONTEXT_HMAC_SECRET
BEGIN;
INSERT INTO core.users(idp_subject,email,full_name,status)
VALUES ('foundation-test-subject-0001','foundation-test@orbe.local','Foundation Test','active')
ON CONFLICT (idp_subject) DO UPDATE SET email=EXCLUDED.email,full_name=EXCLUDED.full_name,status='active';
SELECT id AS test_user_id FROM core.users WHERE idp_subject='foundation-test-subject-0001' \gset
INSERT INTO core.tenants(slug,legal_name,deployment_mode,status) VALUES
('foundation-test-a','Foundation Test A','shared','active'),
('foundation-test-b','Foundation Test B','shared','active')
ON CONFLICT(slug) DO NOTHING;
SELECT id AS tenant_a FROM core.tenants WHERE slug='foundation-test-a' \gset
SELECT id AS tenant_b FROM core.tenants WHERE slug='foundation-test-b' \gset
INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at) VALUES(:'tenant_a',:'test_user_id','active',now()) ON CONFLICT DO NOTHING;
INSERT INTO crm.client_accounts(tenant_id,legal_name) VALUES(:'tenant_a','A - Visível'),(:'tenant_b','B - Não visível') ON CONFLICT DO NOTHING;
SELECT floor(extract(epoch FROM clock_timestamp()))::bigint::text AS context_issued_at \gset
SELECT encode(public.hmac(convert_to(lower(:'test_user_id') || '|' || lower(:'tenant_a') || '|' || :'context_issued_at','UTF8'), convert_to(:'context_secret','UTF8'),'sha256'),'hex') AS context_signature \gset
SET LOCAL ROLE orbe_app;
SELECT set_config('app.user_id', lower(:'test_user_id'), true);
SELECT set_config('app.tenant_id', lower(:'tenant_a'), true);
SELECT set_config('app.context_issued_at', :'context_issued_at', true);
SELECT set_config('app.context_signature', :'context_signature', true);
DO $$
DECLARE visible_count integer;
BEGIN
  IF NOT core.has_active_tenant_membership(current_setting('app.tenant_id')::uuid) THEN
    RAISE EXCEPTION 'Expected active membership in tenant A';
  END IF;
  SELECT count(*) INTO visible_count FROM crm.client_accounts WHERE legal_name='B - Não visível';
  IF visible_count <> 0 THEN RAISE EXCEPTION 'Cross-tenant row leak detected'; END IF;
END $$;
ROLLBACK;
