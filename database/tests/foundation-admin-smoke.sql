-- Manual smoke test for ORBE Foundation & Administration.
-- Run against a disposable database after all migrations.
-- This test creates two tenants and verifies that a user in tenant A cannot read tenant B's rows.
\set ON_ERROR_STOP on
BEGIN;
\ir fixtures/tenant-context.psql
\ir fixtures/signed-context.psql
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
