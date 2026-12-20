-- P3 completion schema smoke test. Run after migrations 001-013 as migration administrator.
\set ON_ERROR_STOP on
DO $$
DECLARE table_name text;
DECLARE required_tables text[] := ARRAY['payroll.collective_agreements','payroll.salary_adjustments'];
BEGIN
  FOREACH table_name IN ARRAY required_tables LOOP
    IF to_regclass(table_name) IS NULL THEN RAISE EXCEPTION 'P3 completion table is missing: %', table_name; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=to_regclass(table_name) AND c.relrowsecurity AND c.relforcerowsecurity) THEN
      RAISE EXCEPTION 'RLS/FORCE RLS is missing on %', table_name;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname=split_part(table_name,'.',1) AND p.tablename=split_part(table_name,'.',2) AND p.policyname='tenant_boundary_restrictive' AND p.permissive='RESTRICTIVE') THEN
      RAISE EXCEPTION 'Restrictive tenant boundary is missing on %', table_name;
    END IF;
    IF NOT has_table_privilege('orbe_app',table_name,'SELECT') OR NOT has_table_privilege('orbe_app',table_name,'INSERT') OR NOT has_table_privilege('orbe_app',table_name,'UPDATE') THEN
      RAISE EXCEPTION 'Required application privileges are missing on %', table_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='payroll.collective_agreement.approve')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='payroll.salary_adjustment.apply') THEN
    RAISE EXCEPTION 'Collective agreement and salary adjustment permissions are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_guard_collective_agreement_mutation' AND NOT tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_validate_salary_adjustment_insert' AND NOT tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_guard_applied_salary_adjustment_mutation' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'P3 completion immutability triggers are missing';
  END IF;
END $$;
