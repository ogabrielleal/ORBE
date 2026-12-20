-- Run only in an isolated test database after migrations 001-004.
-- Execute as a non-owner application role. Never run this against production data.

\set ON_ERROR_STOP on
\getenv context_secret ORBE_CONTEXT_HMAC_SECRET
\set test_user_id '00000000-0000-4000-8000-000000000001'
\set test_tenant_id '00000000-0000-4000-8000-000000000002'
BEGIN;
SELECT floor(extract(epoch FROM clock_timestamp()))::bigint::text AS context_issued_at \gset
SELECT encode(public.hmac(convert_to(:'test_user_id' || '|' || :'test_tenant_id' || '|' || :'context_issued_at','UTF8'), convert_to(:'context_secret','UTF8'),'sha256'),'hex') AS context_signature \gset
SET LOCAL ROLE orbe_app;
SELECT set_config('app.user_id', :'test_user_id', true);
SELECT set_config('app.tenant_id', :'test_tenant_id', true);
SELECT set_config('app.context_issued_at', :'context_issued_at', true);
SELECT set_config('app.context_signature', :'context_signature', true);

-- Tenant-scoped reads must return only the selected tenant's rows.
SELECT count(*) AS visible_rule_packs FROM engine.rule_packs;
SELECT count(*) AS visible_employees FROM payroll.employees;
SELECT count(*) AS visible_cases FROM corporate.cases;

-- A deliberately invalid cross-tenant insert must fail under RLS/FKs.
-- Uncomment in a harness that asserts SQLSTATE 42501/23503:
-- INSERT INTO engine.rule_packs(tenant_id,code,name,department_code,created_by)
-- VALUES('00000000-0000-4000-8000-000000000099','CROSS-TENANT','Invalid','FISCAL','00000000-0000-4000-8000-000000000001');

ROLLBACK;
