-- Cross-tenant RLS smoke test. Run only in a disposable database.
-- Requires ORBE_CONTEXT_HMAC_SECRET in the psql process environment.
-- Example: psql -v tenant_a=... -v tenant_b=... -v user_a=... -f rls-smoke.sql

\set ON_ERROR_STOP on
BEGIN;
\if :{?user_a}
-- Use the caller's tenant_a, tenant_b and user_a fixtures.
\else
\ir fixtures/tenant-context.psql
\endif
\set test_user_id :user_a
\set test_tenant_id :tenant_a
\ir fixtures/signed-context.psql
SELECT set_config('app.test_tenant_b', lower(:'tenant_b'), true);

DO $$
DECLARE visible_count integer; affected_count integer;
BEGIN
    IF core.current_user_id() IS NULL OR core.current_tenant_id() IS NULL THEN
      RAISE EXCEPTION 'Signed request context was not accepted';
    END IF;
    SELECT count(*) INTO visible_count FROM crm.client_accounts WHERE tenant_id=core.current_tenant_id();
    IF visible_count = 0 THEN RAISE EXCEPTION 'RLS fixture must contain at least one client account for tenant A'; END IF;
    SELECT count(*) INTO visible_count FROM crm.client_accounts WHERE tenant_id=current_setting('app.test_tenant_b')::uuid;
    IF visible_count <> 0 THEN RAISE EXCEPTION 'RLS leak: tenant A can read tenant B client accounts'; END IF;
    UPDATE crm.client_accounts SET legal_name='SHOULD NOT UPDATE' WHERE tenant_id=current_setting('app.test_tenant_b')::uuid;
    GET DIAGNOSTICS affected_count = ROW_COUNT;
    IF affected_count <> 0 THEN RAISE EXCEPTION 'RLS leak: tenant A updated tenant B client accounts'; END IF;
    DELETE FROM crm.client_accounts WHERE tenant_id=current_setting('app.test_tenant_b')::uuid;
    GET DIAGNOSTICS affected_count = ROW_COUNT;
    IF affected_count <> 0 THEN RAISE EXCEPTION 'RLS leak: tenant A deleted tenant B client accounts'; END IF;
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO crm.client_accounts(tenant_id,legal_name)
    VALUES(current_setting('app.test_tenant_b')::uuid,'SHOULD NOT INSERT');
    RAISE EXCEPTION 'RLS leak: tenant A inserted a row into tenant B';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- Changing the GUC without recomputing a valid HMAC must invalidate both identity and tenant.
SELECT set_config('app.tenant_id', lower(:'tenant_b'), true);
DO $$
BEGIN
  IF core.current_user_id() IS NOT NULL OR core.current_tenant_id() IS NOT NULL THEN
    RAISE EXCEPTION 'Forged tenant GUC was accepted without a matching signature';
  END IF;
  IF (SELECT count(*) FROM crm.client_accounts) <> 0 THEN
    RAISE EXCEPTION 'Rows remained visible after request-context signature became invalid';
  END IF;
END $$;
ROLLBACK;
