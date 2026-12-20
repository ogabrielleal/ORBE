-- Run after migrations 001, 002 and 003 in an isolated test database.
-- Supply a real tenant/user context from the test seed; do not run against production.
\set ON_ERROR_STOP on
\getenv context_secret ORBE_CONTEXT_HMAC_SECRET
BEGIN;
SELECT floor(extract(epoch FROM clock_timestamp()))::bigint::text AS context_issued_at \gset
SELECT encode(public.hmac(convert_to(lower(:'test_user_id') || '|' || lower(:'test_tenant_id') || '|' || :'context_issued_at','UTF8'), convert_to(:'context_secret','UTF8'),'sha256'),'hex') AS context_signature \gset
SET LOCAL ROLE orbe_app;
SELECT set_config('app.user_id', lower(:'test_user_id'), true);
SELECT set_config('app.tenant_id', lower(:'test_tenant_id'), true);
SELECT set_config('app.context_issued_at', :'context_issued_at', true);
SELECT set_config('app.context_signature', :'context_signature', true);

DO $$ BEGIN
  IF to_regclass('ops.intake_requests') IS NULL OR to_regclass('ops.work_item_dependencies') IS NULL
     OR to_regclass('ops.work_item_checklist_items') IS NULL OR to_regclass('ops.deliveries') IS NULL
     OR to_regclass('ops.portal_notifications') IS NULL THEN
    RAISE EXCEPTION 'Portal/production migration is incomplete';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname='process_overdue_work_items') THEN
    RAISE EXCEPTION 'SLA monitor function is missing';
  END IF;
END $$;

-- Verify tenant isolation at SQL level: rows from another tenant must not be visible.
SELECT count(*) AS visible_intakes FROM ops.intake_requests;
SELECT count(*) AS visible_tasks FROM ops.work_items;
SELECT count(*) AS visible_documents FROM docs.documents;
ROLLBACK;
