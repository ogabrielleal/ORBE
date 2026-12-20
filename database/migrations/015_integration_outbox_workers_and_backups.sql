-- ORBE P2 closure: durable integration dispatch, webhook deliveries and backup metadata.
BEGIN;
SET ROLE orbe_owner;

-- Durable, lease-based processing for tenant and platform outboxes.
ALTER TABLE integration.outbox_events
  ADD COLUMN IF NOT EXISTS available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by text,
  ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz;
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.outbox_events'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE integration.outbox_events DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE integration.outbox_events ADD CONSTRAINT integration_outbox_events_status_check
  CHECK(status IN ('pending','processing','published','failed','dead_letter'));
ALTER TABLE integration.outbox_events ADD CONSTRAINT integration_outbox_events_max_attempts_check
  CHECK(max_attempts BETWEEN 1 AND 30);
CREATE INDEX IF NOT EXISTS ix_integration_outbox_dispatch
  ON integration.outbox_events(status,available_at,created_at)
  WHERE status IN ('pending','failed','processing');

ALTER TABLE management.platform_outbox
  ADD COLUMN IF NOT EXISTS available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by text,
  ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz;
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='management.platform_outbox'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE management.platform_outbox DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE management.platform_outbox ADD CONSTRAINT platform_outbox_status_check
  CHECK(status IN ('pending','processing','published','failed','dead_letter'));
ALTER TABLE management.platform_outbox ADD CONSTRAINT platform_outbox_max_attempts_check
  CHECK(max_attempts BETWEEN 1 AND 30);
CREATE INDEX IF NOT EXISTS ix_platform_outbox_dispatch
  ON management.platform_outbox(status,available_at,created_at)
  WHERE status IN ('pending','failed','processing');

-- Integration runs have independent leases and retry windows. Outbox publication
-- and connector execution are separate stages to avoid losing an event after claim.
ALTER TABLE integration.runs
  ADD COLUMN IF NOT EXISTS available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by text,
  ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_max_attempts_check
  CHECK(max_attempts BETWEEN 1 AND 30);
CREATE INDEX IF NOT EXISTS ix_integration_runs_worker
  ON integration.runs(status,available_at,created_at)
  WHERE status IN ('queued','failed','running');

-- Webhook delivery payload is snapshotted at dispatch time. Later edits to the
-- source aggregate cannot change the message that was originally queued.
ALTER TABLE integration.webhook_deliveries
  ADD COLUMN IF NOT EXISTS source_kind text,
  ADD COLUMN IF NOT EXISTS source_tenant_id uuid REFERENCES core.tenants(id),
  ADD COLUMN IF NOT EXISTS event_type text,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by text,
  ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS finished_at timestamptz;
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.webhook_deliveries'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE integration.webhook_deliveries DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE integration.webhook_deliveries ADD CONSTRAINT webhook_deliveries_status_check
  CHECK(status IN ('queued','sending','delivered','failed','dead_letter'));
ALTER TABLE integration.webhook_deliveries ADD CONSTRAINT webhook_deliveries_source_kind_check
  CHECK(source_kind IS NULL OR source_kind IN ('tenant','platform'));
ALTER TABLE integration.webhook_deliveries ADD CONSTRAINT webhook_deliveries_max_attempts_check
  CHECK(max_attempts BETWEEN 1 AND 30);
CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_worker
  ON integration.webhook_deliveries(status,next_retry_at,created_at)
  WHERE status IN ('queued','failed','sending');

-- The automation service account is allowed to drain tenant outbox rows, but
-- only after the platform-admin predicate passes. Regular tenant sessions retain
-- the original membership boundary.
DROP POLICY IF EXISTS tenant_boundary_restrictive ON integration.outbox_events;
CREATE POLICY tenant_boundary_restrictive ON integration.outbox_events AS RESTRICTIVE FOR ALL
  USING (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)))
  WITH CHECK (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)));
DROP POLICY IF EXISTS platform_outbox_worker ON integration.outbox_events;
CREATE POLICY platform_outbox_worker ON integration.outbox_events FOR ALL
  USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());

-- The generic webhook adapter is the first executable integration adapter.
-- Other provider codes remain planned until a vendor-specific adapter is installed.
RESET ROLE;
SET ROLE orbe_identity_owner;
UPDATE integration.providers SET adapter_status='available' WHERE code='webhook.generic';
RESET ROLE;
SET ROLE orbe_owner;

-- Read an IdP subject for offboarding without granting the worker broad access
-- to core.users. The function only returns a subject for a platform-admin context.
RESET ROLE;
SET ROLE orbe_identity_owner;
CREATE OR REPLACE FUNCTION core.get_user_idp_subject(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path=pg_catalog,core
AS $$
  SELECT u.idp_subject FROM core.users u
   WHERE u.id=p_user_id AND u.status IN ('disabled','blocked') AND core.is_platform_admin()
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION core.get_user_idp_subject(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.get_user_idp_subject(uuid) TO orbe_app,orbe_identity_owner;
RESET ROLE;
SET ROLE orbe_owner;

-- Backup jobs keep a machine-readable manifest reference and encryption metadata.
ALTER TABLE itsm.backup_jobs
  ADD COLUMN IF NOT EXISTS backup_format text NOT NULL DEFAULT 'orbe-encrypted-bundle-v1',
  ADD COLUMN IF NOT EXISTS manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS encrypted boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS restore_tested_at timestamptz;

GRANT SELECT,INSERT,UPDATE,DELETE ON integration.outbox_events,integration.webhook_deliveries,integration.runs,management.platform_outbox,itsm.backup_jobs TO orbe_app,orbe_identity_owner;
GRANT USAGE ON SCHEMA integration,management,itsm TO orbe_app,orbe_identity_owner;

COMMIT;
