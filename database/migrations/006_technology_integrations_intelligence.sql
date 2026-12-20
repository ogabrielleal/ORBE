-- ORBE ERP 0.7.0 - F. Tecnologia, Integrações e Inteligência
-- Reuses existing itsm.* and management.platform_outbox from migration 005.
BEGIN;

CREATE SCHEMA IF NOT EXISTS integration;
CREATE SCHEMA IF NOT EXISTS bi;
CREATE SCHEMA IF NOT EXISTS knowledge;
CREATE SCHEMA IF NOT EXISTS notifications;

-- Ensure integration base tables exist before upgrading legacy versions of them.
CREATE TABLE IF NOT EXISTS integration.providers (
  code text PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL CHECK(category IN ('accounting','payroll','fiscal','banking','storage','messaging','webhook','other')),
  adapter_status text NOT NULL DEFAULT 'planned' CHECK(adapter_status IN ('planned','available','deprecated')),
  documentation_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS integration.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES core.tenants(id),
  provider_code text NOT NULL REFERENCES integration.providers(code),
  display_name text NOT NULL,
  mode text NOT NULL DEFAULT 'shared' CHECK(mode IN ('shared','dedicated')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','error','revoked')),
  secret_reference text,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (config <> 'null'::jsonb)
);
CREATE TABLE IF NOT EXISTS integration.runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES core.tenants(id),
  connection_id uuid NOT NULL REFERENCES integration.connections(id),
  operation_code text NOT NULL,
  idempotency_key text NOT NULL,
  direction text NOT NULL CHECK(direction IN ('inbound','outbound')),
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed','dead_letter','cancelled')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
  request_hash char(64),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_code text,
  error_summary text,
  next_retry_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Compatibility bridge: migrations 001 created tenant-keyed connection/run tables.
-- The integration hub introduced in 006 needs globally addressable UUIDs and
-- additional execution metadata. Upgrade the existing tables before creating
-- foreign keys to connections(id); CREATE TABLE IF NOT EXISTS alone cannot do this.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'integration.runs'::regclass
       AND contype = 'f'
       AND confrelid = 'integration.connections'::regclass
  LOOP
    EXECUTE format('ALTER TABLE integration.runs DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE integration.connections ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES core.tenants(id);
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.connections'::regclass AND contype='p' LOOP
    EXECUTE format('ALTER TABLE integration.connections DROP CONSTRAINT %I',c.conname);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.connections'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE integration.connections DROP CONSTRAINT %I',c.conname);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.connections'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%mode%' LOOP
    EXECUTE format('ALTER TABLE integration.connections DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE integration.connections ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE integration.connections ALTER COLUMN id SET NOT NULL;
ALTER TABLE integration.connections ADD CONSTRAINT integration_connections_pkey PRIMARY KEY (id);
ALTER TABLE integration.connections ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'shared';
ALTER TABLE integration.connections ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES core.users(id);
ALTER TABLE integration.connections DROP CONSTRAINT IF EXISTS integration_connections_status_check;
UPDATE integration.connections SET status = CASE status WHEN 'inactive' THEN 'draft' WHEN 'suspended' THEN 'paused' ELSE status END;
ALTER TABLE integration.connections ALTER COLUMN status SET DEFAULT 'draft';
ALTER TABLE integration.connections ADD CONSTRAINT integration_connections_status_check
  CHECK (status IN ('draft','active','paused','error','revoked'));
ALTER TABLE integration.connections ADD CONSTRAINT integration_connections_mode_check
  CHECK (mode IN ('shared','dedicated'));

ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS tenant_id uuid;
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND contype='p' LOOP
    EXECUTE format('ALTER TABLE integration.runs DROP CONSTRAINT %I',c.conname);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%direction%' LOOP
    EXECUTE format('ALTER TABLE integration.runs DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE integration.runs ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE integration.runs ALTER COLUMN id SET NOT NULL;
ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_pkey PRIMARY KEY (id);
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'outbound';
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS request_hash char(64);
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS payload_summary jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS result_summary jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS error_code text;
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
ALTER TABLE integration.runs ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES core.users(id);
ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_direction_check
  CHECK (direction IN ('inbound','outbound'));
ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_connection_id_fkey
  FOREIGN KEY (connection_id) REFERENCES integration.connections(id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='integration.runs'::regclass AND contype='f' AND confrelid='core.tenants'::regclass) THEN
    ALTER TABLE integration.runs ADD CONSTRAINT integration_runs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES core.tenants(id);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_integration_runs_connection_idempotency
  ON integration.runs(connection_id,idempotency_key);
CREATE INDEX IF NOT EXISTS ix_integration_runs_queue_v2
  ON integration.runs(status,next_retry_at,created_at);

-- Integration hub: connector definitions and tenant-scoped connections.
CREATE TABLE IF NOT EXISTS integration.providers (
  code text PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL CHECK(category IN ('accounting','payroll','fiscal','banking','storage','messaging','webhook','other')),
  adapter_status text NOT NULL DEFAULT 'planned' CHECK(adapter_status IN ('planned','available','deprecated')),
  documentation_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS integration.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES core.tenants(id),
  provider_code text NOT NULL REFERENCES integration.providers(code),
  display_name text NOT NULL,
  mode text NOT NULL DEFAULT 'shared' CHECK(mode IN ('shared','dedicated')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','error','revoked')),
  secret_reference text,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (config <> 'null'::jsonb)
);
CREATE INDEX IF NOT EXISTS ix_integration_connections_tenant ON integration.connections(tenant_id,status,provider_code);
CREATE TABLE IF NOT EXISTS integration.mapping_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES integration.connections(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK(version>0),
  mapping jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','retired')),
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(connection_id,version)
);
CREATE TABLE IF NOT EXISTS integration.runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES integration.connections(id),
  operation_code text NOT NULL,
  idempotency_key text NOT NULL,
  direction text NOT NULL CHECK(direction IN ('inbound','outbound')),
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed','dead_letter','cancelled')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
  request_hash char(64),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_code text,
  error_summary text,
  next_retry_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_integration_runs_queue ON integration.runs(status,next_retry_at,created_at);
CREATE INDEX IF NOT EXISTS ix_integration_runs_connection ON integration.runs(connection_id,created_at DESC);
CREATE TABLE IF NOT EXISTS integration.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES core.tenants(id),
  name text NOT NULL,
  target_url text NOT NULL,
  secret_reference text NOT NULL,
  subscribed_events text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','revoked')),
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS integration.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id uuid NOT NULL REFERENCES integration.webhook_endpoints(id),
  event_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','delivered','failed','dead_letter')),
  attempts integer NOT NULL DEFAULT 0,
  response_code integer,
  response_summary text,
  next_retry_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(endpoint_id,event_id)
);
CREATE INDEX IF NOT EXISTS ix_webhook_delivery_queue ON integration.webhook_deliveries(status,next_retry_at,created_at);

-- BI: governed metric definitions and report jobs; no arbitrary SQL from the UI.
CREATE TABLE IF NOT EXISTS bi.metric_definitions (
  code text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  source_domain text NOT NULL,
  calculation_version integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  owner_role text NOT NULL DEFAULT 'platform-admin',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bi.dashboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  audience text NOT NULL CHECK(audience IN ('platform','tenant','department')),
  layout jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bi.report_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  source_domain text NOT NULL,
  parameters_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_formats text[] NOT NULL DEFAULT ARRAY['csv']::text[],
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bi.report_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES bi.report_definitions(id),
  requested_by uuid NOT NULL REFERENCES core.users(id),
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed','cancelled')),
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_reference text,
  row_count integer,
  error_summary text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bi.metric_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  metric_code text NOT NULL REFERENCES bi.metric_definitions(code),
  tenant_id uuid REFERENCES core.tenants(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  value_numeric numeric(20,4),
  dimensions jsonb NOT NULL DEFAULT '{}'::jsonb,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(period_end>=period_start)
);
CREATE INDEX IF NOT EXISTS ix_bi_metric_snapshots ON bi.metric_snapshots(metric_code,tenant_id,period_end DESC);

-- Knowledge base: versioned SOPs, policies, release notes and acknowledgements.
CREATE TABLE IF NOT EXISTS knowledge.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  department_code text NOT NULL DEFAULT 'ALL',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS knowledge.articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid REFERENCES knowledge.categories(id),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  summary text,
  audience text NOT NULL DEFAULT 'internal' CHECK(audience IN ('internal','partner','public')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  current_version_id uuid,
  owner_user_id uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS knowledge.article_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id uuid NOT NULL REFERENCES knowledge.articles(id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK(version_number>0),
  body_markdown text NOT NULL,
  change_summary text,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','approved','published','superseded')),
  created_by uuid NOT NULL REFERENCES core.users(id),
  approved_by uuid REFERENCES core.users(id),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(article_id,version_number),
  CHECK(approved_by IS NULL OR approved_by<>created_by)
);
ALTER TABLE knowledge.articles
  DROP CONSTRAINT IF EXISTS fk_knowledge_current_version;
ALTER TABLE knowledge.articles
  ADD CONSTRAINT fk_knowledge_current_version
  FOREIGN KEY(current_version_id) REFERENCES knowledge.article_versions(id);
CREATE TABLE IF NOT EXISTS knowledge.read_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_version_id uuid NOT NULL REFERENCES knowledge.article_versions(id),
  user_id uuid NOT NULL REFERENCES core.users(id),
  due_at timestamptz,
  assigned_by uuid NOT NULL REFERENCES core.users(id),
  status text NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','acknowledged','overdue','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(article_version_id,user_id)
);
CREATE TABLE IF NOT EXISTS knowledge.acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_version_id uuid NOT NULL REFERENCES knowledge.article_versions(id),
  user_id uuid NOT NULL REFERENCES core.users(id),
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'web',
  UNIQUE(article_version_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_knowledge_read_assignments ON knowledge.read_assignments(user_id,status,due_at);

-- Notifications: durable event ledger and delivery attempts. Transport adapters are workers.
CREATE TABLE IF NOT EXISTS notifications.templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  channel text NOT NULL CHECK(channel IN ('in_app','email','webhook')),
  subject_template text,
  body_template text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications.preferences (
  user_id uuid NOT NULL REFERENCES core.users(id),
  channel text NOT NULL CHECK(channel IN ('in_app','email','webhook')),
  event_type text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,channel,event_type)
);
CREATE TABLE IF NOT EXISTS notifications.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES core.tenants(id),
  recipient_user_id uuid NOT NULL REFERENCES core.users(id),
  event_type text NOT NULL,
  template_code text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','sent','partially_failed','failed','read')),
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_notification_inbox ON notifications.events(recipient_user_id,status,created_at DESC);
CREATE TABLE IF NOT EXISTS notifications.deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES notifications.events(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK(channel IN ('in_app','email','webhook')),
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','dead_letter','suppressed')),
  attempts integer NOT NULL DEFAULT 0,
  provider_message_id text,
  error_code text,
  error_summary text,
  next_retry_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id,channel)
);
CREATE INDEX IF NOT EXISTS ix_notification_delivery_queue ON notifications.deliveries(status,next_retry_at,created_at);

-- Extend existing ITSM domain with immutable history and SLA policy; do not duplicate tickets/assets/licenses.
CREATE TABLE IF NOT EXISTS itsm.ticket_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES itsm.tickets(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES core.users(id),
  from_status text,
  to_status text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS itsm.sla_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  priority text NOT NULL CHECK(priority IN ('low','normal','high','critical')),
  response_minutes integer NOT NULL CHECK(response_minutes>0),
  resolution_minutes integer NOT NULL CHECK(resolution_minutes>0),
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS itsm.maintenance_windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  system_code text NOT NULL,
  title text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','in_progress','completed','cancelled')),
  created_by uuid NOT NULL REFERENCES core.users(id),
  CHECK(ends_at>starts_at)
);

-- Indexes and grants.

CREATE UNIQUE INDEX IF NOT EXISTS ux_itsm_active_sla_priority ON itsm.sla_policies(priority) WHERE active=true;
CREATE OR REPLACE FUNCTION itsm.capture_ticket_status_history()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,itsm,core
AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   INSERT INTO itsm.ticket_history(ticket_id,actor_user_id,from_status,to_status,note)
   VALUES(NEW.id,COALESCE(core.current_user_id(),NEW.requester_user_id),NULL,NEW.status,'Chamado criado');
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
   INSERT INTO itsm.ticket_history(ticket_id,actor_user_id,from_status,to_status,note)
   VALUES(NEW.id,COALESCE(core.current_user_id(),NEW.requester_user_id),OLD.status,NEW.status,'Alteração automática de status');
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_itsm_ticket_status_history ON itsm.tickets;
CREATE TRIGGER trg_itsm_ticket_status_history
AFTER INSERT OR UPDATE OF status ON itsm.tickets
FOR EACH ROW EXECUTE FUNCTION itsm.capture_ticket_status_history();

CREATE INDEX IF NOT EXISTS ix_itsm_ticket_history ON itsm.ticket_history(ticket_id,created_at);
CREATE INDEX IF NOT EXISTS ix_itsm_maintenance_windows ON itsm.maintenance_windows(starts_at,ends_at,status);
GRANT USAGE ON SCHEMA integration,bi,knowledge,notifications,itsm TO orbe_app,orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA integration,bi,knowledge,notifications TO orbe_app,orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE,DELETE ON itsm.ticket_history,itsm.sla_policies,itsm.maintenance_windows TO orbe_app,orbe_identity_owner;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA integration,bi,knowledge,notifications TO orbe_app,orbe_identity_owner;

-- These domains are platform-managed. API service additionally checks core.is_platform_admin().
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY[
  'integration.providers'::regclass,'integration.connections'::regclass,'integration.mapping_rules'::regclass,'integration.runs'::regclass,
  'integration.webhook_endpoints'::regclass,'integration.webhook_deliveries'::regclass,
  'bi.metric_definitions'::regclass,'bi.dashboards'::regclass,'bi.report_definitions'::regclass,'bi.report_runs'::regclass,'bi.metric_snapshots'::regclass,
  'knowledge.categories'::regclass,'knowledge.articles'::regclass,'knowledge.article_versions'::regclass,
  'knowledge.read_assignments'::regclass,'knowledge.acknowledgements'::regclass,
  'notifications.templates'::regclass,'notifications.preferences'::regclass,'notifications.events'::regclass,'notifications.deliveries'::regclass,
  'itsm.ticket_history'::regclass,'itsm.sla_policies'::regclass,'itsm.maintenance_windows'::regclass
 ] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS platform_admin_only ON %s',t);
  EXECUTE format('CREATE POLICY platform_admin_only ON %s USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
 END LOOP;
END $$;

-- Partner-facing read policies: inbox rows are visible only to their recipient in the active tenant.
DROP POLICY IF EXISTS tenant_recipient_read ON notifications.events;
CREATE POLICY tenant_recipient_read ON notifications.events
 USING (tenant_id=core.current_tenant_id() AND recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(tenant_id))
 WITH CHECK (tenant_id=core.current_tenant_id() AND recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(tenant_id));
DROP POLICY IF EXISTS tenant_recipient_delivery_read ON notifications.deliveries;
CREATE POLICY tenant_recipient_delivery_read ON notifications.deliveries
 USING (EXISTS(SELECT 1 FROM notifications.events e WHERE e.id=event_id AND e.tenant_id=core.current_tenant_id() AND e.recipient_user_id=core.current_user_id() AND core.has_active_tenant_membership(e.tenant_id)));
DROP POLICY IF EXISTS tenant_preference_self ON notifications.preferences;
CREATE POLICY tenant_preference_self ON notifications.preferences
 USING (user_id=core.current_user_id()) WITH CHECK (user_id=core.current_user_id());

-- Published partner/public articles can be read by authenticated tenant members.
DROP POLICY IF EXISTS published_partner_knowledge ON knowledge.articles;
CREATE POLICY published_partner_knowledge ON knowledge.articles
 FOR SELECT USING (status='published' AND audience IN ('partner','public'));
DROP POLICY IF EXISTS published_partner_knowledge_versions ON knowledge.article_versions;
CREATE POLICY published_partner_knowledge_versions ON knowledge.article_versions
 FOR SELECT USING (status='published' AND EXISTS(SELECT 1 FROM knowledge.articles a WHERE a.id=article_id AND a.status='published' AND a.audience IN ('partner','public')));

INSERT INTO integration.providers(code,name,category,adapter_status) VALUES
 ('webhook.generic','Webhook genérico','webhook','planned'),
 ('accounting.generic','ERP contábil genérico','accounting','planned'),
 ('payroll.generic','Sistema de folha genérico','payroll','planned'),
 ('fiscal.generic','Sistema fiscal genérico','fiscal','planned'),
 ('bank.ofx','Importação OFX/CSV bancário','banking','planned'),
 ('smtp.generic','E-mail SMTP','messaging','planned')
ON CONFLICT(code) DO NOTHING;

INSERT INTO itsm.sla_policies(code,priority,response_minutes,resolution_minutes) VALUES
 ('ITSM-LOW','low',480,2880),('ITSM-NORMAL','normal',240,1440),
 ('ITSM-HIGH','high',60,480),('ITSM-CRITICAL','critical',15,120)
ON CONFLICT(code) DO NOTHING;

INSERT INTO bi.metric_definitions(code,name,description,source_domain) VALUES
 ('ops.open_work_items','Tarefas abertas','Quantidade de tarefas operacionais não concluídas.','operations'),
 ('ops.overdue_work_items','Tarefas atrasadas','Tarefas operacionais com prazo vencido.','operations'),
 ('support.open_tickets','Chamados abertos','Chamados de suporte ainda não encerrados.','support'),
 ('quality.open_nonconformities','Não conformidades abertas','Não conformidades não encerradas.','quality'),
 ('finance.monthly_expenses','Despesas mensais','Total de despesas aprovadas por competência.','company_finance'),
 ('itsm.open_incidents','Incidentes de TI','Incidentes e solicitações de TI não encerrados.','itsm')
ON CONFLICT(code) DO NOTHING;


CREATE OR REPLACE FUNCTION bi.platform_operational_summary()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,bi,ops,support,quality,company_finance,itsm,core
AS $$
DECLARE result jsonb;
BEGIN
 IF NOT core.is_platform_admin() THEN
   RAISE EXCEPTION 'platform administrator required' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_build_object(
   'operations',(SELECT jsonb_build_object('open',count(*) FILTER(WHERE status NOT IN ('completed','cancelled')),'overdue',count(*) FILTER(WHERE due_at<now() AND status NOT IN ('completed','cancelled'))) FROM ops.work_items),
   'support',(SELECT jsonb_build_object('open',count(*) FILTER(WHERE status NOT IN ('resolved','closed','cancelled'))) FROM support.tickets),
   'quality',(SELECT jsonb_build_object('open',count(*) FILTER(WHERE status NOT IN ('closed','accepted_risk'))) FROM quality.nonconformities),
   'finance',(SELECT jsonb_build_object('expenses',COALESCE(sum(amount_cents) FILTER(WHERE entry_type='expense' AND status IN ('approved','paid','overdue') AND competence=to_char(current_date,'YYYY-MM')),0)) FROM company_finance.entries),
   'itsm',(SELECT jsonb_build_object('open',count(*) FILTER(WHERE status NOT IN ('resolved','closed','cancelled'))) FROM itsm.tickets)
 ) INTO result;
 RETURN result;
END $$;
ALTER FUNCTION bi.platform_operational_summary() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION bi.platform_operational_summary() FROM PUBLIC;
GRANT USAGE ON SCHEMA ops,support,quality,company_finance,itsm,core,bi TO orbe_identity_owner;
GRANT SELECT ON ops.work_items,support.tickets,quality.nonconformities,company_finance.entries,itsm.tickets TO orbe_identity_owner;
GRANT EXECUTE ON FUNCTION bi.platform_operational_summary() TO orbe_app,orbe_identity_owner;

COMMIT;
