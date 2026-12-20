-- ORBE ERP | Foundation & Administration v0.3
-- Requires 001_foundation.sql. Execute as migration administrator.
BEGIN;
-- Migration 001 created core.module_records after its COMMIT as the migration administrator.
-- Repair this table before switching to the regular schema owner.
ALTER TABLE core.module_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.module_records FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON core.module_records;
CREATE POLICY tenant_isolation ON core.module_records
  USING (tenant_id = core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
  WITH CHECK (tenant_id = core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON core.module_records TO orbe_app;
GRANT USAGE ON SCHEMA core, crm, ops, docs, integration, finance, audit TO orbe_app;
GRANT orbe_identity_owner TO orbe_owner;
SET ROLE orbe_owner;

-- Tenant configuration and lifecycle.
CREATE TABLE IF NOT EXISTS core.tenant_settings (
  tenant_id uuid PRIMARY KEY REFERENCES core.tenants(id),
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  locale text NOT NULL DEFAULT 'pt-BR',
  white_label_enabled boolean NOT NULL DEFAULT false,
  portal_name text,
  portal_domain text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS core.tenant_limits (
  tenant_id uuid PRIMARY KEY REFERENCES core.tenants(id),
  max_users integer NOT NULL DEFAULT 10 CHECK (max_users > 0),
  max_client_accounts integer NOT NULL DEFAULT 100 CHECK (max_client_accounts > 0),
  max_establishments integer NOT NULL DEFAULT 300 CHECK (max_establishments > 0),
  max_storage_bytes bigint NOT NULL DEFAULT 10737418240 CHECK (max_storage_bytes > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS core.tenant_branding (
  tenant_id uuid PRIMARY KEY REFERENCES core.tenants(id),
  display_name text,
  logo_storage_key text,
  primary_color varchar(7) DEFAULT '#001840',
  accent_color varchar(7) DEFAULT '#00A0B0',
  custom_domain text,
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$')
);
INSERT INTO core.tenant_settings(tenant_id) SELECT id FROM core.tenants ON CONFLICT(tenant_id) DO NOTHING;
INSERT INTO core.tenant_limits(tenant_id) SELECT id FROM core.tenants ON CONFLICT(tenant_id) DO NOTHING;
INSERT INTO core.tenant_branding(tenant_id,display_name) SELECT id,trade_name FROM core.tenants ON CONFLICT(tenant_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS core.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES core.users(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES core.users(id)
);

CREATE OR REPLACE FUNCTION core.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, core AS $$
  SELECT EXISTS (SELECT 1 FROM core.platform_admins pa
    WHERE pa.user_id = core.current_user_id() AND pa.status = 'active')
$$;
ALTER FUNCTION core.is_platform_admin() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.is_platform_admin() TO orbe_app;

-- Platform-level user invitations. Identity creation remains delegated to the configured IdP.
CREATE TABLE IF NOT EXISTS core.user_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  email text NOT NULL,
  full_name text NOT NULL,
  role_code text NOT NULL,
  department_code text NOT NULL DEFAULT 'ALL',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','revoked')),
  invited_by uuid NOT NULL REFERENCES core.users(id),
  expires_at timestamptz NOT NULL,
  accepted_user_id uuid REFERENCES core.users(id),
  token_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email, status),
  FOREIGN KEY (tenant_id,invited_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

-- CRM B2B.
CREATE TABLE IF NOT EXISTS crm.leads (
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  cnpj varchar(14),
  website text,
  source text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','diagnosis','proposal','negotiation','won','lost','disqualified')),
  owner_user_id uuid REFERENCES core.users(id),
  estimated_monthly_value numeric(14,2) CHECK (estimated_monthly_value IS NULL OR estimated_monthly_value >= 0),
  loss_reason text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  CHECK (cnpj IS NULL OR cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$')
);
CREATE TABLE IF NOT EXISTS crm.contacts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL,
  full_name text NOT NULL,
  email text,
  phone text,
  job_title text,
  is_decision_maker boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,lead_id) REFERENCES crm.leads(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS crm.opportunities (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL,
  title text NOT NULL,
  stage text NOT NULL DEFAULT 'qualification' CHECK (stage IN ('qualification','diagnosis','proposal','negotiation','won','lost')),
  probability smallint NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  estimated_monthly_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (estimated_monthly_value >= 0),
  expected_close_date date,
  owner_user_id uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,lead_id) REFERENCES crm.leads(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS crm.activities (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lead_id uuid,
  opportunity_id uuid,
  activity_type text NOT NULL CHECK (activity_type IN ('call','email','meeting','task','note')),
  subject text NOT NULL,
  description text,
  due_at timestamptz,
  completed_at timestamptz,
  owner_user_id uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,lead_id) REFERENCES crm.leads(tenant_id,id),
  FOREIGN KEY (tenant_id,opportunity_id) REFERENCES crm.opportunities(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS crm.diagnostics (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL,
  questionnaire jsonb NOT NULL DEFAULT '{}'::jsonb,
  findings jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved')),
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,lead_id) REFERENCES crm.leads(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS crm.proposals (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL,
  opportunity_id uuid,
  proposal_number text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected','expired','cancelled')),
  valid_until date,
  monthly_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (monthly_value>=0),
  scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  exclusions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,proposal_number,version),
  FOREIGN KEY (tenant_id,lead_id) REFERENCES crm.leads(tenant_id,id),
  FOREIGN KEY (tenant_id,opportunity_id) REFERENCES crm.opportunities(tenant_id,id)
);

ALTER TABLE crm.opportunities ADD COLUMN IF NOT EXISTS converted_contract_id uuid;
ALTER TABLE crm.opportunities ADD COLUMN IF NOT EXISTS converted_at timestamptz;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='opportunities_converted_contract_fk') THEN ALTER TABLE crm.opportunities ADD CONSTRAINT opportunities_converted_contract_fk FOREIGN KEY (tenant_id,converted_contract_id) REFERENCES core.contracts(tenant_id,id); END IF; END $$;

-- Service catalog, contract scope and CNPJ coverage.
ALTER TABLE core.contracts ADD COLUMN IF NOT EXISTS client_account_id uuid;
ALTER TABLE core.contracts ADD COLUMN IF NOT EXISTS signed_at timestamptz;
ALTER TABLE core.contracts ADD COLUMN IF NOT EXISTS renewal_notice_days integer NOT NULL DEFAULT 30 CHECK (renewal_notice_days >= 0);
ALTER TABLE core.contracts ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='contracts_client_account_fk') THEN ALTER TABLE core.contracts ADD CONSTRAINT contracts_client_account_fk FOREIGN KEY (tenant_id,client_account_id) REFERENCES crm.client_accounts(tenant_id,id); END IF; END $$;
ALTER TABLE core.contract_services ADD COLUMN IF NOT EXISTS billing_frequency text NOT NULL DEFAULT 'monthly' CHECK (billing_frequency IN ('monthly','annual','one_off'));
ALTER TABLE core.contract_services ADD COLUMN IF NOT EXISTS scope_config jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS core.contract_establishments (
  tenant_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  starts_on date NOT NULL DEFAULT CURRENT_DATE,
  ends_on date,
  PRIMARY KEY (tenant_id,contract_id,establishment_id),
  FOREIGN KEY (tenant_id,contract_id) REFERENCES core.contracts(tenant_id,id),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

-- Onboarding and migration.
CREATE TABLE IF NOT EXISTS ops.onboarding_projects (
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_code text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','collecting','configuration','pilot','go_live_pending','active','blocked','completed','cancelled')),
  owner_user_id uuid REFERENCES core.users(id),
  planned_start date,
  planned_go_live date,
  actual_go_live timestamptz,
  scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,project_code)
);
CREATE TABLE IF NOT EXISTS ops.onboarding_checklist_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_code text NOT NULL,
  item_code text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  required boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS ops.onboarding_checklist_items (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  template_id uuid REFERENCES ops.onboarding_checklist_templates(id),
  title text NOT NULL,
  department_code text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','waiting_partner','completed','waived')),
  assigned_user_id uuid REFERENCES core.users(id),
  due_at date,
  completed_at timestamptz,
  evidence_document_id uuid,
  notes text,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES ops.onboarding_projects(tenant_id,id),
  FOREIGN KEY (tenant_id,evidence_document_id) REFERENCES docs.documents(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS ops.migration_batches (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('client_accounts','establishments','users','employees','chart_of_accounts')),
  file_name text NOT NULL,
  status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded','validating','validated','importing','completed','failed')),
  total_rows integer NOT NULL DEFAULT 0,
  valid_rows integer NOT NULL DEFAULT 0,
  invalid_rows integer NOT NULL DEFAULT 0,
  error_report jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES ops.onboarding_projects(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS ops.go_live_approvals (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES core.users(id),
  approved_by uuid REFERENCES core.users(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decision_notes text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,project_id) REFERENCES ops.onboarding_projects(tenant_id,id)
);



-- Enforce same-tenant ownership for user references in tenant-scoped entities.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invitation_accepted_membership_fk') THEN ALTER TABLE core.user_invitations ADD CONSTRAINT invitation_accepted_membership_fk FOREIGN KEY (tenant_id,accepted_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='leads_owner_membership_fk') THEN ALTER TABLE crm.leads ADD CONSTRAINT leads_owner_membership_fk FOREIGN KEY (tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='opportunities_owner_membership_fk') THEN ALTER TABLE crm.opportunities ADD CONSTRAINT opportunities_owner_membership_fk FOREIGN KEY (tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='activities_owner_membership_fk') THEN ALTER TABLE crm.activities ADD CONSTRAINT activities_owner_membership_fk FOREIGN KEY (tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='diagnostics_creator_membership_fk') THEN ALTER TABLE crm.diagnostics ADD CONSTRAINT diagnostics_creator_membership_fk FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='proposals_creator_membership_fk') THEN ALTER TABLE crm.proposals ADD CONSTRAINT proposals_creator_membership_fk FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='onboarding_owner_membership_fk') THEN ALTER TABLE ops.onboarding_projects ADD CONSTRAINT onboarding_owner_membership_fk FOREIGN KEY (tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='onboarding_assignee_membership_fk') THEN ALTER TABLE ops.onboarding_checklist_items ADD CONSTRAINT onboarding_assignee_membership_fk FOREIGN KEY (tenant_id,assigned_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='migration_creator_membership_fk') THEN ALTER TABLE ops.migration_batches ADD CONSTRAINT migration_creator_membership_fk FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='go_live_requester_membership_fk') THEN ALTER TABLE ops.go_live_approvals ADD CONSTRAINT go_live_requester_membership_fk FOREIGN KEY (tenant_id,requested_by) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='go_live_approver_membership_fk') THEN ALTER TABLE ops.go_live_approvals ADD CONSTRAINT go_live_approver_membership_fk FOREIGN KEY (tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id); END IF;
END $$;

-- Profiles per establishment.
CREATE TABLE IF NOT EXISTS core.tax_profiles (
  tenant_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  tax_regime_code text,
  cnaes jsonb NOT NULL DEFAULT '[]'::jsonb,
  state_registrations jsonb NOT NULL DEFAULT '[]'::jsonb,
  municipal_registrations jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  PRIMARY KEY (tenant_id,establishment_id,effective_from),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE TABLE IF NOT EXISTS core.accounting_profiles (
  tenant_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  chart_code text,
  cost_center_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  opening_balance_status text NOT NULL DEFAULT 'pending' CHECK (opening_balance_status IN ('pending','received','validated','rejected')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id,establishment_id),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS core.payroll_profiles (
  tenant_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  payroll_system text,
  employee_count integer NOT NULL DEFAULT 0 CHECK (employee_count >= 0),
  union_config jsonb NOT NULL DEFAULT '[]'::jsonb,
  payroll_calendar jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id,establishment_id),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id)
);

-- Platform admin function and tenant lifecycle routines.
CREATE OR REPLACE FUNCTION core.admin_create_tenant(
  p_slug text, p_legal_name text, p_trade_name text, p_cnpj varchar,
  p_deployment_mode text, p_deployment_key text,
  p_owner_user_id uuid, p_owner_role text DEFAULT 'partner-admin'
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, core AS $$
DECLARE v_tenant uuid; v_role uuid;
BEGIN
  IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
  IF p_owner_role NOT IN ('partner-admin','partner-operator') THEN RAISE EXCEPTION 'invalid initial role'; END IF;
  IF p_owner_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM core.users WHERE id=p_owner_user_id AND status='active') THEN RAISE EXCEPTION 'active initial owner is required'; END IF;
  INSERT INTO core.tenants(slug,legal_name,trade_name,cnpj,deployment_mode,deployment_key)
  VALUES(lower(p_slug),p_legal_name,p_trade_name,p_cnpj,p_deployment_mode,p_deployment_key)
  RETURNING id INTO v_tenant;
  INSERT INTO core.tenant_settings(tenant_id) VALUES(v_tenant);
  INSERT INTO core.tenant_limits(tenant_id) VALUES(v_tenant);
  INSERT INTO core.tenant_branding(tenant_id,display_name) VALUES(v_tenant,p_trade_name);
  IF p_owner_user_id IS NOT NULL THEN
    INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at)
    VALUES(v_tenant,p_owner_user_id,'active',now());
    SELECT id INTO v_role FROM core.roles WHERE code=p_owner_role;
    INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
    VALUES(v_tenant,p_owner_user_id,v_role,'ALL');
  END IF;
  INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(v_tenant,core.current_user_id(),'tenant.created','tenant',v_tenant::text,jsonb_build_object('slug',lower(p_slug),'deployment_mode',p_deployment_mode));
  RETURN v_tenant;
END $$;
GRANT SELECT,INSERT,UPDATE ON core.tenants,core.tenant_memberships,core.tenant_settings,core.tenant_limits,core.tenant_branding,core.roles,core.membership_roles TO orbe_identity_owner;
GRANT USAGE ON SCHEMA audit TO orbe_identity_owner;
GRANT INSERT ON audit.events TO orbe_identity_owner;
ALTER FUNCTION core.admin_create_tenant(text,text,text,varchar,text,text,uuid,text) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_create_tenant(text,text,text,varchar,text,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_create_tenant(text,text,text,varchar,text,text,uuid,text) TO orbe_app;





CREATE OR REPLACE FUNCTION core.provision_identity(p_subject text,p_email text,p_full_name text)
RETURNS TABLE(id uuid,email text,full_name text,status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF p_subject IS NULL OR length(p_subject)<8 OR p_email IS NULL OR position('@' in p_email)=0 OR p_full_name IS NULL THEN
   RAISE EXCEPTION 'invalid identity claims' USING ERRCODE='22023';
 END IF;
 INSERT INTO core.users(idp_subject,email,full_name,status) VALUES(p_subject,lower(p_email),p_full_name,'active')
 ON CONFLICT(idp_subject) DO UPDATE SET full_name=EXCLUDED.full_name,updated_at=now()
 WHERE core.users.status='active';
 RETURN QUERY SELECT u.id,u.email,u.full_name,u.status FROM core.users u WHERE u.idp_subject=p_subject AND u.status='active';
END $$;
GRANT INSERT,SELECT,UPDATE ON core.users TO orbe_identity_owner;
ALTER FUNCTION core.provision_identity(text,text,text) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.provision_identity(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.provision_identity(text,text,text) TO orbe_app;



-- Temporary, auditable support access for ORBE internal staff.
INSERT INTO core.roles(code,name,scope) VALUES('orbe-support','ORBE Temporary Support','tenant') ON CONFLICT(code) DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-support' AND p.code IN ('tenant.read','portfolio.read','workflow.read','documents.read')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION core.has_active_tenant_membership(p_tenant_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT EXISTS (
   SELECT 1 FROM core.tenant_memberships m
   WHERE m.tenant_id=p_tenant_id AND m.user_id=core.current_user_id() AND m.status='active'
     AND (
       NOT EXISTS (SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
                   WHERE mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id AND r.code='orbe-support')
       OR EXISTS (SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
                  WHERE mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id AND r.code<>'orbe-support')
       OR EXISTS (SELECT 1 FROM core.support_grants sg WHERE sg.tenant_id=m.tenant_id AND sg.user_id=m.user_id
                  AND sg.revoked_at IS NULL AND sg.starts_at<=now() AND sg.expires_at>now())
     )
 )
$$;
ALTER FUNCTION core.has_active_tenant_membership(uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.has_active_tenant_membership(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.has_active_tenant_membership(uuid) TO orbe_app;

CREATE OR REPLACE FUNCTION core.admin_grant_support(p_tenant_id uuid,p_user_id uuid,p_reason text,p_expires_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE v_id uuid; v_role uuid;
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason))<8 OR p_expires_at<=now() OR p_expires_at>now()+interval '30 days' THEN RAISE EXCEPTION 'invalid support grant parameters'; END IF;
 IF NOT EXISTS(SELECT 1 FROM core.users WHERE id=p_user_id AND status='active') THEN RAISE EXCEPTION 'support user is not active'; END IF;
 IF NOT EXISTS(SELECT 1 FROM core.tenants WHERE id=p_tenant_id AND status='active') THEN RAISE EXCEPTION 'tenant is not active'; END IF;
 INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at) VALUES(p_tenant_id,p_user_id,'active',now())
 ON CONFLICT(tenant_id,user_id) DO UPDATE SET status='active';
 SELECT id INTO v_role FROM core.roles WHERE code='orbe-support';
 INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code) VALUES(p_tenant_id,p_user_id,v_role,'ALL') ON CONFLICT DO NOTHING;
 INSERT INTO core.support_grants(tenant_id,user_id,approved_by,reason,starts_at,expires_at)
 VALUES(p_tenant_id,p_user_id,core.current_user_id(),trim(p_reason),now(),p_expires_at) RETURNING id INTO v_id;
 INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(p_tenant_id,core.current_user_id(),'support.granted','support_grant',v_id::text,jsonb_build_object('support_user_id',p_user_id,'expires_at',p_expires_at,'reason',trim(p_reason)));
 RETURN v_id;
END $$;
ALTER FUNCTION core.admin_grant_support(uuid,uuid,text,timestamptz) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_grant_support(uuid,uuid,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_grant_support(uuid,uuid,text,timestamptz) TO orbe_app;

CREATE OR REPLACE FUNCTION core.admin_revoke_support(p_grant_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 UPDATE core.support_grants SET revoked_at=now() WHERE id=p_grant_id AND revoked_at IS NULL;
 IF FOUND THEN INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) SELECT tenant_id,core.current_user_id(),'support.revoked','support_grant',id::text,'{}'::jsonb FROM core.support_grants WHERE id=p_grant_id; END IF;
 RETURN FOUND;
END $$;
ALTER FUNCTION core.admin_revoke_support(uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_revoke_support(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_revoke_support(uuid) TO orbe_app;

-- Secure platform administration read/update functions.
CREATE OR REPLACE FUNCTION core.admin_list_tenants()
RETURNS TABLE(id uuid,slug text,legal_name text,trade_name text,deployment_mode text,status text,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT t.id,t.slug,t.legal_name,t.trade_name,t.deployment_mode,t.status,t.created_at FROM core.tenants t ORDER BY t.created_at DESC;
END $$;
ALTER FUNCTION core.admin_list_tenants() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_list_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_list_tenants() TO orbe_app;

CREATE OR REPLACE FUNCTION core.admin_update_tenant_profile(p_tenant_id uuid,p_legal_name text,p_trade_name text,p_cnpj varchar)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 UPDATE core.tenants SET legal_name=COALESCE(p_legal_name,legal_name),trade_name=CASE WHEN p_trade_name IS NULL THEN trade_name ELSE p_trade_name END,cnpj=CASE WHEN p_cnpj IS NULL THEN cnpj ELSE p_cnpj END,updated_at=now() WHERE id=p_tenant_id;
 IF FOUND THEN INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(p_tenant_id,core.current_user_id(),'tenant.profile_updated','tenant',p_tenant_id::text,jsonb_build_object('legal_name',p_legal_name,'trade_name',p_trade_name)); END IF;
 RETURN FOUND;
END $$;
ALTER FUNCTION core.admin_update_tenant_profile(uuid,text,text,varchar) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_update_tenant_profile(uuid,text,text,varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_update_tenant_profile(uuid,text,text,varchar) TO orbe_app;

CREATE OR REPLACE FUNCTION core.admin_set_tenant_limits(p_tenant_id uuid,p_max_users integer,p_max_accounts integer,p_max_establishments integer,p_max_storage bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 IF p_max_users<1 OR p_max_accounts<1 OR p_max_establishments<1 OR p_max_storage<1048576 THEN RAISE EXCEPTION 'invalid tenant limits'; END IF;
 INSERT INTO core.tenant_limits(tenant_id,max_users,max_client_accounts,max_establishments,max_storage_bytes) VALUES(p_tenant_id,p_max_users,p_max_accounts,p_max_establishments,p_max_storage)
 ON CONFLICT(tenant_id) DO UPDATE SET max_users=EXCLUDED.max_users,max_client_accounts=EXCLUDED.max_client_accounts,max_establishments=EXCLUDED.max_establishments,max_storage_bytes=EXCLUDED.max_storage_bytes,updated_at=now();
 INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(p_tenant_id,core.current_user_id(),'tenant.limits_updated','tenant',p_tenant_id::text,jsonb_build_object('max_users',p_max_users,'max_client_accounts',p_max_accounts,'max_establishments',p_max_establishments,'max_storage_bytes',p_max_storage));
 RETURN FOUND;
END $$;
ALTER FUNCTION core.admin_set_tenant_limits(uuid,integer,integer,integer,bigint) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_set_tenant_limits(uuid,integer,integer,integer,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_set_tenant_limits(uuid,integer,integer,integer,bigint) TO orbe_app;

CREATE OR REPLACE FUNCTION core.admin_set_tenant_status(p_tenant_id uuid,p_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN ('active','suspended','closed') THEN RAISE EXCEPTION 'invalid tenant status'; END IF;
 UPDATE core.tenants SET status=p_status,updated_at=now() WHERE id=p_tenant_id;
 IF FOUND THEN INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(p_tenant_id,core.current_user_id(),'tenant.status_changed','tenant',p_tenant_id::text,jsonb_build_object('status',p_status)); END IF;
 RETURN FOUND;
END $$;
ALTER FUNCTION core.admin_set_tenant_status(uuid,text) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.admin_set_tenant_status(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.admin_set_tenant_status(uuid,text) TO orbe_app;

INSERT INTO core.permissions(code,description) VALUES
('crm.read','Consultar CRM'),('crm.write','Criar e atualizar CRM'),
('contracts.read','Consultar contratos'),('contracts.write','Criar e atualizar contratos'),
('onboarding.read','Consultar onboarding'),('onboarding.write','Gerenciar onboarding'),('onboarding.approve','Aprovar entrada em produção'),
('identity.read','Consultar usuários e memberships'),('identity.manage','Gerenciar usuários e memberships'),
('tenant.settings.read','Consultar configurações do tenant'),('tenant.settings.write','Alterar configurações do tenant'),
('portfolio.delete','Inativar contas e estabelecimentos')
ON CONFLICT(code) DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-support' AND p.code IN ('tenant.read','portfolio.read','workflow.read','documents.read')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-admin' AND p.code IN ('crm.read','crm.write','contracts.read','contracts.write','onboarding.read','onboarding.write','onboarding.approve','identity.read','identity.manage','tenant.settings.read','tenant.settings.write','portfolio.delete')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-manager' AND p.code IN ('crm.read','crm.write','contracts.read','contracts.write','onboarding.read','onboarding.write','onboarding.approve','identity.read','identity.manage','tenant.settings.read','tenant.settings.write','portfolio.delete')
ON CONFLICT DO NOTHING;



CREATE OR REPLACE FUNCTION core.accept_tenant_invitation(p_tenant_id uuid,p_token_hash char(64),p_user_id uuid)
RETURNS TABLE(tenant_id uuid,role_code text,department_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
DECLARE inv core.user_invitations%ROWTYPE; usr core.users%ROWTYPE;
BEGIN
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
GRANT SELECT,UPDATE ON core.user_invitations TO orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE ON core.tenant_memberships,core.membership_roles,core.users,core.roles,core.role_permissions,core.permissions,core.support_grants TO orbe_identity_owner;
ALTER FUNCTION core.accept_tenant_invitation(uuid,char,uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.accept_tenant_invitation(uuid,char,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.accept_tenant_invitation(uuid,char,uuid) TO orbe_app;



CREATE OR REPLACE FUNCTION core.has_tenant_permission(p_tenant_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,core AS $$
 SELECT EXISTS(
   SELECT 1 FROM core.tenant_memberships m
   JOIN core.membership_roles mr ON mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id
   JOIN core.role_permissions rp ON rp.role_id=mr.role_id
   JOIN core.permissions p ON p.id=rp.permission_id
   WHERE m.tenant_id=p_tenant_id AND m.user_id=core.current_user_id()
     AND m.status='active' AND core.has_active_tenant_membership(p_tenant_id) AND p.code=p_permission
     AND (mr.department_code='ALL' OR mr.department_code='ADMIN')
 )
$$;
ALTER FUNCTION core.has_tenant_permission(uuid,text) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.has_tenant_permission(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.has_tenant_permission(uuid,text) TO orbe_app;

ALTER TABLE core.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.tenant_memberships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS membership_self_read ON core.tenant_memberships;
CREATE POLICY membership_self_or_admin_read ON core.tenant_memberships FOR SELECT
 USING (user_id=core.current_user_id() OR core.has_tenant_permission(tenant_id,'identity.read'));
ALTER TABLE core.membership_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.membership_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS membership_roles_self_read ON core.membership_roles;
CREATE POLICY membership_roles_self_or_admin_read ON core.membership_roles FOR SELECT
 USING ((tenant_id=core.current_tenant_id() AND user_id=core.current_user_id() AND core.has_active_tenant_membership(tenant_id))
 OR core.has_tenant_permission(tenant_id,'identity.read'));



ALTER TABLE core.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_self_read ON core.users;
CREATE POLICY users_self_or_tenant_admin_read ON core.users FOR SELECT
 USING (id=core.current_user_id() OR EXISTS (
   SELECT 1 FROM core.tenant_memberships m
   WHERE m.user_id=core.users.id AND core.has_tenant_permission(m.tenant_id,'identity.read')
 ));

-- RLS for all newly introduced tenant-scoped entities.
DO $$ DECLARE t regclass; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'core.tenant_settings'::regclass,'core.tenant_limits'::regclass,'core.tenant_branding'::regclass,
    'core.user_invitations'::regclass,'crm.leads'::regclass,'crm.contacts'::regclass,
    'crm.opportunities'::regclass,'crm.activities'::regclass,'crm.diagnostics'::regclass,'crm.proposals'::regclass,
    'core.contract_establishments'::regclass,'ops.onboarding_projects'::regclass,
    'ops.onboarding_checklist_items'::regclass,'ops.migration_batches'::regclass,'ops.go_live_approvals'::regclass,
    'core.tax_profiles'::regclass,'core.accounting_profiles'::regclass,'core.payroll_profiles'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
  END LOOP;
END $$;

GRANT SELECT,INSERT,UPDATE,DELETE ON core.tenant_settings,core.tenant_limits,core.tenant_branding,core.user_invitations,
  crm.leads,crm.contacts,crm.opportunities,crm.activities,crm.diagnostics,crm.proposals,
  core.contract_establishments,ops.onboarding_projects,ops.onboarding_checklist_items,
  ops.migration_batches,ops.go_live_approvals,core.tax_profiles,core.accounting_profiles,core.payroll_profiles TO orbe_app;
GRANT SELECT ON ops.onboarding_checklist_templates TO orbe_app;
GRANT SELECT ON core.platform_admins TO orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE,DELETE ON core.platform_admins TO orbe_identity_owner;
GRANT USAGE ON SCHEMA core,crm,ops TO orbe_app;


INSERT INTO core.service_catalog(code,name,department_code,description,active) VALUES
('FIS-ROTINA-MENSAL','Rotina fiscal mensal','FISCAL','Escrituração, apuração e obrigações incluídas no contrato. ',true),
('FIS-SIMPLES','Apuração Simples Nacional','FISCAL','Apuração e entrega de memória/guia conforme escopo.',true),
('FIS-PRESUMIDO','Apuração Lucro Presumido','FISCAL','Apuração de tributos do regime conforme escopo.',true),
('FIS-REAL','Apuração Lucro Real','FISCAL','Controles e apuração especializada.',true),
('FIS-OBRIGACOES','Obrigações acessórias fiscais','FISCAL','Preparação, validação e transmissão autorizada.',true),
('CON-ROTINA-MENSAL','Rotina contábil mensal','ACCOUNTING','Escrituração, conciliações e fechamento.',true),
('CON-FECHAMENTO','Fechamento contábil','ACCOUNTING','Balancete, revisão e encerramento da competência.',true),
('CON-DEMONSTRACOES','Demonstrações contábeis','ACCOUNTING','Elaboração de demonstrações conforme escopo.',true),
('CON-ECD','ECD e obrigações contábeis','ACCOUNTING','Preparação e transmissão autorizada.',true),
('DP-FOLHA','Processamento de folha','PAYROLL','Cálculo, revisão e entrega da folha.',true),
('DP-ADMISSAO','Admissões e alterações','PAYROLL','Cadastro e eventos trabalhistas.',true),
('DP-FERIAS','Férias e 13º salário','PAYROLL','Cálculo e documentação conforme escopo.',true),
('DP-RESCISAO','Rescisões','PAYROLL','Cálculos, documentos e eventos de desligamento.',true),
('DP-ESOCIAL','Eventos eSocial','PAYROLL','Preparação, validação e transmissão autorizada.',true),
('SOC-ABERTURA','Abertura de empresa','CORPORATE','Processo de constituição e registros.',true),
('SOC-ALTERACAO','Alteração societária','CORPORATE','Alterações e registros empresariais.',true),
('BPO-FINANCEIRO','BPO Financeiro','BPO','Contas a pagar/receber e conciliação, se contratado.',true),
('IRPF-DECLARACAO','Declaração IRPF','SPECIAL','Preparação e transmissão autorizada.',true)
ON CONFLICT(code) DO NOTHING;

-- Seed onboarding checklist templates idempotently.
INSERT INTO ops.onboarding_checklist_templates(department_code,item_code,title,description) VALUES
('GENERAL','GEN-CONTRACT','Contrato e escopo formalizados','Contrato assinado, serviços, SLA e exclusões.'),
('GENERAL','GEN-CONTACTS','Contatos autorizados cadastrados','Representantes legais e operacionais.'),
('GENERAL','GEN-ACCESS','Acessos e procurações validados','Acessos com menor privilégio e validade.'),
('GENERAL','GEN-CALENDAR','Calendário operacional definido','Datas de corte, entregas e vencimentos.'),
('FISCAL','FIS-PROFILE','Perfil fiscal validado','Regime, CNAEs, inscrições e jurisdição.'),
('ACCOUNTING','CON-CHART','Plano de contas e saldos recebidos','Plano, histórico e saldos de abertura.'),
('PAYROLL','DP-PROFILE','Perfil de DP validado','Empregadores, empregados, rubricas e convenções.'),
('TECH','TECH-CONNECTOR','Sistemas e integrações configurados','ERP, folha, canais e credenciais em cofre.'),
('QUALITY','QA-PILOT','Operação-piloto aprovada','Amostra testada e aceite formal.'),
('GENERAL','GEN-GOLIVE','Go-live aprovado','Responsáveis, capacidade e plano de contingência.')
ON CONFLICT (item_code) DO NOTHING;

RESET ROLE;
COMMIT;
