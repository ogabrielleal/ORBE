BEGIN;
SET LOCAL lock_timeout='5s';

-- Cost and result of each AI call. The question and the answer are never stored in ai.calls.
CREATE SCHEMA ai;
CREATE TABLE ai.calls(
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  routine text NOT NULL CHECK(routine ~ '^[a-z-]{3,40}$'),
  status text NOT NULL CHECK(status IN ('answered','refused','blocked','failed','cached')),
  reason text CHECK(reason ~ '^[a-z_]{2,40}$'),
  model text CHECK(length(model)<=120), prompt_version text NOT NULL CHECK(length(prompt_version)<=40),
  input_tokens integer NOT NULL DEFAULT 0 CHECK(input_tokens>=0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK(output_tokens>=0),
  cost_micros bigint NOT NULL DEFAULT 0 CHECK(cost_micros>=0),
  duration_ms integer NOT NULL CHECK(duration_ms>=0),
  trace_id char(32) NOT NULL CHECK(trace_id ~ '^[a-f0-9]{32}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calls_month ON ai.calls(tenant_id,created_at);
-- Answers already validated. The key includes office, state, date, regime and version of the laws.
CREATE TABLE ai.cache(
  tenant_id uuid NOT NULL REFERENCES core.tenants(id) ON DELETE CASCADE,
  key char(64) NOT NULL CHECK(key ~ '^[a-f0-9]{64}$'),
  answer jsonb NOT NULL CHECK(jsonb_typeof(answer)='object'),
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,key)
);
ALTER TABLE ai.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai.calls FORCE ROW LEVEL SECURITY;
ALTER TABLE ai.cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai.cache FORCE ROW LEVEL SECURITY;
CREATE POLICY office_reads ON ai.calls FOR SELECT TO orbe_app
  USING (core.is_platform_admin() OR (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)));
CREATE POLICY office_adds ON ai.calls FOR INSERT TO orbe_app
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY office_cache ON ai.cache TO orbe_app
  USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
GRANT USAGE ON SCHEMA ai TO orbe_app;
GRANT SELECT,INSERT ON ai.calls TO orbe_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON ai.cache TO orbe_app;
COMMIT;
