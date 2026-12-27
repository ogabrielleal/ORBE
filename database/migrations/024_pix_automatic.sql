BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE saas.pix_mandates (
  contract text PRIMARY KEY REFERENCES saas.pix_orders(txid),
  rec_id text UNIQUE CHECK(rec_id ~ '^RN[0-9]{16}[a-zA-Z0-9]{11}$'),
  tenant_id uuid,
  subscription_id uuid,
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES saas.subscriptions(tenant_id,id),
  CHECK ((tenant_id IS NULL)=(subscription_id IS NULL)),
  requested_at timestamptz NOT NULL DEFAULT now(),
  first_due date NOT NULL,
  state text NOT NULL DEFAULT 'creating' CHECK(state IN ('creating','pending','approved','canceling','canceled','review')),
  approved_at timestamptz,
  cancel_requested_at timestamptz,
  canceled_at timestamptz,
  next_sync timestamptz NOT NULL DEFAULT now()+interval '2 minutes',
  UNIQUE(tenant_id,subscription_id)
);
CREATE TABLE saas.pix_renewals (
  txid text PRIMARY KEY DEFAULT replace(gen_random_uuid()::text,'-',''),
  contract text NOT NULL REFERENCES saas.pix_mandates(contract),
  tenant_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  FOREIGN KEY(tenant_id,invoice_id) REFERENCES saas.invoices(tenant_id,id),
  UNIQUE(tenant_id,invoice_id),
  due_date date NOT NULL,
  amount_cents integer NOT NULL CHECK(amount_cents>0),
  state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','scheduled','paid','canceled','review')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cycle integer NOT NULL CHECK(cycle>=0),
  UNIQUE(contract,cycle),
  UNIQUE(contract,due_date)
);
CREATE INDEX pix_mandates_pending ON saas.pix_mandates(next_sync) WHERE state<>'canceled';
ALTER TABLE saas.pix_mandates ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.pix_mandates FORCE ROW LEVEL SECURITY;
ALTER TABLE saas.pix_renewals ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.pix_renewals FORCE ROW LEVEL SECURITY;
CREATE POLICY mandate_admin ON saas.pix_mandates TO orbe_app USING(core.is_platform_admin()) WITH CHECK(core.is_platform_admin());
CREATE POLICY renewal_admin ON saas.pix_renewals TO orbe_app USING(core.is_platform_admin()) WITH CHECK(core.is_platform_admin());
CREATE POLICY mandate_status ON saas.pix_mandates FOR SELECT TO orbe_app
  USING(tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY renewal_status ON saas.pix_renewals FOR SELECT TO orbe_app
  USING(tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY mandate_stop ON saas.pix_mandates FOR UPDATE TO orbe_app
  USING(tenant_id=core.current_tenant_id() AND core.has_tenant_permission(tenant_id,'billing.manage'))
  WITH CHECK(tenant_id=core.current_tenant_id() AND state='canceling' AND cancel_requested_at IS NOT NULL);
GRANT SELECT,INSERT,UPDATE ON saas.pix_mandates,saas.pix_renewals TO orbe_app;
-- A subscription cancellation must stop future issuance in the same transaction.
CREATE FUNCTION saas.stop_subscription_pix() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE saas.pix_mandates SET state='canceling',cancel_requested_at=now(),next_sync=now()
    WHERE subscription_id=NEW.id AND tenant_id=NEW.tenant_id AND state IN ('pending','approved','review');
  RETURN NEW;
END $$;
CREATE TRIGGER stop_subscription_pix AFTER UPDATE OF cancel_at_period_end,status,plan_version_id ON saas.subscriptions
  FOR EACH ROW WHEN (NEW.provider_code='inter_pix' AND
    (NEW.cancel_at_period_end OR NEW.status IN ('paused','canceled') OR NEW.plan_version_id<>OLD.plan_version_id))
  EXECUTE FUNCTION saas.stop_subscription_pix();
COMMIT;
