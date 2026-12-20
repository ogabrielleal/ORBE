-- P2 BI report worker structural smoke test. Run after migration 014.
\set ON_ERROR_STOP on
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='bi' AND table_name='report_runs' AND column_name='output_payload') THEN
    RAISE EXCEPTION 'BI report output_payload column is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='bi' AND table_name='report_runs' AND column_name='output_sha256') THEN
    RAISE EXCEPTION 'BI report output_sha256 column is missing';
  END IF;
  IF to_regclass('jobs.queue') IS NULL THEN RAISE EXCEPTION 'Durable jobs queue is missing'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='bi' AND indexname='ix_bi_report_runs_queue') THEN
    RAISE EXCEPTION 'BI report queue index is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='jobs' AND tablename='queue' AND policyname='platform_admin_jobs') THEN
    RAISE EXCEPTION 'Jobs queue platform-admin RLS policy is missing';
  END IF;
END $$;
