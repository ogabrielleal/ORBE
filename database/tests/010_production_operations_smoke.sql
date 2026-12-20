-- P3 department operations schema smoke test.
-- Run after migrations 001-010 in an isolated database as migration administrator.
\set ON_ERROR_STOP on
DO $$
DECLARE table_name text;
DECLARE required_tables text[] := ARRAY[
  'tax.fiscal_document_batches','tax.fiscal_documents','tax.obligations','tax.period_closures',
  'accounting.period_closures','accounting.journal_reversals','accounting.source_postings',
  'payroll.period_closures','payroll.time_entries','payroll.leave_periods','corporate.case_protocols'
];
BEGIN
  FOREACH table_name IN ARRAY required_tables LOOP
    IF to_regclass(table_name) IS NULL THEN
      RAISE EXCEPTION 'P3 table is missing: %', table_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c
       WHERE c.oid=to_regclass(table_name) AND c.relrowsecurity AND c.relforcerowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS/FORCE RLS is missing on %', table_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
       WHERE p.schemaname=split_part(table_name,'.',1)
         AND p.tablename=split_part(table_name,'.',2)
         AND p.policyname='tenant_boundary_restrictive'
         AND p.permissive='RESTRICTIVE'
    ) THEN
      RAISE EXCEPTION 'Restrictive tenant boundary is missing on %', table_name;
    END IF;
    IF NOT has_table_privilege('orbe_app',table_name,'SELECT')
       OR NOT has_table_privilege('orbe_app',table_name,'INSERT')
       OR NOT has_table_privilege('orbe_app',table_name,'UPDATE') THEN
      RAISE EXCEPTION 'Required application privileges are missing on %', table_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE table_schema='accounting' AND c.table_name='depreciation_runs' AND column_name='status')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE table_schema='accounting' AND c.table_name='depreciation_runs' AND column_name='approved_by') THEN
    RAISE EXCEPTION 'Depreciation review columns are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='fiscal.documents.manage')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='accounting.journal.reverse')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='accounting.depreciation.approve')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='payroll.time.manage')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='corporate.case.transition') THEN
    RAISE EXCEPTION 'P3 permissions are missing';
  END IF;
END $$;
