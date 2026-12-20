-- ORBE P2 continuation: durable, allowlisted BI report execution.
BEGIN;
-- Migration 006 created bi.report_runs as the migration administrator.
ALTER TABLE bi.report_runs
  ADD COLUMN IF NOT EXISTS output_payload jsonb,
  ADD COLUMN IF NOT EXISTS output_sha256 char(64),
  ADD COLUMN IF NOT EXISTS output_format text NOT NULL DEFAULT 'json',
  ADD COLUMN IF NOT EXISTS generated_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid='bi.report_runs'::regclass AND conname='ck_bi_report_output_format'
  ) THEN
    ALTER TABLE bi.report_runs ADD CONSTRAINT ck_bi_report_output_format CHECK(output_format IN ('json'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid='bi.report_runs'::regclass AND conname='ck_bi_report_output_sha256'
  ) THEN
    ALTER TABLE bi.report_runs ADD CONSTRAINT ck_bi_report_output_sha256 CHECK(output_sha256 IS NULL OR output_sha256 ~ '^[0-9a-f]{64}$');
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ix_bi_report_runs_queue ON bi.report_runs(status,created_at) WHERE status IN ('queued','running');
GRANT SELECT,INSERT,UPDATE,DELETE ON bi.report_runs TO orbe_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON jobs.queue TO orbe_app;
GRANT USAGE ON SCHEMA bi,jobs TO orbe_app;
COMMIT;
