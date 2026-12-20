-- Run after migration 016 on an isolated disposable PostgreSQL database.
\set ON_ERROR_STOP on
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'government.fiscal_xml_imports',
    'government.submission_packages',
    'government.submission_events'
  ] LOOP
    IF to_regclass(t) IS NULL THEN RAISE EXCEPTION 'Missing official integration table %', t; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=to_regclass(t) AND relrowsecurity AND relforcerowsecurity) THEN
      RAISE EXCEPTION 'RLS/FORCE RLS is missing on %', t;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname=split_part(t,'.',1)
        AND tablename=split_part(t,'.',2) AND policyname='tenant_boundary_restrictive' AND permissive='RESTRICTIVE'
    ) THEN RAISE EXCEPTION 'Restrictive tenant policy is missing on %', t; END IF;
  END LOOP;
  IF NOT has_table_privilege('orbe_app','government.submission_packages','SELECT,INSERT,UPDATE') THEN
    RAISE EXCEPTION 'orbe_app is missing submission package privileges';
  END IF;
  IF has_table_privilege('orbe_app','government.submission_packages','DELETE') THEN
    RAISE EXCEPTION 'orbe_app must not directly delete official submission packages';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='fiscal.xml.import')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='fiscal.sped.validate')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='payroll.esocial.prepare')
     OR NOT EXISTS (SELECT 1 FROM core.permissions WHERE code='official.submission.manage') THEN
    RAISE EXCEPTION 'Official integration permissions were not seeded';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='government' AND indexname='ux_gov_fiscal_xml_access_key') THEN
    RAISE EXCEPTION 'Fiscal XML access-key deduplication index is missing';
  END IF;
END $$;
