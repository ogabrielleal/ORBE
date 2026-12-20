-- ORBE P2: durable background jobs, notification leases and document scan metadata.
BEGIN;
SET ROLE orbe_owner;
CREATE SCHEMA IF NOT EXISTS jobs AUTHORIZATION orbe_owner;
CREATE TABLE IF NOT EXISTS jobs.queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES core.tenants(id),
  queue_name text NOT NULL,
  job_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','retry','dead_letter','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  max_attempts integer NOT NULL DEFAULT 8 CHECK(max_attempts BETWEEN 1 AND 30),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE(queue_name,idempotency_key)
);
CREATE INDEX IF NOT EXISTS ix_jobs_claim ON jobs.queue(queue_name,status,available_at,created_at);
CREATE INDEX IF NOT EXISTS ix_jobs_tenant ON jobs.queue(tenant_id,created_at DESC);
-- Migration 006 created notifications.deliveries as the migration administrator.
RESET ROLE;
ALTER TABLE notifications.deliveries ADD COLUMN IF NOT EXISTS locked_at timestamptz;
ALTER TABLE notifications.deliveries ADD COLUMN IF NOT EXISTS locked_by text;
ALTER TABLE notifications.deliveries ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
ALTER TABLE notifications.deliveries ADD COLUMN IF NOT EXISTS finished_at timestamptz;
SET ROLE orbe_owner;
ALTER TABLE docs.documents ADD COLUMN IF NOT EXISTS scan_status text NOT NULL DEFAULT 'pending'
  CHECK(scan_status IN ('pending','clean','infected','error','not_configured'));
ALTER TABLE docs.documents ADD COLUMN IF NOT EXISTS scan_completed_at timestamptz;
ALTER TABLE docs.documents ADD COLUMN IF NOT EXISTS storage_driver text NOT NULL DEFAULT 'local'
  CHECK(storage_driver IN ('local','s3'));
CREATE INDEX IF NOT EXISTS ix_documents_scan_queue ON docs.documents(scan_status,uploaded_at) WHERE status='quarantined';
ALTER TABLE jobs.queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs.queue FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_admin_jobs ON jobs.queue USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
GRANT SELECT,INSERT,UPDATE,DELETE ON jobs.queue TO orbe_app;
GRANT USAGE ON SCHEMA jobs TO orbe_app;
COMMIT;
