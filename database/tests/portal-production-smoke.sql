-- Run after all migrations in an isolated test database.
-- If no context is supplied, use transaction-local test fixtures.
\set ON_ERROR_STOP on
BEGIN;
\if :{?test_user_id}
\else
\ir fixtures/tenant-context.psql
\endif
\ir fixtures/signed-context.psql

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

-- Exercise the worker twice under a signed platform-administrator context.
BEGIN;
\ir fixtures/tenant-context.psql
SELECT pg_advisory_xact_lock(918273645);
INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name)
SELECT tenant_id,id,'00000000000000','SLA Smoke' FROM crm.client_accounts WHERE tenant_id=:'tenant_a'
RETURNING id AS establishment_id \gset
SELECT v.id AS process_version_id FROM ops.process_versions v
JOIN ops.process_definitions p ON p.id=v.process_definition_id
WHERE p.code='PORTAL.GENERAL.REQUEST' AND v.version_number=1 \gset
INSERT INTO ops.work_items(tenant_id,establishment_id,process_version_id,work_code,title,status,due_at)
SELECT :'tenant_a',:'establishment_id',:'process_version_id',code,code,state,now()+delta
FROM (VALUES ('soon','received',interval '23 hours'),
             ('overdue','in_progress',interval '-1 hour'),
             ('paused','waiting_partner',interval '-2 hours'),
             ('done','delivered',interval '-2 hours'),
             ('future','received',interval '25 hours')) AS data(code,state,delta);
INSERT INTO ops.task_assignments(tenant_id,work_item_id,user_id,assignment_type)
SELECT tenant_id,id,:'test_user_id','executor' FROM ops.work_items WHERE tenant_id=:'tenant_a';
\ir fixtures/signed-context.psql
DO $$ BEGIN
  PERFORM ops.process_overdue_work_items();
  RAISE EXCEPTION 'Tenant member unexpectedly ran the platform SLA worker';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;
INSERT INTO core.platform_admins(user_id,status) VALUES(:'test_user_id','active');
\set test_tenant_id ''
\ir fixtures/signed-context.psql
SELECT ops.process_overdue_work_items();
SELECT ops.process_overdue_work_items();
RESET ROLE;
SELECT set_config('app.sla_test_tenant', :'tenant_a', true);
DO $$
DECLARE tid uuid := current_setting('app.sla_test_tenant')::uuid;
BEGIN
  IF (SELECT count(*) FROM ops.sla_events WHERE tenant_id=tid) <> 2
     OR NOT EXISTS (SELECT 1 FROM ops.sla_events e JOIN ops.work_items w
                    ON w.tenant_id=e.tenant_id AND w.id=e.work_item_id
                    WHERE e.tenant_id=tid AND w.work_code='soon' AND e.event_type='warning')
     OR NOT EXISTS (SELECT 1 FROM ops.sla_events e JOIN ops.work_items w
                    ON w.tenant_id=e.tenant_id AND w.id=e.work_item_id
                    WHERE e.tenant_id=tid AND w.work_code='overdue' AND e.event_type='breached')
     OR (SELECT count(*) FROM ops.portal_notifications WHERE tenant_id=tid) <> 2
     OR (SELECT count(*) FROM notifications.events WHERE tenant_id=tid AND event_type='task.overdue') <> 1 THEN
    RAISE EXCEPTION 'SLA monitor produced missing or duplicate events';
  END IF;
END $$;
ROLLBACK;
