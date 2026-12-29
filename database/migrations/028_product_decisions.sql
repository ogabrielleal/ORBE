BEGIN;
SET LOCAL lock_timeout='5s';

-- Classification confirmed by a person for one product under exact conditions. Another person must approve it before reuse.
CREATE TABLE tax.product_decisions(
  tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), establishment_id uuid NOT NULL,
  fiscal_document_id uuid NOT NULL, item_index integer NOT NULL CHECK(item_index>0),
  product_key char(64) NOT NULL CHECK(product_key ~ '^[a-f0-9]{64}$'),
  condition_key char(64) NOT NULL CHECK(condition_key ~ '^[a-f0-9]{64}$'),
  description text NOT NULL CHECK(length(description) BETWEEN 1 AND 300),
  conditions jsonb NOT NULL CHECK(jsonb_typeof(conditions)='object'),
  before_codes jsonb NOT NULL CHECK(jsonb_typeof(before_codes)='object'),
  codes jsonb NOT NULL CHECK(jsonb_typeof(codes)='object' AND codes<>'{}'::jsonb),
  alerts text[] NOT NULL DEFAULT '{}',
  basis text NOT NULL CHECK(length(basis) BETWEEN 10 AND 1000),
  source_url text CHECK(source_url ~ '^https://' AND length(source_url)<=1200),
  valid_from date NOT NULL, valid_to date NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','rejected','replaced','revoked')),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid, reviewed_at timestamptz, review_note text CHECK(length(review_note)<=1000),
  ended_by uuid, ended_at timestamptz, end_reason text CHECK(length(end_reason)<=1000),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,fiscal_document_id) REFERENCES tax.fiscal_documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,reviewed_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,ended_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(valid_to>=valid_from),
  CHECK((status='pending')=(reviewed_by IS NULL) AND (reviewed_by IS NULL)=(reviewed_at IS NULL)),
  CONSTRAINT product_decisions_second_person CHECK(status NOT IN ('active','replaced','revoked') OR reviewed_by<>created_by),
  CHECK(status<>'revoked' OR (ended_by IS NOT NULL AND ended_at IS NOT NULL AND length(trim(end_reason))>0)),
  CHECK(status<>'rejected' OR length(trim(review_note))>0)
);
CREATE UNIQUE INDEX product_decisions_active ON tax.product_decisions(tenant_id,establishment_id,product_key,condition_key,valid_to) WHERE status='active';
CREATE UNIQUE INDEX product_decisions_pending ON tax.product_decisions(tenant_id,establishment_id,product_key,condition_key,valid_to) WHERE status='pending';
CREATE INDEX product_decisions_list ON tax.product_decisions(tenant_id,establishment_id,status,created_at DESC);
ALTER TABLE tax.product_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax.product_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY product_decisions_office ON tax.product_decisions TO orbe_app
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY product_decisions_boundary ON tax.product_decisions AS RESTRICTIVE TO orbe_app
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
-- The application can close a decision, never rewrite what was approved.
GRANT SELECT,INSERT ON tax.product_decisions TO orbe_app;
GRANT UPDATE(status,reviewed_by,reviewed_at,review_note,ended_by,ended_at,end_reason) ON tax.product_decisions TO orbe_app;
COMMIT;
