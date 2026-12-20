-- ORBE ERP 0.13.0 — H completion: coupon duration, refunds, add-on uniqueness and billing observability.
BEGIN;
-- Seed the FORCE RLS catalog and replace the identity-owned function as migration administrator.

INSERT INTO saas.features(code,name,description,meter_unit,is_metered) VALUES
 ('contracts.core','Contratos e catálogo','Gestão de serviços, contratos e precificação',NULL,false),
 ('onboarding.core','Onboarding e migração','Implantação e migração de escritórios parceiros',NULL,false),
 ('workflow.core','Workflow e PCP','Execução, revisão, aprovações e prazos',NULL,false),
 ('notifications.inapp','Notificações internas','Inbox e alertas dentro do ORBE',NULL,false),
 ('services.specialized','Serviços especializados','Consultoria tributária/empresarial, auditoria e perícia',NULL,false),
 ('engine.rules','Motor de regras','Pacotes e versões de regras determinísticas',NULL,false)
ON CONFLICT(code) DO NOTHING;

CREATE OR REPLACE FUNCTION saas.has_feature(p_feature_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,saas,core AS $$
  SELECT CASE
    WHEN core.current_tenant_id() IS NULL OR NOT core.has_active_tenant_membership(core.current_tenant_id()) THEN false
    ELSE EXISTS (
      SELECT 1 FROM saas.subscriptions s
      JOIN saas.plan_features pf ON pf.plan_version_id=s.plan_version_id
      WHERE s.tenant_id=core.current_tenant_id()
        AND ((s.status='active' AND s.current_period_end>now()-interval '24 hours')
          OR (s.status='trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at>now())
          OR (s.status='past_due' AND s.grace_until IS NOT NULL AND s.grace_until>now()))
        AND pf.feature_code=p_feature_code AND pf.enabled=true
    ) OR EXISTS (
      SELECT 1 FROM saas.subscriptions s
      JOIN saas.subscription_addons sa ON sa.tenant_id=s.tenant_id AND sa.subscription_id=s.id AND sa.status='active'
      JOIN saas.addon_features af ON af.addon_version_id=sa.addon_version_id
      WHERE s.tenant_id=core.current_tenant_id()
        AND ((s.status='active' AND s.current_period_end>now()-interval '24 hours')
          OR (s.status='trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at>now())
          OR (s.status='past_due' AND s.grace_until IS NOT NULL AND s.grace_until>now()))
        AND af.feature_code=p_feature_code AND af.enabled=true
    )
  END
$$;
ALTER FUNCTION saas.has_feature(text) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION saas.has_feature(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.has_feature(text) TO orbe_app,orbe_owner,orbe_identity_owner;

ALTER TABLE saas.plan_versions
  ADD COLUMN IF NOT EXISTS late_fee_bps smallint NOT NULL DEFAULT 0 CHECK(late_fee_bps BETWEEN 0 AND 10000),
  ADD COLUMN IF NOT EXISTS late_fee_fixed_cents bigint NOT NULL DEFAULT 0 CHECK(late_fee_fixed_cents >= 0),
  ADD COLUMN IF NOT EXISTS daily_interest_bps smallint NOT NULL DEFAULT 0 CHECK(daily_interest_bps BETWEEN 0 AND 1000);
ALTER TABLE saas.invoices
  ADD COLUMN IF NOT EXISTS late_fee_cents bigint NOT NULL DEFAULT 0 CHECK(late_fee_cents >= 0),
  ADD COLUMN IF NOT EXISTS interest_cents bigint NOT NULL DEFAULT 0 CHECK(interest_cents >= 0),
  ADD COLUMN IF NOT EXISTS late_fee_applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS interest_calculated_through date,
  ADD COLUMN IF NOT EXISTS late_fee_bps smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS late_fee_fixed_cents bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_interest_bps smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grace_days smallint NOT NULL DEFAULT 7;
DO $$ BEGIN
  -- Replace the original principal-only limit. Preserve any unrelated custom checks.
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='saas.invoices'::regclass
             AND conname='invoices_check1' AND pg_get_constraintdef(oid)='CHECK ((paid_cents <= total_cents))') THEN
    ALTER TABLE saas.invoices DROP CONSTRAINT invoices_check1;
  END IF;
  ALTER TABLE saas.invoices ADD CONSTRAINT ck_saas_invoice_paid_limit
    CHECK(paid_cents <= total_cents + late_fee_cents + interest_cents);
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_saas_invoice_late_fee_snapshot') THEN
    ALTER TABLE saas.invoices ADD CONSTRAINT ck_saas_invoice_late_fee_snapshot
      CHECK (late_fee_bps BETWEEN 0 AND 10000 AND late_fee_fixed_cents >= 0 AND daily_interest_bps BETWEEN 0 AND 1000 AND grace_days BETWEEN 0 AND 90);
  END IF;
END $$;
-- Backfill the policy snapshot from the plan version recorded on the invoice's plan line.
-- The table stays exclusively locked until commit. Re-enable the guard before any other DML.
ALTER TABLE saas.invoices DISABLE TRIGGER trg_saas_invoice_guard;
UPDATE saas.invoices i SET
  late_fee_bps=pv.late_fee_bps,
  late_fee_fixed_cents=pv.late_fee_fixed_cents,
  daily_interest_bps=pv.daily_interest_bps,
  grace_days=pv.grace_days
FROM saas.invoice_lines il
JOIN saas.plan_versions pv ON pv.id=(il.metadata->>'planVersionId')::uuid
WHERE il.tenant_id=i.tenant_id AND il.invoice_id=i.id AND il.line_type='plan'
  AND il.metadata ? 'planVersionId'
  AND (il.metadata->>'planVersionId') ~ '^[0-9a-fA-F-]{36}$';
ALTER TABLE saas.invoices ENABLE TRIGGER trg_saas_invoice_guard;

ALTER TABLE saas.promo_codes
  ADD COLUMN IF NOT EXISTS duration_type text NOT NULL DEFAULT 'once',
  ADD COLUMN IF NOT EXISTS duration_months integer;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_saas_promo_duration_type') THEN
    ALTER TABLE saas.promo_codes ADD CONSTRAINT ck_saas_promo_duration_type
      CHECK (duration_type IN ('once','repeating','forever'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_saas_promo_duration_months') THEN
    ALTER TABLE saas.promo_codes ADD CONSTRAINT ck_saas_promo_duration_months
      CHECK ((duration_type='repeating' AND duration_months IS NOT NULL AND duration_months BETWEEN 1 AND 24)
        OR (duration_type IN ('once','forever') AND duration_months IS NULL));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_saas_promo_date_range') THEN
    ALTER TABLE saas.promo_codes ADD CONSTRAINT ck_saas_promo_date_range CHECK (ends_at IS NULL OR ends_at > starts_at);
  END IF;
END $$;

ALTER TABLE saas.promo_redemptions
  ADD COLUMN IF NOT EXISTS invoices_discounted integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_saas_promo_redemptions_invoices_discounted') THEN
    ALTER TABLE saas.promo_redemptions ADD CONSTRAINT ck_saas_promo_redemptions_invoices_discounted CHECK (invoices_discounted >= 0);
  END IF;
END $$;

CREATE TEMP TABLE saas_active_addon_dedup ON COMMIT DROP AS
  SELECT tenant_id,subscription_id,addon_version_id,min(id::text)::uuid keep_id,sum(quantity)::integer total_quantity
    FROM saas.subscription_addons WHERE status='active'
   GROUP BY tenant_id,subscription_id,addon_version_id HAVING count(*)>1;
UPDATE saas.subscription_addons sa SET quantity=d.total_quantity
  FROM saas_active_addon_dedup d WHERE sa.tenant_id=d.tenant_id AND sa.id=d.keep_id;
UPDATE saas.subscription_addons sa SET status='removed'
  FROM saas_active_addon_dedup d WHERE sa.tenant_id=d.tenant_id AND sa.subscription_id=d.subscription_id
    AND sa.addon_version_id=d.addon_version_id AND sa.id<>d.keep_id AND sa.status='active';
CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_subscription_addon_active
  ON saas.subscription_addons(tenant_id,subscription_id,addon_version_id)
  WHERE status='active';

SET ROLE orbe_owner;
CREATE TABLE IF NOT EXISTS saas.payment_refunds (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  payment_attempt_id uuid NOT NULL,
  provider_code text NOT NULL CHECK(provider_code IN ('mercado_pago','manual')),
  provider_refund_id text,
  amount_cents bigint NOT NULL CHECK(amount_cents > 0),
  currency char(3) NOT NULL DEFAULT 'BRL',
  status text NOT NULL DEFAULT 'recorded' CHECK(status IN ('pending','recorded','failed')),
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,payment_attempt_id) REFERENCES saas.payment_attempts(tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_payment_refund_provider
  ON saas.payment_refunds(provider_code,provider_refund_id)
  WHERE provider_refund_id IS NOT NULL;
ALTER TABLE saas.payment_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.payment_refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_payment_refunds_tenant ON saas.payment_refunds FOR ALL
  USING ((tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) OR core.is_platform_admin())
  WITH CHECK ((tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) OR core.is_platform_admin());
GRANT SELECT,INSERT,UPDATE ON saas.payment_refunds TO orbe_app;

CREATE TABLE IF NOT EXISTS saas.billing_cycle_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','succeeded','failed')),
  subscriptions_processed integer NOT NULL DEFAULT 0,
  invoices_created integer NOT NULL DEFAULT 0,
  subscriptions_canceled integer NOT NULL DEFAULT 0,
  plan_changes_applied integer NOT NULL DEFAULT 0,
  invoices_overdue integer NOT NULL DEFAULT 0,
  subscriptions_paused integer NOT NULL DEFAULT 0,
  error_summary text,
  triggered_by uuid REFERENCES core.users(id)
);
ALTER TABLE saas.billing_cycle_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.billing_cycle_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_billing_cycle_runs_admin ON saas.billing_cycle_runs FOR ALL
  USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
GRANT SELECT,INSERT,UPDATE ON saas.billing_cycle_runs TO orbe_app;

GRANT USAGE ON SCHEMA saas TO orbe_identity_owner;
GRANT SELECT ON saas.plan_versions,saas.subscriptions,saas.plan_features,saas.subscription_addons,saas.addon_features,saas.features TO orbe_identity_owner;

CREATE INDEX IF NOT EXISTS ix_saas_invoices_period ON saas.invoices(tenant_id,subscription_id,period_start,period_end);
CREATE INDEX IF NOT EXISTS ix_saas_webhook_events_retry ON saas.webhook_events(provider_code,status,received_at);

COMMIT;
