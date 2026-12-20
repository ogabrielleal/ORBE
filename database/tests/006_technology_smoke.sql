-- Manual smoke test for migration 006. Run as a platform admin test identity.
-- This test is intentionally non-destructive except for a temporary test row set.
\set ON_ERROR_STOP on
\getenv context_secret ORBE_CONTEXT_HMAC_SECRET
BEGIN;
SELECT floor(extract(epoch FROM clock_timestamp()))::bigint::text AS context_issued_at \gset
SELECT encode(public.hmac(convert_to(lower(:'platform_admin_user_id') || '||' || :'context_issued_at','UTF8'), convert_to(:'context_secret','UTF8'),'sha256'),'hex') AS context_signature \gset
SET LOCAL ROLE orbe_app;
SELECT set_config('app.user_id', lower(:'platform_admin_user_id'), true);
SELECT set_config('app.tenant_id', '', true);
SELECT set_config('app.context_issued_at', :'context_issued_at', true);
SELECT set_config('app.context_signature', :'context_signature', true);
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
