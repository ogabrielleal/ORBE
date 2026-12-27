BEGIN;
SET LOCAL lock_timeout = '5s';

-- Allow Inter as an additional provider without changing any existing subscription.
ALTER TABLE saas.subscriptions DROP CONSTRAINT subscriptions_provider_code_check,
  ADD CONSTRAINT subscriptions_provider_code_check CHECK (provider_code IN ('manual','mercado_pago','inter_pix'));
ALTER TABLE saas.payment_attempts DROP CONSTRAINT payment_attempts_provider_code_check,
  ADD CONSTRAINT payment_attempts_provider_code_check CHECK (provider_code IN ('manual','mercado_pago','inter_pix'));

-- A prospective office is not a tenant until bank settlement.
CREATE TABLE saas.pix_orders (
  txid text PRIMARY KEY CHECK (txid ~ '^[a-zA-Z0-9]{26,35}$'),
  environment text NOT NULL CHECK (environment IN ('production','sandbox')),
  owner_id uuid NOT NULL REFERENCES core.users(id),
  legal_name text NOT NULL,
  cnpj text NOT NULL CHECK (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  plan_version_id uuid NOT NULL REFERENCES saas.plan_versions(id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','simulated','expired','review')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
  next_check timestamptz NOT NULL DEFAULT now() + interval '15 seconds',
  pix_code text,
  end_to_end text,
  tenant_id uuid REFERENCES core.tenants(id),
  paid_at timestamptz,
  UNIQUE (environment,end_to_end),
  CHECK (status <> 'active' OR (environment='production' AND tenant_id IS NOT NULL AND paid_at IS NOT NULL AND end_to_end IS NOT NULL))
);
CREATE UNIQUE INDEX pix_one_open ON saas.pix_orders(environment,cnpj) WHERE status IN ('pending','review');
CREATE INDEX pix_checks ON saas.pix_orders(environment,next_check) WHERE status='pending';
CREATE INDEX pix_by_user ON saas.pix_orders(owner_id,created_at);
ALTER TABLE saas.pix_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.pix_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY pix_admin ON saas.pix_orders FOR ALL TO orbe_app USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin());
GRANT SELECT, INSERT, UPDATE ON saas.pix_orders TO orbe_app;

-- Keep self-service prices independent of custom contracts and demonstration plans.
WITH offers(code,name,amount,seats,companies,gb) AS (
  VALUES ('pix-essencial','Essencial',4990,2,10,5),
         ('pix-equipe','Equipe',9990,5,30,20),
         ('pix-escritorio','Escritório',17990,10,75,50)
), plans AS (
  INSERT INTO saas.plans(code,name,description,status,is_public)
  SELECT code,name,'ERP mensal · Pix Inter','active',false FROM offers RETURNING id,code
), versions AS (
  INSERT INTO saas.plan_versions(plan_id,version,billing_interval,currency,amount_cents,trial_days,grace_days,
      max_users,max_client_accounts,max_establishments,max_storage_bytes)
  SELECT p.id,1,'month','BRL',o.amount,0,7,o.seats,o.companies,o.companies,o.gb*1073741824::bigint
    FROM offers o JOIN plans p USING(code) RETURNING id
)
INSERT INTO saas.plan_features(plan_version_id,feature_code,enabled)
SELECT v.id,f.code,true FROM versions v CROSS JOIN saas.features f
 WHERE f.code IN ('portal.access','documents.storage','department.fiscal','department.accounting',
 'department.payroll','department.corporate','contracts.core','onboarding.core','workflow.core',
 'notifications.inapp','engine.rules','portfolio.cnpj','users.seat','storage.bytes','documents.processed','documents.monthly');
UPDATE saas.plan_versions v SET status='published',published_at=now(),effective_at=now()
 FROM saas.plans p WHERE v.plan_id=p.id AND p.code IN ('pix-essencial','pix-equipe','pix-escritorio') AND v.version=1;
COMMIT;
