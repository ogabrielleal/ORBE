-- ORBE ERP 0.9.0 - P1 Security Foundation
-- Signed database request context, restrictive tenant boundaries and least-privilege roles.
-- Run as the PostgreSQL migration administrator. The context secret is injected from the
-- private ORBE_CONTEXT_HMAC_SECRET environment variable; it is never stored in source control.
\getenv context_secret ORBE_CONTEXT_HMAC_SECRET
CREATE EXTENSION IF NOT EXISTS pgcrypto;

BEGIN;

-- Runtime and owner roles must never inherit administrative PostgreSQL capabilities.
ALTER ROLE orbe_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE orbe_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE orbe_identity_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
ALTER ROLE keycloak LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
REVOKE CONNECT, TEMP ON DATABASE orbe FROM PUBLIC;
GRANT CONNECT ON DATABASE orbe TO orbe_owner, orbe_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO orbe_app;

-- A single private HMAC key authenticates transaction-local app.user_id/app.tenant_id.
-- orbe_app has no SELECT privilege on this table. Only the non-login SECURITY DEFINER owner can read it.
CREATE TABLE IF NOT EXISTS core.request_context_keys (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  secret text NOT NULL CHECK (secret ~ '^[0-9a-fA-F]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE core.request_context_keys OWNER TO orbe_identity_owner;
INSERT INTO core.request_context_keys(singleton,secret)
VALUES (true, :'context_secret')
ON CONFLICT (singleton) DO NOTHING;
SELECT set_config('orbe.migration_context_secret', :'context_secret', false) IS NOT NULL;
DO $$
BEGIN
  IF (SELECT secret FROM core.request_context_keys WHERE singleton)
       IS DISTINCT FROM current_setting('orbe.migration_context_secret', true) THEN
    RAISE EXCEPTION 'ORBE_CONTEXT_HMAC_SECRET differs from the database key. Perform the documented coordinated key rotation before starting the API.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION core.request_context_is_valid()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, core, public
AS $$
DECLARE
  v_user_raw text;
  v_tenant_raw text;
  v_issued_raw text;
  v_signature text;
  v_user uuid;
  v_tenant uuid;
  v_issued bigint;
  v_secret text;
  v_payload text;
  v_expected bytea;
  v_provided bytea;
  v_now bigint := floor(extract(epoch FROM now()))::bigint;
BEGIN
  v_user_raw := NULLIF(current_setting('app.user_id', true), '');
  v_tenant_raw := NULLIF(current_setting('app.tenant_id', true), '');
  v_issued_raw := NULLIF(current_setting('app.context_issued_at', true), '');
  v_signature := lower(COALESCE(current_setting('app.context_signature', true), ''));

  IF v_user_raw IS NULL OR v_issued_raw IS NULL OR v_issued_raw !~ '^[0-9]{10}$' OR v_signature !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  v_user := v_user_raw::uuid;
  IF v_tenant_raw IS NOT NULL THEN v_tenant := v_tenant_raw::uuid; END IF;
  v_issued := v_issued_raw::bigint;

  -- A short validity window limits replay of a captured context signature.
  IF v_issued < v_now - 900 OR v_issued > v_now + 60 THEN RETURN false; END IF;

  SELECT k.secret INTO v_secret FROM core.request_context_keys k WHERE k.singleton = true;
  IF v_secret IS NULL THEN RETURN false; END IF;

  v_payload := v_user::text || '|' || COALESCE(v_tenant::text, '') || '|' || v_issued::text;
  v_expected := public.hmac(convert_to(v_payload, 'UTF8'), convert_to(v_secret, 'UTF8'), 'sha256');
  v_provided := decode(v_signature, 'hex');
  IF v_expected IS DISTINCT FROM v_provided THEN RETURN false; END IF;

  -- Disabled identities immediately lose database context even if a stale token remains in flight.
  RETURN EXISTS (SELECT 1 FROM core.users u WHERE u.id = v_user AND u.status = 'active');
EXCEPTION
  WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END;
$$;
ALTER FUNCTION core.request_context_is_valid() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.request_context_is_valid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.request_context_is_valid() TO orbe_app, orbe_owner, orbe_identity_owner;

-- Replace raw GUC readers. A caller can still set a GUC, but cannot forge the HMAC context.
CREATE OR REPLACE FUNCTION core.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE WHEN core.request_context_is_valid()
              THEN NULLIF(current_setting('app.user_id', true), '')::uuid
              ELSE NULL::uuid END
$$;

CREATE OR REPLACE FUNCTION core.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT CASE WHEN core.request_context_is_valid()
              THEN NULLIF(current_setting('app.tenant_id', true), '')::uuid
              ELSE NULL::uuid END
$$;
GRANT EXECUTE ON FUNCTION core.current_user_id(), core.current_tenant_id() TO orbe_app, orbe_owner, orbe_identity_owner;
GRANT EXECUTE ON FUNCTION core.is_platform_admin() TO orbe_app, orbe_owner, orbe_identity_owner;
GRANT EXECUTE ON FUNCTION core.has_tenant_permission(uuid,text) TO orbe_app, orbe_owner, orbe_identity_owner;
GRANT SELECT ON core.users TO orbe_app;

-- Membership validity also depends on the tenant remaining active.
CREATE OR REPLACE FUNCTION core.has_active_tenant_membership(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, core
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM core.tenant_memberships m
      JOIN core.tenants t ON t.id = m.tenant_id
     WHERE m.tenant_id = p_tenant_id
       AND m.user_id = core.current_user_id()
       AND m.status = 'active'
       AND t.status = 'active'
       AND (
         NOT EXISTS (
           SELECT 1 FROM core.membership_roles mr
           JOIN core.roles r ON r.id = mr.role_id
           WHERE mr.tenant_id = m.tenant_id AND mr.user_id = m.user_id AND r.code = 'orbe-support'
         )
         OR EXISTS (
           SELECT 1 FROM core.membership_roles mr
           JOIN core.roles r ON r.id = mr.role_id
           WHERE mr.tenant_id = m.tenant_id AND mr.user_id = m.user_id AND r.code <> 'orbe-support'
         )
         OR EXISTS (
           SELECT 1 FROM core.support_grants sg
           WHERE sg.tenant_id = m.tenant_id AND sg.user_id = m.user_id
             AND sg.revoked_at IS NULL AND sg.starts_at <= now() AND sg.expires_at > now()
         )
       )
  )
$$;
ALTER FUNCTION core.has_active_tenant_membership(uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.has_active_tenant_membership(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.has_active_tenant_membership(uuid) TO orbe_app, orbe_owner, orbe_identity_owner;

-- Invitation acceptance is bound to the identity authenticated by the API; a caller cannot accept for another user.
CREATE OR REPLACE FUNCTION core.accept_tenant_invitation(p_tenant_id uuid,p_token_hash char(64),p_user_id uuid)
RETURNS TABLE(tenant_id uuid,role_code text,department_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,core
AS $$
DECLARE inv core.user_invitations%ROWTYPE; usr core.users%ROWTYPE;
BEGIN
 IF core.current_user_id() IS NULL OR p_user_id IS DISTINCT FROM core.current_user_id() THEN
   RAISE EXCEPTION 'invitation must be accepted by the authenticated identity' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM core.tenants WHERE id=p_tenant_id AND status='active') THEN RAISE EXCEPTION 'tenant is not active' USING ERRCODE='42501'; END IF;
 SELECT * INTO inv FROM core.user_invitations WHERE tenant_id=p_tenant_id AND token_hash=p_token_hash AND status='pending' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'invitation invalid or expired' USING ERRCODE='P0002'; END IF;
 SELECT * INTO usr FROM core.users WHERE id=p_user_id AND status='active';
 IF NOT FOUND OR lower(usr.email)<>lower(inv.email) THEN RAISE EXCEPTION 'identity does not match invitation' USING ERRCODE='42501'; END IF;
 INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at) VALUES(inv.tenant_id,p_user_id,'active',now())
 ON CONFLICT(tenant_id,user_id) DO UPDATE SET status='active',joined_at=COALESCE(core.tenant_memberships.joined_at,now());
 INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
 SELECT inv.tenant_id,p_user_id,r.id,inv.department_code FROM core.roles r WHERE r.code=inv.role_code ON CONFLICT DO NOTHING;
 UPDATE core.user_invitations SET status='accepted',accepted_user_id=p_user_id,token_hash=repeat('0',64) WHERE id=inv.id;
 INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(p_tenant_id,p_user_id,'membership.invitation_accepted','user_invitation',inv.id::text,jsonb_build_object('role',inv.role_code,'department',inv.department_code));
 RETURN QUERY SELECT inv.tenant_id,inv.role_code,inv.department_code;
END $$;
ALTER FUNCTION core.accept_tenant_invitation(uuid,char,uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.accept_tenant_invitation(uuid,char,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.accept_tenant_invitation(uuid,char,uuid) TO orbe_app;

-- The SLA worker is privileged because it scans multiple tenant queues. Require a signed platform-admin context.
CREATE OR REPLACE FUNCTION ops.process_overdue_work_items()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ops,core,notifications
AS $$
DECLARE t record; total integer := 0;
BEGIN
  IF NOT core.is_platform_admin() THEN
    RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501';
  END IF;
  IF NOT pg_try_advisory_xact_lock(918273645) THEN RETURN 0; END IF;
  FOR t IN
    SELECT w.id,w.tenant_id,w.due_at,w.title
      FROM ops.work_items w
     WHERE w.status NOT IN ('completed','cancelled')
       AND w.due_at < now()
       AND NOT EXISTS (
         SELECT 1 FROM ops.sla_events e
          WHERE e.work_item_id=w.id AND e.event_code='overdue'
            AND e.created_at >= date_trunc('day',now())
       )
     ORDER BY w.due_at
     LIMIT 500
  LOOP
    INSERT INTO ops.sla_events(tenant_id,work_item_id,event_code,details)
    VALUES(t.tenant_id,t.id,'overdue',jsonb_build_object('dueAt',t.due_at,'title',t.title));
    INSERT INTO notifications.events(tenant_id,recipient_user_id,event_code,title,body,entity_type,entity_id,metadata)
    SELECT t.tenant_id,a.user_id,'task.overdue','Tarefa em atraso',t.title,'work_item',t.id::text,jsonb_build_object('dueAt',t.due_at)
      FROM ops.task_assignments a
     WHERE a.tenant_id=t.tenant_id AND a.work_item_id=t.id AND a.role IN ('assignee','reviewer')
    ON CONFLICT DO NOTHING;
    total := total + 1;
  END LOOP;
  RETURN total;
END $$;
ALTER FUNCTION ops.process_overdue_work_items() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION ops.process_overdue_work_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.process_overdue_work_items() TO orbe_app;

-- Idempotent compatibility repair for databases where 006 was recorded before
-- the legacy integration.connections/runs schema was normalized.
DO $$
DECLARE c record; v_pk text; v_pk_def text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid='integration.runs'::regclass AND contype='f'
       AND confrelid='integration.connections'::regclass
  LOOP
    EXECUTE format('ALTER TABLE integration.runs DROP CONSTRAINT %I',c.conname);
  END LOOP;

  ALTER TABLE integration.connections ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES core.tenants(id);
  ALTER TABLE integration.connections ALTER COLUMN id SET NOT NULL;
  ALTER TABLE integration.connections ALTER COLUMN tenant_id DROP NOT NULL;
  ALTER TABLE integration.connections ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'shared';
  ALTER TABLE integration.connections ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES core.users(id);
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.connections'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE integration.connections DROP CONSTRAINT %I',c.conname);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.connections'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%mode%' LOOP
    EXECUTE format('ALTER TABLE integration.connections DROP CONSTRAINT %I',c.conname);
  END LOOP;
  UPDATE integration.connections SET status=CASE status WHEN 'inactive' THEN 'draft' WHEN 'suspended' THEN 'paused' ELSE status END;
  ALTER TABLE integration.connections ALTER COLUMN status SET DEFAULT 'draft';
  ALTER TABLE integration.connections ADD CONSTRAINT integration_connections_status_check CHECK(status IN ('draft','active','paused','error','revoked'));
  ALTER TABLE integration.connections ADD CONSTRAINT integration_connections_mode_check CHECK(mode IN ('shared','dedicated'));

  SELECT conname,pg_get_constraintdef(oid) INTO v_pk,v_pk_def
    FROM pg_constraint WHERE conrelid='integration.connections'::regclass AND contype='p';
  IF v_pk IS NOT NULL AND v_pk_def <> 'PRIMARY KEY (id)' THEN
    EXECUTE format('ALTER TABLE integration.connections DROP CONSTRAINT %I',v_pk);
    v_pk := NULL;
  END IF;
  IF v_pk IS NULL THEN ALTER TABLE integration.connections ADD CONSTRAINT integration_connections_pkey PRIMARY KEY(id); END IF;

  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS tenant_id uuid;
  ALTER TABLE integration.runs ALTER COLUMN id SET NOT NULL;
  ALTER TABLE integration.runs ALTER COLUMN tenant_id DROP NOT NULL;
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'outbound';
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS request_hash char(64);
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS payload_summary jsonb NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS result_summary jsonb NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS error_code text;
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
  ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES core.users(id);
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%direction%' LOOP
    EXECUTE format('ALTER TABLE integration.runs DROP CONSTRAINT %I',c.conname);
  END LOOP;
  ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_direction_check CHECK(direction IN ('inbound','outbound'));

  SELECT conname,pg_get_constraintdef(oid) INTO v_pk,v_pk_def
    FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND contype='p';
  IF v_pk IS NOT NULL AND v_pk_def <> 'PRIMARY KEY (id)' THEN
    EXECUTE format('ALTER TABLE integration.runs DROP CONSTRAINT %I',v_pk);
    v_pk := NULL;
  END IF;
  IF v_pk IS NULL THEN ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_pkey PRIMARY KEY(id); END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND conname='integration_runs_connection_id_fkey') THEN
    ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_connection_id_fkey FOREIGN KEY(connection_id) REFERENCES integration.connections(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND contype='f' AND confrelid='core.tenants'::regclass) THEN
    ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_tenant_id_fkey FOREIGN KEY(tenant_id) REFERENCES core.tenants(id);
  END IF;
  CREATE UNIQUE INDEX IF NOT EXISTS ux_integration_runs_connection_idempotency ON integration.runs(connection_id,idempotency_key);
  CREATE INDEX IF NOT EXISTS ix_integration_runs_queue_v2 ON integration.runs(status,next_retry_at,created_at);
END $$;

-- Every tenant-owned row gets a RESTRICTIVE boundary. This ANDs with existing
-- permissive business policies, preventing a future broad policy from overriding isolation.
DO $$
DECLARE t regclass;
DECLARE tenant_tables regclass[] := ARRAY[
  'crm.client_accounts'::regclass,'core.establishments'::regclass,'core.contracts'::regclass,'core.contract_services'::regclass,
  'ops.work_items'::regclass,'ops.task_assignments'::regclass,'ops.work_item_status_history'::regclass,'ops.obligations'::regclass,
  'docs.documents'::regclass,'docs.work_item_documents'::regclass,'integration.connections'::regclass,'integration.runs'::regclass,'integration.webhook_endpoints'::regclass,
  'finance.invoices'::regclass,'audit.events'::regclass,'integration.outbox_events'::regclass,'core.support_grants'::regclass,'core.module_records'::regclass,
  'core.tenant_settings'::regclass,'core.tenant_limits'::regclass,'core.tenant_branding'::regclass,'core.user_invitations'::regclass,
  'crm.leads'::regclass,'crm.contacts'::regclass,'crm.opportunities'::regclass,'crm.activities'::regclass,'crm.diagnostics'::regclass,'crm.proposals'::regclass,
  'core.contract_establishments'::regclass,'ops.onboarding_projects'::regclass,'ops.onboarding_checklist_items'::regclass,
  'ops.migration_batches'::regclass,'ops.go_live_approvals'::regclass,'core.tax_profiles'::regclass,'core.accounting_profiles'::regclass,'core.payroll_profiles'::regclass,
  'ops.intake_requests'::regclass,'ops.intake_request_documents'::regclass,'ops.work_item_dependencies'::regclass,
  'ops.work_item_checklist_items'::regclass,'ops.work_item_comments'::regclass,'ops.work_item_approvals'::regclass,
  'ops.sla_events'::regclass,'ops.deliveries'::regclass,'ops.delivery_items'::regclass,'ops.portal_notifications'::regclass,
  'engine.rule_packs'::regclass,'engine.rule_versions'::regclass,'engine.executions'::regclass,'tax.assessments'::regclass,
  'accounting.chart_of_accounts'::regclass,'accounting.journal_entries'::regclass,'accounting.journal_lines'::regclass,
  'accounting.fixed_assets'::regclass,'accounting.depreciation_runs'::regclass,'accounting.reconciliation_runs'::regclass,
  'payroll.employers'::regclass,'payroll.employees'::regclass,'payroll.runs'::regclass,'payroll.run_items'::regclass,'payroll.employment_events'::regclass,
  'corporate.cases'::regclass,'corporate.case_documents'::regclass,'corporate.case_events'::regclass,
  'support.tickets'::regclass,'support.ticket_messages'::regclass,'support.customer_health'::regclass,'support.satisfaction_surveys'::regclass,
  'quality.reviews'::regclass,'quality.nonconformities'::regclass,'quality.corrective_actions'::regclass,'quality.risk_register'::regclass,
  'expansion.engagements'::regclass,'expansion.engagement_events'::regclass,'expansion.engagement_checklist_items'::regclass,
  'expansion.workpapers'::regclass,'expansion.findings'::regclass,'expansion.recommendations'::regclass,'expansion.deliverables'::regclass,
  'expansion.time_entries'::regclass,'expansion.audit_procedures'::regclass,'expansion.expert_cases'::regclass,'expansion.expert_questions'::regclass,
  'expansion.bpo_bank_accounts'::regclass,'expansion.bpo_payables'::regclass,'expansion.bpo_receivables'::regclass,
  'expansion.bpo_bank_imports'::regclass,'expansion.bpo_bank_transactions'::regclass,'expansion.bpo_payments'::regclass,
  'expansion.bpo_receipts'::regclass,'expansion.bpo_payment_batches'::regclass,'expansion.bpo_payment_batch_items'::regclass,
  'expansion.bpo_cash_forecasts'::regclass,'expansion.irpf_rule_versions'::regclass,'expansion.irpf_cases'::regclass,
  'expansion.irpf_items'::regclass,'expansion.irpf_case_documents'::regclass,'expansion.irpf_calculations'::regclass,'expansion.irpf_case_events'::regclass,
  'management.sla_breach_events'::regclass
];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_boundary_restrictive ON %s', t);
    IF t::text IN ('integration.connections','integration.runs') THEN
      EXECUTE format(
        'CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))) WITH CHECK (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)))',
        t
      );
    ELSIF t::text IN ('integration.webhook_endpoints','management.sla_breach_events') THEN
      EXECUTE format(
        'CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',
        t
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',
        t
      );
    END IF;
  END LOOP;
END $$;

-- Global administrative tables retain a restrictive platform-admin boundary as defense in depth.
DO $$
DECLARE t regclass;
DECLARE platform_tables regclass[] := ARRAY[
  'core.platform_admins'::regclass,
  'company_finance.accounts'::regclass,'company_finance.bank_transactions'::regclass,'company_finance.budgets'::regclass,
  'company_finance.close_periods'::regclass,'company_finance.cost_centers'::regclass,'company_finance.entries'::regclass,
  'hr.employees'::regclass,'hr.lifecycle_events'::regclass,'hr.performance_reviews'::regclass,'hr.positions'::regclass,
  'hr.requisitions'::regclass,'hr.training_records'::regclass,
  'integration.providers'::regclass,'integration.mapping_rules'::regclass,'integration.webhook_deliveries'::regclass,
  'itsm.asset_movements'::regclass,'itsm.assets'::regclass,'itsm.audit_events'::regclass,'itsm.backup_jobs'::regclass,
  'itsm.change_history'::regclass,'itsm.change_requests'::regclass,'itsm.license_assignments'::regclass,
  'itsm.maintenance_windows'::regclass,'itsm.sla_policies'::regclass,'itsm.software_licenses'::regclass,
  'itsm.ticket_comments'::regclass,'itsm.ticket_history'::regclass,'itsm.tickets'::regclass,
  'knowledge.acknowledgements'::regclass,'knowledge.categories'::regclass,'knowledge.read_assignments'::regclass,
  'management.automation_runs'::regclass,'management.platform_outbox'::regclass,
  'bi.dashboards'::regclass,'bi.metric_definitions'::regclass,'bi.report_definitions'::regclass,'bi.report_runs'::regclass,
  'notifications.templates'::regclass
];
BEGIN
  FOREACH t IN ARRAY platform_tables LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS platform_admin_boundary ON %s',t);
    EXECUTE format('CREATE POLICY platform_admin_boundary ON %s AS RESTRICTIVE FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
  END LOOP;
END $$;

-- Special tables have no tenant_id column; preserve their intended user/admin/public visibility while making it restrictive.
DO $$
BEGIN
  ALTER TABLE notifications.events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE notifications.events FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS request_context_boundary ON notifications.events;
  CREATE POLICY request_context_boundary ON notifications.events AS RESTRICTIVE FOR ALL
    USING (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(tenant_id)))
    WITH CHECK (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(tenant_id)));

  ALTER TABLE notifications.deliveries ENABLE ROW LEVEL SECURITY;
  ALTER TABLE notifications.deliveries FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS request_context_boundary ON notifications.deliveries;
  CREATE POLICY request_context_boundary ON notifications.deliveries AS RESTRICTIVE FOR ALL
    USING (core.is_platform_admin() OR EXISTS (
      SELECT 1 FROM notifications.events e
       WHERE e.id=event_id AND e.tenant_id=core.current_tenant_id()
         AND e.recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(e.tenant_id)
    ))
    WITH CHECK (core.is_platform_admin() OR EXISTS (
      SELECT 1 FROM notifications.events e
       WHERE e.id=event_id AND e.tenant_id=core.current_tenant_id()
         AND e.recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(e.tenant_id)
    ));

  ALTER TABLE notifications.preferences ENABLE ROW LEVEL SECURITY;
  ALTER TABLE notifications.preferences FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS request_context_boundary ON notifications.preferences;
  CREATE POLICY request_context_boundary ON notifications.preferences AS RESTRICTIVE FOR ALL
    USING (core.is_platform_admin() OR user_id=core.current_user_id())
    WITH CHECK (core.is_platform_admin() OR user_id=core.current_user_id());

  ALTER TABLE bi.metric_snapshots ENABLE ROW LEVEL SECURITY;
  ALTER TABLE bi.metric_snapshots FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS request_context_boundary ON bi.metric_snapshots;
  CREATE POLICY request_context_boundary ON bi.metric_snapshots AS RESTRICTIVE FOR ALL
    USING (core.is_platform_admin())
    WITH CHECK (core.is_platform_admin());

  ALTER TABLE knowledge.articles ENABLE ROW LEVEL SECURITY;
  ALTER TABLE knowledge.articles FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS request_context_boundary ON knowledge.articles;
  CREATE POLICY request_context_boundary ON knowledge.articles AS RESTRICTIVE FOR ALL
    USING (core.is_platform_admin() OR (status='published' AND (audience='public' OR (audience='partner' AND core.current_user_id() IS NOT NULL AND EXISTS (
      SELECT 1 FROM core.tenant_memberships m JOIN core.tenants t ON t.id=m.tenant_id
       WHERE m.user_id=core.current_user_id() AND m.status='active' AND t.status='active'
    )))))
    WITH CHECK (core.is_platform_admin());

  ALTER TABLE knowledge.article_versions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE knowledge.article_versions FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS request_context_boundary ON knowledge.article_versions;
  CREATE POLICY request_context_boundary ON knowledge.article_versions AS RESTRICTIVE FOR ALL
    USING (core.is_platform_admin() OR (status='published' AND EXISTS (
      SELECT 1 FROM knowledge.articles a WHERE a.id=article_id AND a.status='published'
        AND (a.audience='public' OR (a.audience='partner' AND core.current_user_id() IS NOT NULL AND EXISTS (
          SELECT 1 FROM core.tenant_memberships m JOIN core.tenants t ON t.id=m.tenant_id
           WHERE m.user_id=core.current_user_id() AND m.status='active' AND t.status='active'
        )))
    )))
    WITH CHECK (core.is_platform_admin());
END $$;

-- Ensure the runtime role cannot bypass RLS or administer PostgreSQL roles.
DO $$
DECLARE r record;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolcanlogin
    INTO r FROM pg_roles WHERE rolname='orbe_app';
  IF r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR NOT r.rolcanlogin THEN
    RAISE EXCEPTION 'orbe_app role attributes violate the least-privilege baseline';
  END IF;
END $$;

COMMIT;
