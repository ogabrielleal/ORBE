-- ORBE ERP 0.12.0 — SaaS plans, subscriptions, billing, metering and monetization.
-- Execute through the normal migration runner as the migration administrator.
BEGIN;
CREATE SCHEMA IF NOT EXISTS saas AUTHORIZATION orbe_owner;
SET ROLE orbe_owner;

CREATE SEQUENCE IF NOT EXISTS saas.invoice_number_seq START WITH 1 INCREMENT BY 1;



CREATE TABLE IF NOT EXISTS saas.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,59}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  is_public boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS saas.plan_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES saas.plans(id),
  version integer NOT NULL CHECK (version > 0),
  billing_interval text NOT NULL CHECK (billing_interval IN ('month','year')),
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK (currency ~ '^[A-Z]{3}$'),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  trial_days integer NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 90),
  grace_days integer NOT NULL DEFAULT 7 CHECK (grace_days BETWEEN 0 AND 30),
  tax_rate_bps integer NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  max_users integer NOT NULL DEFAULT 10 CHECK (max_users > 0),
  max_client_accounts integer NOT NULL DEFAULT 100 CHECK (max_client_accounts > 0),
  max_establishments integer NOT NULL DEFAULT 300 CHECK (max_establishments > 0),
  max_storage_bytes bigint NOT NULL DEFAULT 10737418240 CHECK (max_storage_bytes > 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','retired')),
  effective_at timestamptz,
  published_at timestamptz,
  created_by uuid REFERENCES core.users(id),
  published_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(plan_id,version)
);
CREATE INDEX IF NOT EXISTS ix_saas_plan_versions_status ON saas.plan_versions(plan_id,status,effective_at);

CREATE TABLE IF NOT EXISTS saas.features (
  code text PRIMARY KEY CHECK (code ~ '^[a-z0-9][a-z0-9._-]{1,99}$'),
  name text NOT NULL,
  description text NOT NULL,
  meter_unit text,
  is_metered boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO saas.features(code,name,description,meter_unit,is_metered) VALUES
 ('portal.access','Portal do parceiro','Acesso ao portal do escritório parceiro',NULL,false),
 ('documents.storage','GED e armazenamento','Armazenamento e gestão documental',NULL,false),
 ('department.fiscal','Departamento Fiscal','Recursos de produção fiscal',NULL,false),
 ('department.accounting','Departamento Contábil','Recursos de produção contábil',NULL,false),
 ('department.payroll','Departamento Pessoal','Recursos de folha e rotinas trabalhistas',NULL,false),
 ('department.corporate','Societário e Legalização','Abertura, alteração e legalização empresarial',NULL,false),
 ('bpo.finance','BPO Financeiro','Contas a pagar, receber e conciliação',NULL,false),
 ('services.irpf','IRPF','Preparação e gestão de declarações IRPF',NULL,false),
 ('services.consulting','Consultoria','Consultoria tributária e empresarial',NULL,false),
 ('services.audit','Auditoria','Projetos de auditoria e revisão especializada',NULL,false),
 ('services.pericia','Perícia Contábil','Projetos periciais e laudos',NULL,false),
 ('crm.access','CRM B2B','Gestão comercial e pipeline',NULL,false),
 ('partner.success','Partner Success','Atendimento e relacionamento B2B',NULL,false),
 ('quality.controls','Qualidade e Compliance','Revisões, checklists e não conformidades',NULL,false),
 ('finance.internal','Financeiro ORBE','Faturamento e gestão financeira interna',NULL,false),
 ('hr.internal','RH interno','Gestão de pessoas da ORBE',NULL,false),
 ('it.assets','TI e ativos','Gestão de chamados e ativos de TI',NULL,false),
 ('integrations.api','Hub de integrações','Conectores, APIs e webhooks',NULL,false),
 ('bi.advanced','BI avançado','Indicadores e relatórios gerenciais',NULL,false),
 ('knowledge.base','Base de conhecimento','POPs, manuais e treinamentos',NULL,false),
 ('notifications.email','Notificações por e-mail','Cota de e-mails transacionais','email',true),
 ('notifications.whatsapp','Notificações WhatsApp','Cota de mensagens WhatsApp','message',true),
 ('ai.tokens','Consumo de IA','Tokens processados por recursos de IA','token',true),
 ('api.calls','Chamadas de API','Chamadas externas e internas faturáveis','call',true),
 ('storage.bytes','Armazenamento','Bytes de documentos armazenados','byte',true),
 ('documents.processed','Documentos processados','Quantidade de documentos processados','document',true)
ON CONFLICT(code) DO NOTHING;


CREATE TABLE IF NOT EXISTS saas.plan_features (
  plan_version_id uuid NOT NULL REFERENCES saas.plan_versions(id),
  feature_code text NOT NULL REFERENCES saas.features(code),
  enabled boolean NOT NULL DEFAULT true,
  included_quantity numeric(20,4),
  overage_unit_amount_cents bigint CHECK (overage_unit_amount_cents IS NULL OR overage_unit_amount_cents >= 0),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(plan_version_id,feature_code),
  CHECK (included_quantity IS NULL OR included_quantity >= 0)
);

CREATE TABLE IF NOT EXISTS saas.addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,59}$'),
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS saas.addon_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  addon_id uuid NOT NULL REFERENCES saas.addons(id),
  version integer NOT NULL CHECK(version > 0),
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency ~ '^[A-Z]{3}$'),
  amount_cents bigint NOT NULL CHECK(amount_cents >= 0),
  billing_interval text NOT NULL CHECK(billing_interval IN ('month','year')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','retired')),
  created_by uuid REFERENCES core.users(id),
  published_by uuid REFERENCES core.users(id),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(addon_id,version)
);
CREATE TABLE IF NOT EXISTS saas.addon_features (
  addon_version_id uuid NOT NULL REFERENCES saas.addon_versions(id),
  feature_code text NOT NULL REFERENCES saas.features(code),
  enabled boolean NOT NULL DEFAULT true,
  included_quantity numeric(20,4),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(addon_version_id,feature_code),
  CHECK(included_quantity IS NULL OR included_quantity >= 0)
);
CREATE TABLE IF NOT EXISTS saas.plan_addons (
  plan_version_id uuid NOT NULL REFERENCES saas.plan_versions(id),
  addon_id uuid NOT NULL REFERENCES saas.addons(id),
  PRIMARY KEY(plan_version_id,addon_id)
);

CREATE TABLE IF NOT EXISTS saas.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code = upper(code) AND code ~ '^[A-Z0-9_-]{3,40}$'),
  discount_type text NOT NULL CHECK (discount_type IN ('percent','fixed')),
  discount_value bigint NOT NULL CHECK (discount_value > 0),
  currency char(3) NOT NULL DEFAULT 'BRL',
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  max_redemptions integer CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  redemptions_count integer NOT NULL DEFAULT 0 CHECK (redemptions_count >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','expired')),
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((discount_type='percent' AND discount_value<=10000) OR discount_type='fixed')
);

CREATE TABLE IF NOT EXISTS saas.subscriptions (
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  plan_version_id uuid NOT NULL REFERENCES saas.plan_versions(id),
  status text NOT NULL CHECK(status IN ('trialing','active','past_due','paused','canceled','incomplete')),
  provider_code text NOT NULL DEFAULT 'manual' CHECK(provider_code IN ('manual','mercado_pago')),
  external_customer_ref text,
  current_period_start timestamptz NOT NULL,
  current_period_end timestamptz NOT NULL,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  grace_until timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  scheduled_plan_version_id uuid REFERENCES saas.plan_versions(id),
  scheduled_change_at timestamptz,
  promo_code_id uuid REFERENCES saas.promo_codes(id),
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  CHECK(current_period_end > current_period_start),
  CHECK((trial_started_at IS NULL AND trial_ends_at IS NULL) OR (trial_started_at IS NOT NULL AND trial_ends_at > trial_started_at))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_one_current_subscription ON saas.subscriptions(tenant_id)
  WHERE status IN ('trialing','active','past_due','paused','incomplete');
CREATE INDEX IF NOT EXISTS ix_saas_subscriptions_status_end ON saas.subscriptions(status,current_period_end);

CREATE TABLE IF NOT EXISTS saas.subscription_addons (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  addon_version_id uuid NOT NULL REFERENCES saas.addon_versions(id),
  quantity integer NOT NULL DEFAULT 1 CHECK(quantity BETWEEN 1 AND 10000),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','scheduled_removal','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES saas.subscriptions(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS saas.subscription_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  actor_user_id uuid REFERENCES core.users(id),
  event_code text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES saas.subscriptions(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS saas.invoices (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  invoice_number text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('draft','open','paid','overdue','void','uncollectible')),
  currency char(3) NOT NULL DEFAULT 'BRL',
  subtotal_cents bigint NOT NULL DEFAULT 0 CHECK(subtotal_cents >= 0),
  discount_cents bigint NOT NULL DEFAULT 0 CHECK(discount_cents >= 0),
  tax_cents bigint NOT NULL DEFAULT 0 CHECK(tax_cents >= 0),
  total_cents bigint NOT NULL DEFAULT 0 CHECK(total_cents >= 0),
  paid_cents bigint NOT NULL DEFAULT 0 CHECK(paid_cents >= 0),
  issue_date date NOT NULL DEFAULT current_date,
  due_date date NOT NULL,
  paid_at timestamptz,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,invoice_number),
  UNIQUE(tenant_id,subscription_id,period_start),
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES saas.subscriptions(tenant_id,id),
  CHECK(period_end > period_start),
  CHECK(paid_cents <= total_cents)
);
CREATE INDEX IF NOT EXISTS ix_saas_invoices_due ON saas.invoices(tenant_id,status,due_date);
CREATE TABLE IF NOT EXISTS saas.invoice_lines (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  line_type text NOT NULL CHECK(line_type IN ('plan','addon','usage','discount','tax','adjustment')),
  description text NOT NULL,
  metric_code text,
  quantity numeric(20,4) NOT NULL DEFAULT 1 CHECK(quantity >= 0),
  unit_amount_cents bigint NOT NULL DEFAULT 0,
  amount_cents bigint NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,invoice_id) REFERENCES saas.invoices(tenant_id,id) ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION saas.guard_invoice_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['status','paid_cents','paid_at','voided_at','updated_at','late_fee_cents','interest_cents','late_fee_applied_at','interest_calculated_through']) IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['status','paid_cents','paid_at','voided_at','updated_at','late_fee_cents','interest_cents','late_fee_applied_at','interest_calculated_through']) THEN
    RAISE EXCEPTION 'invoice commercial snapshot is immutable' USING ERRCODE='55000';
  END IF;
  IF OLD.status='paid' AND NEW.status<>'paid' THEN RAISE EXCEPTION 'paid invoice cannot be reopened' USING ERRCODE='55000'; END IF;
  IF OLD.status='void' AND NEW.status<>'void' THEN RAISE EXCEPTION 'void invoice is terminal' USING ERRCODE='55000'; END IF;
  IF OLD.status='open' AND NEW.status NOT IN ('open','overdue','paid','void') THEN RAISE EXCEPTION 'invalid invoice status transition' USING ERRCODE='55000'; END IF;
  IF OLD.status='overdue' AND NEW.status NOT IN ('overdue','paid','void') THEN RAISE EXCEPTION 'invalid invoice status transition' USING ERRCODE='55000'; END IF;
  IF NEW.paid_cents<OLD.paid_cents OR NEW.paid_cents>NEW.total_cents+NEW.late_fee_cents+NEW.interest_cents THEN RAISE EXCEPTION 'invalid paid amount transition' USING ERRCODE='23514'; END IF;
  IF NEW.late_fee_cents<OLD.late_fee_cents OR NEW.interest_cents<OLD.interest_cents THEN RAISE EXCEPTION 'late fee and interest cannot decrease' USING ERRCODE='23514'; END IF;
  IF NEW.status='paid' AND NEW.paid_cents<>NEW.total_cents+NEW.late_fee_cents+NEW.interest_cents THEN RAISE EXCEPTION 'paid invoice must be fully settled' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_saas_invoice_guard BEFORE UPDATE ON saas.invoices FOR EACH ROW EXECUTE FUNCTION saas.guard_invoice_update();

CREATE OR REPLACE FUNCTION saas.guard_payment_attempt_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['status','provider_payment_id','provider_preference_id','checkout_url','failure_code','safe_metadata','updated_at']) IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['status','provider_payment_id','provider_preference_id','checkout_url','failure_code','safe_metadata','updated_at']) THEN
    RAISE EXCEPTION 'payment attempt identity and amount are immutable' USING ERRCODE='55000';
  END IF;
  IF (OLD.status='approved' AND NEW.status NOT IN ('approved','refunded')) OR (OLD.status IN ('rejected','cancelled','refunded') AND NEW.status<>OLD.status) THEN
    RAISE EXCEPTION 'terminal payment attempt cannot be reopened' USING ERRCODE='55000';
  END IF;
  IF OLD.provider_payment_id IS NOT NULL AND NEW.provider_payment_id IS DISTINCT FROM OLD.provider_payment_id THEN
    RAISE EXCEPTION 'provider payment id is immutable once assigned' USING ERRCODE='55000';
  END IF;
  IF OLD.provider_preference_id IS NOT NULL AND NEW.provider_preference_id IS DISTINCT FROM OLD.provider_preference_id THEN
    RAISE EXCEPTION 'provider preference id is immutable once assigned' USING ERRCODE='55000';
  END IF;
  IF OLD.checkout_url IS NOT NULL AND NEW.checkout_url IS DISTINCT FROM OLD.checkout_url THEN
    RAISE EXCEPTION 'checkout URL is immutable once assigned' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION saas.guard_usage_event_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-'billed_invoice_id') IS DISTINCT FROM (to_jsonb(OLD)-'billed_invoice_id') THEN
    RAISE EXCEPTION 'usage event is immutable except invoice association' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION saas.prevent_invoice_line_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'invoice lines are immutable; issue an adjustment document instead' USING ERRCODE='55000';
END $$;
CREATE TRIGGER trg_saas_invoice_lines_immutable BEFORE UPDATE OR DELETE ON saas.invoice_lines
FOR EACH ROW EXECUTE FUNCTION saas.prevent_invoice_line_mutation();

CREATE TABLE IF NOT EXISTS saas.invoice_tax_documents (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  document_type text NOT NULL DEFAULT 'NFS_E' CHECK(document_type IN ('NFS_E')),
  provider_code text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','submitted','issued','rejected','canceled')),
  document_number text,
  verification_code text,
  external_reference text,
  issued_at timestamptz,
  xml_storage_key text,
  pdf_storage_key text,
  rejection_reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,invoice_id),
  FOREIGN KEY(tenant_id,invoice_id) REFERENCES saas.invoices(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS saas.payment_attempts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  provider_code text NOT NULL CHECK(provider_code IN ('manual','mercado_pago')),
  payment_method_type text NOT NULL DEFAULT 'checkout' CHECK(payment_method_type IN ('checkout','pix','boleto','card','manual')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled','refunded','expired')),
  amount_cents bigint NOT NULL CHECK(amount_cents > 0),
  currency char(3) NOT NULL DEFAULT 'BRL',
  provider_payment_id text,
  provider_preference_id text,
  checkout_url text,
  idempotency_key text NOT NULL,
  failure_code text,
  safe_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,idempotency_key),
  FOREIGN KEY(tenant_id,invoice_id) REFERENCES saas.invoices(tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_provider_payment ON saas.payment_attempts(provider_code,provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS saas.payment_methods (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_code text NOT NULL CHECK(provider_code IN ('manual','mercado_pago')),
  provider_method_ref text NOT NULL,
  provider_method_ref_hash char(64) NOT NULL,
  method_type text NOT NULL CHECK(method_type IN ('pix','boleto','card','account')),
  brand text,
  last4 char(4),
  expires_month smallint CHECK(expires_month BETWEEN 1 AND 12),
  expires_year smallint,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','expired','revoked')),
  safe_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,provider_code,provider_method_ref)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_payment_method_hash ON saas.payment_methods(tenant_id,provider_code,provider_method_ref_hash);
CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_default_payment_method ON saas.payment_methods(tenant_id) WHERE is_default=true AND status='active';

CREATE TABLE IF NOT EXISTS saas.usage_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL,
  feature_code text NOT NULL REFERENCES saas.features(code),
  quantity numeric(20,4) NOT NULL CHECK(quantity > 0),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source_code text NOT NULL DEFAULT 'api',
  idempotency_key text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  billed_invoice_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,idempotency_key),
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES saas.subscriptions(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS ix_saas_usage_period ON saas.usage_events(tenant_id,feature_code,occurred_at);

ALTER TABLE saas.usage_events ADD COLUMN IF NOT EXISTS billed_invoice_id uuid;
CREATE TRIGGER trg_saas_payment_attempt_guard BEFORE UPDATE ON saas.payment_attempts FOR EACH ROW EXECUTE FUNCTION saas.guard_payment_attempt_update();
CREATE TRIGGER trg_saas_usage_event_guard BEFORE UPDATE ON saas.usage_events FOR EACH ROW EXECUTE FUNCTION saas.guard_usage_event_update();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_saas_usage_invoice') THEN
    ALTER TABLE saas.usage_events ADD CONSTRAINT fk_saas_usage_invoice FOREIGN KEY(tenant_id,billed_invoice_id) REFERENCES saas.invoices(tenant_id,id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ix_saas_usage_unbilled ON saas.usage_events(tenant_id,occurred_at) WHERE billed_invoice_id IS NULL;

CREATE TABLE IF NOT EXISTS saas.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_code text NOT NULL,
  provider_event_id text NOT NULL,
  payload_hash char(64) NOT NULL,
  signature_valid boolean NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','processed','ignored','failed')),
  sanitized_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processing_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE(provider_code,provider_event_id)
);

CREATE TABLE IF NOT EXISTS saas.platform_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES core.users(id),
  event_code text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE saas.platform_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.platform_events FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_platform_events_admin ON saas.platform_events FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());

CREATE TABLE IF NOT EXISTS saas.promo_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id uuid NOT NULL REFERENCES saas.promo_codes(id),
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  subscription_id uuid NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(promo_code_id,tenant_id),
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES saas.subscriptions(tenant_id,id)
);

-- A published price book is immutable. Changes require a new version.
CREATE OR REPLACE FUNCTION saas.guard_published_plan_version()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('published','retired') AND (to_jsonb(NEW)-'status' IS DISTINCT FROM to_jsonb(OLD)-'status') THEN
    RAISE EXCEPTION 'published plan versions are immutable; create a new version' USING ERRCODE='55000';
  END IF;
  IF OLD.status IN ('published','retired') AND NEW.status NOT IN ('published','retired') THEN
    RAISE EXCEPTION 'published plan version cannot return to draft' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_saas_plan_version_immutable BEFORE UPDATE ON saas.plan_versions
FOR EACH ROW EXECUTE FUNCTION saas.guard_published_plan_version();
CREATE OR REPLACE FUNCTION saas.guard_published_addon_version()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('published','retired') AND (to_jsonb(NEW)-'status' IS DISTINCT FROM to_jsonb(OLD)-'status') THEN
    RAISE EXCEPTION 'published add-on versions are immutable; create a new version' USING ERRCODE='55000';
  END IF;
  IF OLD.status IN ('published','retired') AND NEW.status NOT IN ('published','retired') THEN
    RAISE EXCEPTION 'published add-on version cannot return to draft' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_saas_addon_version_immutable BEFORE UPDATE ON saas.addon_versions
FOR EACH ROW EXECUTE FUNCTION saas.guard_published_addon_version();

CREATE OR REPLACE FUNCTION saas.guard_published_children() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text; v_id uuid;
BEGIN
  IF TG_TABLE_NAME='addon_features' THEN
    IF TG_OP='DELETE' THEN v_id := OLD.addon_version_id; ELSE v_id := NEW.addon_version_id; END IF;
    SELECT status INTO v_status FROM saas.addon_versions WHERE id=v_id;
  ELSE
    IF TG_OP='DELETE' THEN v_id := OLD.plan_version_id; ELSE v_id := NEW.plan_version_id; END IF;
    SELECT status INTO v_status FROM saas.plan_versions WHERE id=v_id;
  END IF;
  IF v_status IN ('published','retired') THEN RAISE EXCEPTION 'published price-book children are immutable; create a new version' USING ERRCODE='55000'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_saas_plan_features_immutable BEFORE INSERT OR UPDATE OR DELETE ON saas.plan_features FOR EACH ROW EXECUTE FUNCTION saas.guard_published_children();
CREATE TRIGGER trg_saas_addon_features_immutable BEFORE INSERT OR UPDATE OR DELETE ON saas.addon_features FOR EACH ROW EXECUTE FUNCTION saas.guard_published_children();
CREATE TRIGGER trg_saas_plan_addons_immutable BEFORE INSERT OR UPDATE OR DELETE ON saas.plan_addons FOR EACH ROW EXECUTE FUNCTION saas.guard_published_children();

-- Feature check is always tied to the signed request tenant context and an active membership.
CREATE OR REPLACE FUNCTION saas.has_feature(p_feature_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,saas,core AS $$
  SELECT CASE WHEN core.current_tenant_id() IS NULL OR NOT core.has_active_tenant_membership(core.current_tenant_id()) THEN false ELSE EXISTS (
    SELECT 1 FROM saas.subscriptions s
    JOIN saas.plan_features pf ON pf.plan_version_id=s.plan_version_id
    WHERE s.tenant_id=core.current_tenant_id()
      AND s.status IN ('trialing','active','past_due')
      AND (s.status<>'past_due' OR s.grace_until IS NULL OR s.grace_until>now())
      AND (s.status<>'trialing' OR s.trial_ends_at IS NULL OR s.trial_ends_at>now())
      AND s.current_period_end>now()
      AND pf.feature_code=p_feature_code AND pf.enabled=true
  ) OR EXISTS (
    SELECT 1 FROM saas.subscriptions s
    JOIN saas.subscription_addons sa ON sa.tenant_id=s.tenant_id AND sa.subscription_id=s.id AND sa.status='active'
    JOIN saas.addon_features af ON af.addon_version_id=sa.addon_version_id
    WHERE s.tenant_id=core.current_tenant_id() AND s.status IN ('trialing','active','past_due')
      AND (s.status<>'past_due' OR s.grace_until IS NULL OR s.grace_until>now())
      AND af.feature_code=p_feature_code AND af.enabled=true
  ) END
$$;
-- Only the migration administrator may transfer ownership between the isolated roles.
RESET ROLE;
ALTER FUNCTION saas.has_feature(text) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION saas.has_feature(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.has_feature(text) TO orbe_app,orbe_owner,orbe_identity_owner;

CREATE OR REPLACE FUNCTION saas.apply_subscription_limits(p_tenant_id uuid,p_plan_version_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,saas,core AS $$
DECLARE v record;
BEGIN
  IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform administrator required' USING ERRCODE='42501'; END IF;
  SELECT max_users,max_client_accounts,max_establishments,max_storage_bytes INTO v
    FROM saas.plan_versions WHERE id=p_plan_version_id AND status='published';
  IF NOT FOUND THEN RAISE EXCEPTION 'published plan version not found' USING ERRCODE='22023'; END IF;
  INSERT INTO core.tenant_limits(tenant_id,max_users,max_client_accounts,max_establishments,max_storage_bytes)
    VALUES(p_tenant_id,v.max_users,v.max_client_accounts,v.max_establishments,v.max_storage_bytes)
    ON CONFLICT(tenant_id) DO UPDATE SET max_users=EXCLUDED.max_users,max_client_accounts=EXCLUDED.max_client_accounts,
      max_establishments=EXCLUDED.max_establishments,max_storage_bytes=EXCLUDED.max_storage_bytes,updated_at=now();
END $$;
ALTER FUNCTION saas.apply_subscription_limits(uuid,uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION saas.apply_subscription_limits(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.apply_subscription_limits(uuid,uuid) TO orbe_app,orbe_owner,orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE ON core.tenant_limits TO orbe_identity_owner;
SET ROLE orbe_owner;

-- RLS: public catalog reads only published/active rows; all mutations remain platform-admin only.
ALTER TABLE saas.plans ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.plans FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_plans_read ON saas.plans FOR SELECT USING (status='active' OR core.is_platform_admin());
CREATE POLICY saas_plans_admin ON saas.plans FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.plan_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.plan_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_plan_versions_read ON saas.plan_versions FOR SELECT USING (status='published' OR core.is_platform_admin());
CREATE POLICY saas_plan_versions_admin ON saas.plan_versions FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.features ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.features FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_features_read ON saas.features FOR SELECT USING (true);
CREATE POLICY saas_features_admin ON saas.features FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.plan_features ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.plan_features FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_plan_features_read ON saas.plan_features FOR SELECT USING (EXISTS(SELECT 1 FROM saas.plan_versions v WHERE v.id=plan_version_id AND v.status='published') OR core.is_platform_admin());
CREATE POLICY saas_plan_features_admin ON saas.plan_features FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.addons ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.addons FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_addons_read ON saas.addons FOR SELECT USING (status='active' OR core.is_platform_admin());
CREATE POLICY saas_addons_admin ON saas.addons FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.addon_versions ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.addon_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_addon_versions_read ON saas.addon_versions FOR SELECT USING (status='published' OR core.is_platform_admin());
CREATE POLICY saas_addon_versions_admin ON saas.addon_versions FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.addon_features ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.addon_features FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_addon_features_read ON saas.addon_features FOR SELECT USING (EXISTS(SELECT 1 FROM saas.addon_versions v WHERE v.id=addon_version_id AND v.status='published') OR core.is_platform_admin());
CREATE POLICY saas_addon_features_admin ON saas.addon_features FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.plan_addons ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.plan_addons FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_plan_addons_read ON saas.plan_addons FOR SELECT USING (EXISTS(SELECT 1 FROM saas.plan_versions v WHERE v.id=plan_version_id AND v.status='published') OR core.is_platform_admin());
CREATE POLICY saas_plan_addons_admin ON saas.plan_addons FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.promo_codes ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.promo_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_promo_admin ON saas.promo_codes FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['subscriptions','subscription_addons','subscription_events','invoices','invoice_lines','invoice_tax_documents','payment_attempts','payment_methods','usage_events'] LOOP
    EXECUTE format('ALTER TABLE saas.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE saas.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I ON saas.%I USING ((tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) OR core.is_platform_admin()) WITH CHECK ((tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) OR core.is_platform_admin())', 'saas_tenant_'||t, t);
  END LOOP;
END $$;
ALTER TABLE saas.webhook_events ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.webhook_events FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_webhook_admin ON saas.webhook_events FOR ALL USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
ALTER TABLE saas.promo_redemptions ENABLE ROW LEVEL SECURITY; ALTER TABLE saas.promo_redemptions FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_promo_redemption_tenant ON saas.promo_redemptions FOR ALL USING ((tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) OR core.is_platform_admin()) WITH CHECK ((tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) OR core.is_platform_admin());

GRANT USAGE ON SCHEMA saas TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON saas.plans,saas.plan_versions,saas.features,saas.plan_features,saas.addons,saas.addon_versions,saas.addon_features,saas.plan_addons,saas.promo_codes TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON saas.subscriptions,saas.subscription_addons,saas.subscription_events,saas.invoices,saas.invoice_lines,saas.invoice_tax_documents,saas.payment_attempts,saas.payment_methods,saas.usage_events,saas.promo_redemptions,saas.webhook_events,saas.platform_events TO orbe_app;
GRANT USAGE,SELECT ON SEQUENCE saas.invoice_number_seq TO orbe_app;

-- The catalog is now FORCE RLS. Seed as migration administrator, never as a runtime role.
RESET ROLE;
INSERT INTO saas.features(code,name,description,meter_unit,is_metered) VALUES
 ('portal.access','Portal do parceiro','Acesso ao portal de solicitações e entregas',NULL,false),
 ('department.fiscal','Departamento Fiscal','Operações e motores fiscais',NULL,false),
 ('department.accounting','Departamento Contábil','Operações e motores contábeis',NULL,false),
 ('department.payroll','Departamento Pessoal','Folha e rotinas trabalhistas',NULL,false),
 ('department.corporate','Societário','Legalização e processos societários',NULL,false),
 ('bpo.finance','BPO Financeiro','Processamento financeiro terceirizado',NULL,false),
 ('services.irpf','IRPF','Preparação e revisão de declarações',NULL,false),
 ('services.consulting','Consultoria','Projetos de consultoria tributária e empresarial',NULL,false),
 ('services.audit','Auditoria e perícia','Projetos especializados de auditoria e perícia',NULL,false),
 ('documents.storage','Armazenamento documental','Volume de armazenamento documental','byte',true),
 ('documents.monthly','Documentos processados','Quantidade mensal de documentos','document',true),
 ('users.seat','Usuários adicionais','Assentos de usuário','user',true),
 ('portfolio.cnpj','CNPJs ativos','Estabelecimentos/CNPJs ativos','cnpj',true),
 ('ai.tokens','Consumo de inteligência artificial','Tokens de IA consumidos','token',true),
 ('api.calls','Chamadas de API','Chamadas de API consumidas','call',true)
ON CONFLICT(code) DO NOTHING;

INSERT INTO core.permissions(code,description) VALUES
 ('saas.read','Consultar planos, assinaturas e indicadores SaaS'),
 ('saas.manage','Administrar planos, preços, assinaturas e cobranças SaaS'),
 ('billing.manage','Gerenciar informações de cobrança do escritório parceiro'),
 ('billing.portal','Acessar portal de autoatendimento de cobrança'),
 ('billing.usage.write','Registrar consumo medido de funcionalidades')
ON CONFLICT(code) DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-admin' AND p.code IN ('billing.manage','billing.portal','billing.usage.write','billing.read')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-operator' AND p.code IN ('billing.read','billing.portal')
ON CONFLICT DO NOTHING;

COMMIT;
