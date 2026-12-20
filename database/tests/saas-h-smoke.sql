-- ORBE H structural smoke test. Run after migrations 011 and 012 with a role
-- that can inspect PostgreSQL catalogs. This script is read-only.
DO $$
DECLARE
  required_tables text[] := ARRAY[
    'saas.plans','saas.plan_versions','saas.features','saas.plan_features',
    'saas.addons','saas.addon_versions','saas.subscriptions','saas.subscription_addons',
    'saas.invoices','saas.invoice_lines','saas.payment_attempts','saas.payment_methods',
    'saas.promo_codes','saas.promo_redemptions','saas.usage_events','saas.webhook_events',
    'saas.payment_refunds','saas.billing_cycle_runs'
  ];
  item text;
BEGIN
  FOREACH item IN ARRAY required_tables LOOP
    IF to_regclass(item) IS NULL THEN
      RAISE EXCEPTION 'Missing SaaS table: %', item;
    END IF;
  END LOOP;
  IF to_regprocedure('saas.has_feature(text)') IS NULL THEN
    RAISE EXCEPTION 'Missing saas.has_feature(text)';
  END IF;
  IF NOT has_function_privilege('orbe_app','saas.has_feature(text)','EXECUTE') THEN
    RAISE EXCEPTION 'orbe_app cannot execute saas.has_feature(text)';
  END IF;
  IF NOT has_table_privilege('orbe_identity_owner','saas.plan_versions','SELECT')
     OR NOT has_table_privilege('orbe_identity_owner','saas.subscriptions','SELECT')
     OR NOT has_table_privilege('orbe_identity_owner','saas.plan_features','SELECT')
     OR NOT has_table_privilege('orbe_identity_owner','saas.subscription_addons','SELECT')
     OR NOT has_table_privilege('orbe_identity_owner','saas.addon_features','SELECT') THEN
    RAISE EXCEPTION 'orbe_identity_owner is missing entitlement-function SELECT privileges';
  END IF;
  IF NOT has_table_privilege('orbe_identity_owner','saas.features','SELECT') THEN
    RAISE EXCEPTION 'orbe_identity_owner is missing feature catalog SELECT privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='saas' AND table_name='invoices' AND column_name='late_fee_bps') THEN
    RAISE EXCEPTION 'Invoice late-fee policy snapshot is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='saas.payment_refunds'::regclass AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'payment_refunds must enforce RLS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='saas.billing_cycle_runs'::regclass AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'billing_cycle_runs must enforce RLS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='saas' AND indexname='ux_saas_subscription_addon_active') THEN
    RAISE EXCEPTION 'Active add-on uniqueness index is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM saas.features WHERE code='services.specialized') THEN
    RAISE EXCEPTION 'services.specialized entitlement is missing';
  END IF;
END $$;

SELECT 'ORBE SaaS H structural smoke test passed' AS result;
