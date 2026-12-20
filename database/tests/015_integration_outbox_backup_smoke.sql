DO $$
DECLARE
  v_count integer;
  v_adapter text;
BEGIN
  IF to_regclass('integration.outbox_events') IS NULL OR to_regclass('management.platform_outbox') IS NULL OR to_regclass('integration.webhook_deliveries') IS NULL THEN
    RAISE EXCEPTION 'P2 outbox tables are missing';
  END IF;
  SELECT count(*) INTO v_count FROM information_schema.columns
   WHERE (table_schema,table_name,column_name) IN (
     ('integration','outbox_events','locked_at'),('integration','outbox_events','available_at'),
     ('management','platform_outbox','locked_at'),('management','platform_outbox','available_at'),
     ('integration','runs','locked_at'),('integration','runs','max_attempts'),
     ('integration','webhook_deliveries','payload'),('integration','webhook_deliveries','source_kind'),
     ('itsm','backup_jobs','manifest'),('itsm','backup_jobs','restore_tested_at')
   );
  IF v_count <> 10 THEN RAISE EXCEPTION 'P2 worker/backup columns incomplete: % of 10',v_count; END IF;
  SELECT adapter_status INTO v_adapter FROM integration.providers WHERE code='webhook.generic';
  IF v_adapter IS DISTINCT FROM 'available' THEN RAISE EXCEPTION 'Generic webhook adapter is not enabled'; END IF;
  IF to_regprocedure('core.get_user_idp_subject(uuid)') IS NULL THEN RAISE EXCEPTION 'Keycloak offboarding subject resolver is missing'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='integration' AND tablename='outbox_events' AND policyname='platform_outbox_worker') THEN
    RAISE EXCEPTION 'Platform worker policy for tenant outbox is missing';
  END IF;
END $$;

SELECT 'P2 integration outbox and backup schema smoke test passed' AS result;
