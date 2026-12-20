-- Manual smoke test for migration 006. Run as a platform admin test identity.
-- This test is intentionally non-destructive except for a temporary test row set.
\set ON_ERROR_STOP on
BEGIN;
\if :{?platform_admin_user_id}
\else
SELECT gen_random_uuid() AS platform_admin_user_id \gset
INSERT INTO core.users(id,idp_subject,email,full_name)
VALUES (:'platform_admin_user_id', :'platform_admin_user_id',
        :'platform_admin_user_id' || '@orbe.invalid', 'Admin Smoke Test');
INSERT INTO core.platform_admins(user_id,status) VALUES (:'platform_admin_user_id','active');
\endif
\set test_user_id :platform_admin_user_id
\set test_tenant_id ''
\ir fixtures/signed-context.psql
DO $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'test identity is not platform admin'; END IF;
END $$;

-- Provider catalog seeded by migration.
SELECT code,adapter_status FROM integration.providers ORDER BY code;

-- Validate deterministic ITSM SLA defaults.
SELECT priority,response_minutes,resolution_minutes
FROM itsm.sla_policies ORDER BY priority;

-- Validate the BI aggregate function can run under platform admin identity.
SELECT bi.platform_operational_summary();

-- Verify knowledge article tables and notification queue exist.
SELECT count(*) FROM knowledge.articles;
SELECT count(*) FROM notifications.events;
SELECT count(*) FROM integration.runs;

ROLLBACK;
