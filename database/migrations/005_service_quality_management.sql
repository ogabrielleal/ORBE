-- ORBE ERP 0.6.0 - D. Atendimento, Qualidade e Gestão Empresarial
-- Tenant domains: support and quality. ORBE internal domains: company_finance, hr, itsm.
-- Platform-wide internal domains are protected by core.is_platform_admin(), not partner tenant RLS.

BEGIN;
BEGIN;
CREATE SCHEMA IF NOT EXISTS support;
CREATE SCHEMA IF NOT EXISTS quality;
CREATE SCHEMA IF NOT EXISTS company_finance;
CREATE SCHEMA IF NOT EXISTS hr;
CREATE SCHEMA IF NOT EXISTS itsm;
CREATE SCHEMA IF NOT EXISTS management;

-- Partner Success / support, tenant-scoped.
CREATE TABLE IF NOT EXISTS support.tickets (
 tenant_id uuid NOT NULL REFERENCES core.tenants(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
 ticket_code text NOT NULL, establishment_id uuid, work_item_id uuid,
 requester_user_id uuid NOT NULL, assigned_user_id uuid,
 subject varchar(180) NOT NULL, description text NOT NULL,
 category text NOT NULL CHECK(category IN ('operational','fiscal','accounting','payroll','billing','technical','complaint','other')),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','triage','in_progress','waiting_partner','waiting_internal','resolved','closed','cancelled')),
 source text NOT NULL DEFAULT 'portal' CHECK(source IN ('portal','email','phone','internal','api')),
 first_response_due_at timestamptz, resolution_due_at timestamptz,
 first_responded_at timestamptz, resolved_at timestamptz, closed_at timestamptz,
 satisfaction_score smallint CHECK(satisfaction_score BETWEEN 1 AND 5),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,ticket_code),
 FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
 FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
 FOREIGN KEY(tenant_id,requester_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
 FOREIGN KEY(tenant_id,assigned_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_support_tickets_queue ON support.tickets(tenant_id,status,priority,created_at DESC);
CREATE INDEX IF NOT EXISTS ix_support_tickets_due ON support.tickets(tenant_id,resolution_due_at) WHERE status NOT IN ('resolved','closed','cancelled');
CREATE TABLE IF NOT EXISTS support.ticket_messages (
 tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), ticket_id uuid NOT NULL,
 author_user_id uuid NOT NULL, visibility text NOT NULL DEFAULT 'partner' CHECK(visibility IN ('partner','internal')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 10000), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,ticket_id) REFERENCES support.tickets(tenant_id,id),
 FOREIGN KEY(tenant_id,author_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_support_messages_ticket ON support.ticket_messages(tenant_id,ticket_id,created_at);
CREATE TABLE IF NOT EXISTS support.customer_health (
 tenant_id uuid NOT NULL REFERENCES core.tenants(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
 health_score smallint NOT NULL CHECK(health_score BETWEEN 0 AND 100), health_status text NOT NULL CHECK(health_status IN ('healthy','attention','at_risk')),
 open_tickets integer NOT NULL DEFAULT 0, overdue_tickets integer NOT NULL DEFAULT 0,
 sla_compliance_pct numeric(5,2) NOT NULL DEFAULT 100, avg_satisfaction numeric(3,2),
 calculated_at timestamptz NOT NULL DEFAULT now(), details jsonb NOT NULL DEFAULT '{}'::jsonb,
 PRIMARY KEY(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS ix_support_health_latest ON support.customer_health(tenant_id,calculated_at DESC);
CREATE TABLE IF NOT EXISTS support.satisfaction_surveys (
 tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), ticket_id uuid NOT NULL,
 recipient_user_id uuid NOT NULL, token_hash char(64) NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','answered','expired','cancelled')),
 score smallint CHECK(score BETWEEN 1 AND 5), comment text, expires_at timestamptz NOT NULL,
 answered_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,token_hash),
 FOREIGN KEY(tenant_id,ticket_id) REFERENCES support.tickets(tenant_id,id),
 FOREIGN KEY(tenant_id,recipient_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

-- Quality and compliance, tenant-scoped and linked to operational work items.
CREATE TABLE IF NOT EXISTS quality.reviews (
 tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), work_item_id uuid NOT NULL,
 workflow_approval_id uuid, reviewer_user_id uuid NOT NULL, created_by uuid NOT NULL, decided_by uuid, review_type text NOT NULL DEFAULT 'technical' CHECK(review_type IN ('technical','sample','compliance','post_delivery')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','approved_with_reservation','rejected')),
 score numeric(5,2) CHECK(score BETWEEN 0 AND 100), checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
 findings jsonb NOT NULL DEFAULT '[]'::jsonb, notes text,
 reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
 FOREIGN KEY(tenant_id,workflow_approval_id) REFERENCES ops.work_item_approvals(tenant_id,id),
 FOREIGN KEY(tenant_id,reviewer_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
 FOREIGN KEY(tenant_id,decided_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_quality_reviews_work_item ON quality.reviews(tenant_id,work_item_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_quality_one_pending_review ON quality.reviews(tenant_id,work_item_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS quality.nonconformities (
 tenant_id uuid NOT NULL REFERENCES core.tenants(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
 nc_code text NOT NULL, work_item_id uuid, review_id uuid,
 severity text NOT NULL CHECK(severity IN ('critical','high','medium','low')),
 origin text NOT NULL CHECK(origin IN ('partner_data','master_data','legal_rule','execution','system','integration','review','other')),
 title varchar(180) NOT NULL, description text NOT NULL, impact text,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','contained','investigating','action_planned','verifying','closed','accepted_risk')),
 owner_user_id uuid, opened_by uuid NOT NULL, due_at timestamptz, closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,nc_code),
 FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
 FOREIGN KEY(tenant_id,review_id) REFERENCES quality.reviews(tenant_id,id),
 FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
 FOREIGN KEY(tenant_id,opened_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_quality_nc_queue ON quality.nonconformities(tenant_id,status,severity,due_at);
CREATE TABLE IF NOT EXISTS quality.corrective_actions (
 tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), nonconformity_id uuid NOT NULL,
 action_type text NOT NULL CHECK(action_type IN ('containment','correction','corrective','preventive')),
 description text NOT NULL, owner_user_id uuid NOT NULL, due_at timestamptz,
 status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed','verified','cancelled')),
 effectiveness_result text, completed_at timestamptz, verified_by uuid,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,nonconformity_id) REFERENCES quality.nonconformities(tenant_id,id),
 FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
 FOREIGN KEY(tenant_id,verified_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_quality_actions_due ON quality.corrective_actions(tenant_id,status,due_at);
CREATE TABLE IF NOT EXISTS quality.risk_register (
 tenant_id uuid NOT NULL REFERENCES core.tenants(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
 risk_code text NOT NULL, title varchar(180) NOT NULL, description text NOT NULL,
 category text NOT NULL CHECK(category IN ('operational','legal','tax','privacy','security','financial','reputation','continuity','other')),
 probability smallint NOT NULL CHECK(probability BETWEEN 1 AND 5), impact smallint NOT NULL CHECK(impact BETWEEN 1 AND 5),
 risk_score smallint GENERATED ALWAYS AS (probability*impact) STORED,
 response text NOT NULL DEFAULT 'mitigate' CHECK(response IN ('avoid','mitigate','transfer','accept')),
 owner_user_id uuid, mitigation_plan text, status text NOT NULL DEFAULT 'identified' CHECK(status IN ('identified','treating','monitored','closed')),
 review_date date, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,risk_code),
 FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

-- ORBE internal company finance. Global platform data, accessible only to platform admins.
CREATE TABLE IF NOT EXISTS company_finance.cost_centers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
 department_code text, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS company_finance.accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
 account_type text NOT NULL CHECK(account_type IN ('cash','bank','receivable','payable','revenue','expense','equity')),
 currency char(3) NOT NULL DEFAULT 'BRL', active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS company_finance.entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry_code text NOT NULL UNIQUE,
 entry_type text NOT NULL CHECK(entry_type IN ('income','expense','transfer','adjustment')),
 description text NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents>0),
 competence char(7) NOT NULL CHECK(competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 due_date date, paid_at timestamptz, account_id uuid REFERENCES company_finance.accounts(id),
 cost_center_id uuid REFERENCES company_finance.cost_centers(id), counterparty text,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','scheduled','paid','received','overdue','cancelled')),
 recurrence_key text, source_type text, source_id text, created_by uuid NOT NULL REFERENCES core.users(id),
 approved_by uuid REFERENCES core.users(id), approved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(approved_by IS NULL OR approved_by<>created_by)
);
CREATE INDEX IF NOT EXISTS ix_company_finance_entries_period ON company_finance.entries(competence,entry_type,status);
CREATE INDEX IF NOT EXISTS ix_company_finance_entries_due ON company_finance.entries(due_date,status) WHERE status NOT IN ('paid','received','cancelled');
CREATE TABLE IF NOT EXISTS company_finance.bank_transactions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES company_finance.accounts(id),
 external_id text NOT NULL, posted_at timestamptz NOT NULL, description text NOT NULL,
 amount_cents bigint NOT NULL, direction text NOT NULL CHECK(direction IN ('credit','debit')),
 matched_entry_id uuid REFERENCES company_finance.entries(id), reconciled_at timestamptz,
 import_hash char(64) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(account_id,external_id), UNIQUE(account_id,import_hash)
);
CREATE TABLE IF NOT EXISTS company_finance.budgets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), competence char(7) NOT NULL CHECK(competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 cost_center_id uuid REFERENCES company_finance.cost_centers(id), category text NOT NULL,
 planned_cents bigint NOT NULL CHECK(planned_cents>=0), created_by uuid NOT NULL REFERENCES core.users(id), approved_by uuid REFERENCES core.users(id), approved_at timestamptz,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE NULLS NOT DISTINCT(competence,cost_center_id,category), CHECK(approved_by IS NULL OR approved_by<>created_by)
);
CREATE TABLE IF NOT EXISTS company_finance.close_periods (
 competence char(7) PRIMARY KEY CHECK(competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','closing','closed','reopened')),
 closed_by uuid REFERENCES core.users(id), closed_at timestamptz, notes text
);
CREATE OR REPLACE FUNCTION company_finance.prevent_closed_period_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM company_finance.close_periods p WHERE p.competence=NEW.competence AND p.status='closed') THEN
  RAISE EXCEPTION 'financial period % is closed',NEW.competence USING ERRCODE='55000';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER trg_prevent_closed_finance_period BEFORE INSERT OR UPDATE OF competence ON company_finance.entries FOR EACH ROW EXECUTE FUNCTION company_finance.prevent_closed_period_entry();

-- ORBE internal HR. Never used for partner employees (those belong to PAYROLL domain).
CREATE TABLE IF NOT EXISTS hr.positions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, title text NOT NULL,
 department_code text NOT NULL, employment_type text NOT NULL DEFAULT 'clt' CHECK(employment_type IN ('clt','pj','intern','temporary','partner')),
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr.employees (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_code text NOT NULL UNIQUE,
 user_id uuid UNIQUE REFERENCES core.users(id), position_id uuid REFERENCES hr.positions(id),
 full_name text NOT NULL, work_email text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'preboarding' CHECK(status IN ('preboarding','active','leave','terminated')),
 start_date date, end_date date, manager_employee_id uuid REFERENCES hr.employees(id),
 department_code text NOT NULL, work_location text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(end_date IS NULL OR start_date IS NULL OR end_date>=start_date)
);
CREATE TABLE IF NOT EXISTS hr.requisitions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requisition_code text NOT NULL UNIQUE,
 position_id uuid REFERENCES hr.positions(id), department_code text NOT NULL, requested_by uuid NOT NULL REFERENCES core.users(id),
 headcount integer NOT NULL DEFAULT 1 CHECK(headcount>0), justification text NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_approval','approved','recruiting','filled','cancelled')),
 approved_by uuid REFERENCES core.users(id), approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(approved_by IS NULL OR approved_by<>requested_by)
);
CREATE TABLE IF NOT EXISTS hr.training_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES hr.employees(id),
 training_code text NOT NULL, title text NOT NULL, required boolean NOT NULL DEFAULT false,
 due_date date, completed_at timestamptz, evidence_document_id uuid,
 status text NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','in_progress','completed','expired','waived')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_hr_training_due ON hr.training_records(status,due_date);
CREATE TABLE IF NOT EXISTS hr.performance_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES hr.employees(id),
 reviewer_employee_id uuid NOT NULL REFERENCES hr.employees(id), period_code char(7) NOT NULL,
 score numeric(4,2) CHECK(score BETWEEN 0 AND 5), strengths text, development_plan text,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','acknowledged','closed')),
 submitted_at timestamptz, acknowledged_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(employee_id,reviewer_employee_id,period_code), CHECK(employee_id<>reviewer_employee_id)
);
CREATE TABLE IF NOT EXISTS hr.lifecycle_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES hr.employees(id),
 event_type text NOT NULL CHECK(event_type IN ('invited','hired','access_granted','leave_started','returned','terminated','access_revoked','asset_returned')),
 event_date timestamptz NOT NULL DEFAULT now(), actor_user_id uuid REFERENCES core.users(id), details jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- ORBE internal ITSM and assets.
CREATE TABLE IF NOT EXISTS itsm.tickets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_code text NOT NULL UNIQUE,
 requester_user_id uuid NOT NULL REFERENCES core.users(id), assignee_user_id uuid REFERENCES core.users(id),
 title varchar(180) NOT NULL, description text NOT NULL,
 ticket_type text NOT NULL CHECK(ticket_type IN ('incident','service_request','problem','change')),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','triage','in_progress','waiting_user','resolved','closed','cancelled')),
 response_due_at timestamptz, resolution_due_at timestamptz, resolved_at timestamptz, closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS itsm.assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), asset_tag text NOT NULL UNIQUE,
 asset_type text NOT NULL CHECK(asset_type IN ('computer','monitor','phone','network','server','token','other')),
 manufacturer text, model text, serial_number text UNIQUE, assigned_employee_id uuid REFERENCES hr.employees(id),
 status text NOT NULL DEFAULT 'in_stock' CHECK(status IN ('in_stock','assigned','maintenance','retired','lost')),
 purchased_on date, warranty_until date, notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS itsm.software_licenses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_name text NOT NULL, vendor text NOT NULL,
 license_key_reference text, seats integer NOT NULL DEFAULT 1 CHECK(seats>0), seats_assigned integer NOT NULL DEFAULT 0 CHECK(seats_assigned BETWEEN 0 AND seats),
 starts_on date, expires_on date, renewal_cost_cents bigint CHECK(renewal_cost_cents>=0), status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','expiring','expired','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS itsm.change_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), change_code text NOT NULL UNIQUE,
 requested_by uuid NOT NULL REFERENCES core.users(id), title varchar(180) NOT NULL, description text NOT NULL,
 risk_level text NOT NULL CHECK(risk_level IN ('low','medium','high','critical')),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_approval','approved','scheduled','implemented','rolled_back','rejected','closed')),
 planned_at timestamptz, implemented_at timestamptz, approved_by uuid REFERENCES core.users(id), rollback_plan text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(approved_by IS NULL OR approved_by<>requested_by)
);
CREATE TABLE IF NOT EXISTS itsm.backup_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), system_code text NOT NULL, started_at timestamptz NOT NULL,
 finished_at timestamptz, status text NOT NULL CHECK(status IN ('running','succeeded','failed','verified')),
 bytes_written bigint CHECK(bytes_written>=0), checksum text, storage_reference text, verified_at timestamptz, error_summary text
);
CREATE TABLE IF NOT EXISTS itsm.audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id uuid REFERENCES core.users(id),
 action_code text NOT NULL, entity_type text NOT NULL, entity_id text NOT NULL,
 details jsonb NOT NULL DEFAULT '{}'::jsonb, occurred_at timestamptz NOT NULL DEFAULT now()
);

-- Automation outbox for platform-wide domains (not tenant-bound).
CREATE TABLE IF NOT EXISTS management.platform_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_type text NOT NULL,
 aggregate_type text NOT NULL, aggregate_id text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','published','failed')),
 attempts integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_platform_outbox_pending ON management.platform_outbox(status,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_platform_outbox_event ON management.platform_outbox(event_type,aggregate_type,aggregate_id);

-- Tenant RLS on support and quality data. Membership is checked in addition to tenant context.
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY[
 'support.tickets'::regclass,'support.ticket_messages'::regclass,'support.customer_health'::regclass,'support.satisfaction_surveys'::regclass,
 'quality.reviews'::regclass,'quality.nonconformities'::regclass,'quality.corrective_actions'::regclass,'quality.risk_register'::regclass
 ] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_membership_isolation ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
 END LOOP;
END $$;

-- Restrict internal notes and survey records beyond the tenant boundary.
CREATE POLICY support_message_visibility ON support.ticket_messages AS RESTRICTIVE FOR ALL
 USING (visibility='partner' OR EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=support.ticket_messages.tenant_id AND mr.user_id=core.current_user_id() AND r.code IN ('orbe-manager','orbe-coordinator','orbe-support')))
 WITH CHECK (visibility='partner' OR EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=support.ticket_messages.tenant_id AND mr.user_id=core.current_user_id() AND r.code IN ('orbe-manager','orbe-coordinator','orbe-support')));
CREATE POLICY support_survey_visibility ON support.satisfaction_surveys AS RESTRICTIVE FOR ALL
 USING (recipient_user_id=core.current_user_id() OR EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=support.satisfaction_surveys.tenant_id AND mr.user_id=core.current_user_id() AND r.code IN ('partner-admin','orbe-manager','orbe-coordinator','orbe-support')))
 WITH CHECK (recipient_user_id=core.current_user_id() OR EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=support.satisfaction_surveys.tenant_id AND mr.user_id=core.current_user_id() AND r.code IN ('partner-admin','orbe-manager','orbe-coordinator','orbe-support')));

-- Platform-wide internal records are protected at the database layer as well.
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY[
 'company_finance.cost_centers'::regclass,'company_finance.accounts'::regclass,'company_finance.entries'::regclass,
 'company_finance.bank_transactions'::regclass,'company_finance.budgets'::regclass,'company_finance.close_periods'::regclass,
 'hr.positions'::regclass,'hr.employees'::regclass,'hr.requisitions'::regclass,'hr.training_records'::regclass,
 'hr.performance_reviews'::regclass,'hr.lifecycle_events'::regclass,
 'itsm.tickets'::regclass,'itsm.assets'::regclass,'itsm.software_licenses'::regclass,'itsm.change_requests'::regclass,
 'itsm.backup_jobs'::regclass,'itsm.audit_events'::regclass,'itsm.ticket_comments'::regclass,
 'itsm.asset_movements'::regclass,'itsm.license_assignments'::regclass,'itsm.change_history'::regclass,
 'management.platform_outbox'::regclass,'management.automation_runs'::regclass,'management.sla_breach_events'::regclass
 ] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS platform_admin_only ON %s',t);
  EXECUTE format('CREATE POLICY platform_admin_only ON %s USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
 END LOOP;
END $$;

-- Dedicated operational roles used by the new domains.
INSERT INTO core.roles(code,name,scope) VALUES
 ('orbe-support','ORBE Partner Success Specialist','department'),
 ('orbe-quality','ORBE Quality and Compliance Specialist','department')
ON CONFLICT(code) DO NOTHING;

-- Permissions for tenant-scoped support and quality.
INSERT INTO core.permissions(code,description) VALUES
 ('support.read','Read partner support tickets'),('support.write','Create and update partner support tickets'),('support.assign','Assign support tickets'),('support.close','Resolve and close support tickets'),
 ('quality.read','Read quality reviews and risk register'),('quality.review','Create and decide quality reviews'),('quality.nc.write','Manage nonconformities'),('quality.actions.write','Manage corrective actions'),('quality.risk.write','Manage risk register')
ON CONFLICT(code) DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('partner-admin','orbe-manager') AND p.code IN ('support.read','support.write','support.assign','support.close','quality.read','quality.review','quality.nc.write','quality.actions.write','quality.risk.write') ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-operator' AND p.code IN ('support.read','support.write') ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-coordinator' AND p.code IN ('support.read','support.write','support.assign','support.close','quality.read','quality.review','quality.nc.write','quality.actions.write','quality.risk.write') ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-support' AND p.code IN ('support.read','support.write','support.assign','support.close') ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-reviewer','orbe-quality') AND p.code IN ('quality.read','quality.review','quality.nc.write','quality.actions.write','quality.risk.write') ON CONFLICT DO NOTHING;

-- Grants for runtime role; platform tables still require core.is_platform_admin() in every service operation.
GRANT USAGE ON SCHEMA support,quality,company_finance,hr,itsm,management TO orbe_app;
GRANT USAGE ON SCHEMA support,quality,company_finance,hr,itsm,management TO orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA support,quality,company_finance,hr,itsm,management TO orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE ON support.tickets,support.ticket_messages,support.customer_health,support.satisfaction_surveys TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON quality.reviews,quality.nonconformities,quality.corrective_actions,quality.risk_register TO orbe_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON company_finance.cost_centers,company_finance.accounts,company_finance.entries,company_finance.bank_transactions,company_finance.budgets,company_finance.close_periods TO orbe_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON hr.positions,hr.employees,hr.requisitions,hr.training_records,hr.performance_reviews,hr.lifecycle_events TO orbe_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON itsm.tickets,itsm.assets,itsm.software_licenses,itsm.change_requests,itsm.backup_jobs,itsm.audit_events,management.platform_outbox TO orbe_app;

-- Seed a minimal set of internal cost centers and accounts, idempotently.
INSERT INTO company_finance.cost_centers(code,name,department_code) VALUES
 ('DIR','Diretoria','ADMIN'),('FISCAL','Departamento Fiscal','FISCAL'),('ACCOUNTING','Departamento Contábil','ACCOUNTING'),
 ('PAYROLL','Departamento Pessoal','PAYROLL'),('TECH','Tecnologia','TECH'),('COMMERCIAL','Comercial','COMMERCIAL'),('OPERATIONS','Operações','OPERATIONS')
ON CONFLICT(code) DO NOTHING;
INSERT INTO company_finance.accounts(code,name,account_type) VALUES
 ('BANK-001','Conta bancária principal','bank'),('CASH-001','Caixa','cash'),('REV-001','Receitas de serviços','revenue'),
 ('EXP-001','Despesas operacionais','expense'),('AR-001','Contas a receber','receivable'),('AP-001','Contas a pagar','payable')
ON CONFLICT(code) DO NOTHING;



CREATE TABLE IF NOT EXISTS itsm.ticket_comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_id uuid NOT NULL REFERENCES itsm.tickets(id),
 author_user_id uuid NOT NULL REFERENCES core.users(id), visibility text NOT NULL DEFAULT 'internal' CHECK(visibility IN ('internal','requester')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 10000), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_itsm_ticket_comments ON itsm.ticket_comments(ticket_id,created_at);
CREATE TABLE IF NOT EXISTS itsm.asset_movements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), asset_id uuid NOT NULL REFERENCES itsm.assets(id),
 employee_id uuid REFERENCES hr.employees(id), movement_type text NOT NULL CHECK(movement_type IN ('assigned','returned','maintenance','retired','lost')),
 performed_by uuid NOT NULL REFERENCES core.users(id), notes text, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS itsm.license_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), license_id uuid NOT NULL REFERENCES itsm.software_licenses(id),
 employee_id uuid NOT NULL REFERENCES hr.employees(id), assigned_by uuid NOT NULL REFERENCES core.users(id),
 assigned_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 UNIQUE(license_id,employee_id,revoked_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_active_license_assignment ON itsm.license_assignments(license_id,employee_id) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS itsm.change_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), change_request_id uuid NOT NULL REFERENCES itsm.change_requests(id),
 actor_user_id uuid NOT NULL REFERENCES core.users(id), from_status text, to_status text NOT NULL,
 notes text, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT,UPDATE,DELETE ON itsm.ticket_comments,itsm.asset_movements,itsm.license_assignments,itsm.change_history TO orbe_app,orbe_identity_owner;
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY['itsm.ticket_comments'::regclass,'itsm.asset_movements'::regclass,'itsm.license_assignments'::regclass,'itsm.change_history'::regclass] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY platform_admin_only ON %s USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
 END LOOP;
END $$;

-- Deterministic monitoring fields and breach event ledger.
ALTER TABLE support.tickets ADD COLUMN IF NOT EXISTS first_response_breached_at timestamptz;
ALTER TABLE support.tickets ADD COLUMN IF NOT EXISTS resolution_breached_at timestamptz;
ALTER TABLE support.tickets ADD COLUMN IF NOT EXISTS first_response_remaining_seconds integer;
ALTER TABLE support.tickets ADD COLUMN IF NOT EXISTS resolution_remaining_seconds integer;
ALTER TABLE support.tickets ADD COLUMN IF NOT EXISTS sla_paused_at timestamptz;
ALTER TABLE quality.corrective_actions ADD COLUMN IF NOT EXISTS overdue_at timestamptz;
ALTER TABLE itsm.tickets ADD COLUMN IF NOT EXISTS sla_breached_at timestamptz;
CREATE TABLE IF NOT EXISTS management.automation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_code text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz, status text NOT NULL CHECK(status IN ('running','succeeded','failed')),
 results jsonb NOT NULL DEFAULT '{}'::jsonb, error_summary text
);
CREATE TABLE IF NOT EXISTS management.sla_breach_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), domain_code text NOT NULL,
 tenant_id uuid, entity_id uuid NOT NULL, breach_type text NOT NULL,
 breached_at timestamptz NOT NULL DEFAULT now(), acknowledged_at timestamptz,
 UNIQUE(domain_code,entity_id,breach_type)
);
GRANT SELECT,INSERT,UPDATE ON management.automation_runs,management.sla_breach_events TO orbe_app,orbe_identity_owner;
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY['management.automation_runs'::regclass,'management.sla_breach_events'::regclass] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY platform_admin_only ON %s USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
 END LOOP;
END $$;

-- Immediate application-side identity disable; IdP session revocation is emitted to outbox separately.
CREATE OR REPLACE FUNCTION core.disable_identity_for_employee(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core AS $$
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 UPDATE core.users SET status='disabled',updated_at=now() WHERE id=p_user_id;
 UPDATE core.platform_admins SET status='suspended' WHERE user_id=p_user_id;
 UPDATE core.tenant_memberships SET status='revoked' WHERE user_id=p_user_id;
END $$;
ALTER FUNCTION core.disable_identity_for_employee(uuid) OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.disable_identity_for_employee(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.disable_identity_for_employee(uuid) TO orbe_app;

-- Platform-only scheduler. It is deliberately SECURITY DEFINER because it evaluates tenant-scoped support/quality queues.
-- Execution is still gated by the authenticated platform-admin identity in app.user_id.
CREATE OR REPLACE FUNCTION management.run_due_automations()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,support,quality,company_finance,hr,itsm,management AS $$
DECLARE
 v_support integer:=0; v_quality integer:=0; v_finance integer:=0; v_training integer:=0;
 v_itsm integer:=0; v_licenses integer:=0; v_backups integer:=0; v_health integer:=0; v_surveys integer:=0;
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('orbe_management_automation')::bigint) THEN RETURN jsonb_build_object('skipped',true,'reason','another_scheduler_instance_is_running'); END IF;
 UPDATE support.tickets SET first_response_breached_at=COALESCE(first_response_breached_at,now())
  WHERE status NOT IN ('resolved','closed','cancelled') AND first_responded_at IS NULL AND first_response_due_at<now() AND first_response_breached_at IS NULL;
 GET DIAGNOSTICS v_support = ROW_COUNT;
 UPDATE support.tickets SET resolution_breached_at=COALESCE(resolution_breached_at,now())
  WHERE status NOT IN ('resolved','closed','cancelled') AND resolution_due_at<now() AND resolution_breached_at IS NULL;
 v_support:=v_support+ (SELECT count(*)::int FROM support.tickets WHERE status NOT IN ('resolved','closed','cancelled') AND resolution_breached_at>=now()-interval '1 minute');
 INSERT INTO management.sla_breach_events(domain_code,tenant_id,entity_id,breach_type)
 SELECT 'SUPPORT',tenant_id,id,'FIRST_RESPONSE' FROM support.tickets WHERE first_response_breached_at>=now()-interval '1 minute'
 ON CONFLICT DO NOTHING;
 INSERT INTO management.sla_breach_events(domain_code,tenant_id,entity_id,breach_type)
 SELECT 'SUPPORT',tenant_id,id,'RESOLUTION' FROM support.tickets WHERE resolution_breached_at>=now()-interval '1 minute'
 ON CONFLICT DO NOTHING;
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'support.sla.breached','support_sla_breach',tenant_id::text||':'||entity_id::text||':'||breach_type,
  jsonb_build_object('tenantId',tenant_id,'ticketId',entity_id,'breachType',breach_type,'breachedAt',breached_at)
 FROM management.sla_breach_events WHERE domain_code='SUPPORT' AND breached_at>=now()-interval '1 minute'
 ON CONFLICT DO NOTHING;
 WITH metrics AS (
  SELECT tenant_id,
   count(*) FILTER(WHERE status NOT IN ('resolved','closed','cancelled'))::int AS open_tickets,
   count(*) FILTER(WHERE status NOT IN ('resolved','closed','cancelled') AND resolution_due_at<now())::int AS overdue_tickets,
   COALESCE(avg(satisfaction_score),0)::numeric AS avg_satisfaction,
   COALESCE(100.0*count(*) FILTER(WHERE status IN ('resolved','closed') AND (resolution_due_at IS NULL OR resolved_at<=resolution_due_at))/NULLIF(count(*) FILTER(WHERE status IN ('resolved','closed')),0),100)::numeric AS sla_pct
  FROM support.tickets GROUP BY tenant_id
 ), scores AS (
  SELECT tenant_id,open_tickets,overdue_tickets,avg_satisfaction,sla_pct,
   GREATEST(0,LEAST(100,round(100-(overdue_tickets*15)-(open_tickets*3)+(avg_satisfaction*2)+(sla_pct*.05))::int)) AS score
  FROM metrics
 )
 INSERT INTO support.customer_health(tenant_id,health_score,health_status,open_tickets,overdue_tickets,sla_compliance_pct,avg_satisfaction,details)
 SELECT s.tenant_id,s.score,CASE WHEN s.score>=75 THEN 'healthy' WHEN s.score>=45 THEN 'attention' ELSE 'at_risk' END,
  s.open_tickets,s.overdue_tickets,s.sla_pct,s.avg_satisfaction,jsonb_build_object('formulaVersion','1.0','source','scheduled_automation')
 FROM scores s WHERE NOT EXISTS(SELECT 1 FROM support.customer_health h WHERE h.tenant_id=s.tenant_id AND h.calculated_at>now()-interval '1 hour');
 GET DIAGNOSTICS v_health = ROW_COUNT;
 UPDATE support.satisfaction_surveys SET status='expired' WHERE status='pending' AND expires_at<now();
 GET DIAGNOSTICS v_surveys = ROW_COUNT;
 UPDATE quality.corrective_actions SET overdue_at=COALESCE(overdue_at,now()) WHERE status NOT IN ('completed','verified','cancelled') AND due_at<now() AND overdue_at IS NULL;
 GET DIAGNOSTICS v_quality = ROW_COUNT;
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'quality.action.overdue','corrective_action',id::text,jsonb_build_object('tenantId',tenant_id,'dueAt',due_at)
 FROM quality.corrective_actions WHERE overdue_at>=now()-interval '1 minute' ON CONFLICT DO NOTHING;
 WITH changed AS (UPDATE company_finance.entries SET status='overdue',updated_at=now() WHERE status IN ('approved','scheduled') AND due_date<current_date RETURNING id,entry_code)
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'finance.entry.overdue','finance_entry',id::text,jsonb_build_object('entryCode',entry_code) FROM changed ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_finance = ROW_COUNT;
 WITH changed AS (UPDATE hr.training_records SET status='expired' WHERE status IN ('assigned','in_progress') AND due_date<current_date RETURNING id,employee_id,title)
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'hr.training.expired','training',id::text,jsonb_build_object('employeeId',employee_id,'title',title) FROM changed ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_training = ROW_COUNT;
 WITH changed AS (UPDATE itsm.tickets SET sla_breached_at=COALESCE(sla_breached_at,now()),updated_at=now()
  WHERE status NOT IN ('resolved','closed','cancelled') AND resolution_due_at<now() AND sla_breached_at IS NULL RETURNING id,ticket_code)
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'itsm.ticket.sla_breached','itsm_ticket',id::text,jsonb_build_object('ticketCode',ticket_code) FROM changed ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_itsm = ROW_COUNT;
 UPDATE itsm.software_licenses SET status=CASE WHEN expires_on<current_date THEN 'expired' WHEN expires_on<=current_date+30 THEN 'expiring' ELSE 'active' END
 WHERE status<>'cancelled' AND expires_on IS NOT NULL;
 GET DIAGNOSTICS v_licenses = ROW_COUNT;
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'itsm.license.expiring','software_license',id::text,jsonb_build_object('productName',product_name,'vendor',vendor,'expiresOn',expires_on)
 FROM itsm.software_licenses WHERE status='expiring' AND expires_on BETWEEN current_date AND current_date+30
 ON CONFLICT DO NOTHING;
 INSERT INTO management.platform_outbox(event_type,aggregate_type,aggregate_id,payload)
 SELECT 'itsm.backup.failed','backup_job',id::text,jsonb_build_object('systemCode',system_code,'startedAt',started_at,'error',error_summary)
 FROM itsm.backup_jobs WHERE status='failed' AND started_at>=now()-interval '5 minutes'
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_backups = ROW_COUNT;
 RETURN jsonb_build_object('supportBreaches',v_support,'qualityActionsOverdue',v_quality,'financeEntriesOverdue',v_finance,
  'trainingExpired',v_training,'itsmSlaBreaches',v_itsm,'licensesReclassified',v_licenses,'failedBackupsQueued',v_backups,'partnerHealthSnapshots',v_health,'surveysExpired',v_surveys,'executedAt',now());
END $$;
ALTER FUNCTION management.run_due_automations() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION management.run_due_automations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION management.run_due_automations() TO orbe_app;

COMMIT;
