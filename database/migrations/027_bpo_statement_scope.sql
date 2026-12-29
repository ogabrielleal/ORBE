BEGIN;
SET LOCAL lock_timeout = '5s';

-- Both functions are STABLE. Keep both policies and both checks. Only the
-- signed office can match a row, so its membership is constant per statement.
DO $migration$
DECLARE
  relation_name text;
  policy_name text;
  original constant text := '((tenant_id = core.current_tenant_id()) AND core.has_active_tenant_membership(tenant_id))';
  boundary constant text := '(tenant_id = (SELECT core.current_tenant_id())
    AND (SELECT core.has_active_tenant_membership(core.current_tenant_id())))';
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['bpo_payables','bpo_receivables','bpo_bank_accounts',
    'bpo_bank_transactions','bpo_payment_batches','engagements','time_entries','irpf_cases']
  LOOP
    EXECUTE format('LOCK TABLE expansion.%I IN ACCESS EXCLUSIVE MODE',relation_name);
    FOREACH policy_name IN ARRAY ARRAY['tenant_membership_isolation','tenant_boundary_restrictive']
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_policies p
        WHERE p.schemaname='expansion' AND p.tablename=relation_name AND p.policyname=policy_name
          AND p.cmd='ALL' AND p.qual=original AND p.with_check=original
          AND p.permissive=CASE WHEN policy_name='tenant_boundary_restrictive' THEN 'RESTRICTIVE' ELSE 'PERMISSIVE' END
      ) THEN
        RAISE EXCEPTION 'Unexpected policy on expansion.% (%)',relation_name,policy_name;
      END IF;
      EXECUTE format('ALTER POLICY %I ON expansion.%I USING (%s) WITH CHECK (%s)',
        policy_name,relation_name,boundary,boundary);
    END LOOP;
  END LOOP;
END
$migration$;
COMMIT;
