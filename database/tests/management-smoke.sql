-- ORBE ERP 0.6.0 management smoke checks.
-- Run after migrations 001-005 with a privileged test role. This script is read-only.
DO $$
DECLARE missing text[] := ARRAY[]::text[];
BEGIN
 IF to_regclass('support.tickets') IS NULL THEN missing := array_append(missing,'support.tickets'); END IF;
 IF to_regclass('quality.reviews') IS NULL THEN missing := array_append(missing,'quality.reviews'); END IF;
 IF to_regclass('company_finance.entries') IS NULL THEN missing := array_append(missing,'company_finance.entries'); END IF;
 IF to_regclass('hr.employees') IS NULL THEN missing := array_append(missing,'hr.employees'); END IF;
 IF to_regclass('itsm.assets') IS NULL THEN missing := array_append(missing,'itsm.assets'); END IF;
 IF to_regprocedure('management.run_due_automations()') IS NULL THEN missing := array_append(missing,'management.run_due_automations()'); END IF;
 IF to_regprocedure('core.disable_identity_for_employee(uuid)') IS NULL THEN missing := array_append(missing,'core.disable_identity_for_employee(uuid)'); END IF;
 IF cardinality(missing)>0 THEN RAISE EXCEPTION 'Missing management objects: %',array_to_string(missing,', '); END IF;
 IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='support.tickets'::regclass) THEN RAISE EXCEPTION 'support.tickets must have FORCE RLS'; END IF;
 IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='quality.reviews'::regclass) THEN RAISE EXCEPTION 'quality.reviews must have FORCE RLS'; END IF;
 IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='company_finance.entries'::regclass) THEN RAISE EXCEPTION 'company_finance.entries must have FORCE RLS'; END IF;
 IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='hr.employees'::regclass) THEN RAISE EXCEPTION 'hr.employees must have FORCE RLS'; END IF;
 IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='itsm.assets'::regclass) THEN RAISE EXCEPTION 'itsm.assets must have FORCE RLS'; END IF;
END $$;

-- Negative-access tests must be run in a disposable database with two test tenants:
-- 1) set app.user_id to an active tenant user, set app.tenant_id to tenant A, and verify tenant A rows are visible.
-- 2) attempt SELECT/INSERT/UPDATE for tenant B ids and verify no row is returned / RLS rejects the write.
-- 3) call platform endpoints with a non-platform user; expect 403 and no data.
-- 4) call management.run_due_automations() with non-platform user; expect SQLSTATE 42501.
-- 5) call it with a platform admin; verify idempotent results and no duplicate outbox events.
