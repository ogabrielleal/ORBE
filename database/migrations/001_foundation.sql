-- ORBE ERP | Foundation schema
-- Migration: 001_foundation
-- PostgreSQL 19 | Shared schema with tenant_id + Row-Level Security.
-- Run as postgres (or another migration administrator); this file SET ROLEs to orbe_owner.

BEGIN;
SET ROLE orbe_owner;

CREATE SCHEMA IF NOT EXISTS core AUTHORIZATION orbe_owner;
CREATE SCHEMA IF NOT EXISTS crm AUTHORIZATION orbe_owner;
CREATE SCHEMA IF NOT EXISTS ops AUTHORIZATION orbe_owner;
CREATE SCHEMA IF NOT EXISTS docs AUTHORIZATION orbe_owner;
CREATE SCHEMA IF NOT EXISTS integration AUTHORIZATION orbe_owner;
CREATE SCHEMA IF NOT EXISTS finance AUTHORIZATION orbe_owner;
CREATE SCHEMA IF NOT EXISTS audit AUTHORIZATION orbe_owner;

CREATE OR REPLACE FUNCTION core.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION core.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

-- Global identity table. The API can resolve a verified OIDC subject to one internal user.
-- Do not expose this table through a general-purpose list endpoint.
CREATE TABLE IF NOT EXISTS core.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    idp_subject text NOT NULL UNIQUE,
    email text NOT NULL,
    full_name text NOT NULL,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('invited', 'active', 'blocked', 'disabled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email_lower ON core.users (lower(email));

ALTER TABLE core.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_self_read ON core.users
    FOR SELECT
    USING (id = core.current_user_id());

-- A non-login, BYPASSRLS owner can resolve exactly one OIDC subject.
-- The runtime role can execute this function but cannot list the global user table.
GRANT USAGE, CREATE ON SCHEMA core TO orbe_identity_owner;
GRANT SELECT ON core.users TO orbe_identity_owner;
RESET ROLE;
SET ROLE orbe_identity_owner;
CREATE OR REPLACE FUNCTION core.resolve_identity(p_subject text)
RETURNS TABLE (id uuid, email text, full_name text, status text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, core
AS $$
    SELECT u.id, u.email, u.full_name, u.status
      FROM core.users u
     WHERE u.idp_subject = p_subject
     LIMIT 1
$$;
REVOKE ALL ON FUNCTION core.resolve_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.resolve_identity(text) TO orbe_app;
RESET ROLE;
SET ROLE orbe_owner;

CREATE TABLE IF NOT EXISTS core.tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    legal_name text NOT NULL,
    trade_name text,
    cnpj varchar(14),
    deployment_mode text NOT NULL DEFAULT 'shared'
        CHECK (deployment_mode IN ('shared', 'dedicated')),
    deployment_key text,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'suspended', 'closed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (cnpj IS NULL OR cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_tenants_deployment_key
    ON core.tenants (deployment_key) WHERE deployment_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS core.tenant_memberships (
    tenant_id uuid NOT NULL REFERENCES core.tenants(id),
    user_id uuid NOT NULL REFERENCES core.users(id),
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
    joined_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS ix_memberships_user_status
    ON core.tenant_memberships (user_id, status, tenant_id);

CREATE TABLE IF NOT EXISTS core.roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    scope text NOT NULL CHECK (scope IN ('platform', 'tenant', 'department')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    description text NOT NULL
);

CREATE TABLE IF NOT EXISTS core.role_permissions (
    role_id uuid NOT NULL REFERENCES core.roles(id),
    permission_id uuid NOT NULL REFERENCES core.permissions(id),
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS core.membership_roles (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role_id uuid NOT NULL REFERENCES core.roles(id),
    department_code text NOT NULL DEFAULT 'ALL',
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id, role_id, department_code),
    FOREIGN KEY (tenant_id, user_id)
        REFERENCES core.tenant_memberships(tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS crm.client_accounts (
    tenant_id uuid NOT NULL REFERENCES core.tenants(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    legal_name text NOT NULL,
    trade_name text,
    external_code text,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive', 'onboarding', 'offboarding')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, external_code)
);

CREATE TABLE IF NOT EXISTS core.establishments (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    client_account_id uuid NOT NULL,
    cnpj varchar(14) NOT NULL CHECK (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
    legal_name text NOT NULL,
    trade_name text,
    tax_regime_code text,
    state char(2),
    municipality_code varchar(7),
    state_registration text,
    municipal_registration text,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive', 'onboarding', 'offboarding')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, cnpj),
    FOREIGN KEY (tenant_id, client_account_id)
        REFERENCES crm.client_accounts(tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_establishments_account
    ON core.establishments (tenant_id, client_account_id);

CREATE TABLE IF NOT EXISTS core.service_catalog (
    code text PRIMARY KEY,
    name text NOT NULL,
    department_code text NOT NULL,
    description text,
    active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS core.contracts (
    tenant_id uuid NOT NULL REFERENCES core.tenants(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    contract_number text NOT NULL,
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'active', 'suspended', 'expired', 'terminated')),
    starts_on date,
    ends_on date,
    pricing_model text NOT NULL DEFAULT 'fixed'
        CHECK (pricing_model IN ('fixed', 'per_entity', 'per_employee', 'per_document', 'per_event', 'hourly', 'project', 'hybrid')),
    sla_policy jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, contract_number),
    CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS core.contract_services (
    tenant_id uuid NOT NULL,
    contract_id uuid NOT NULL,
    service_code text NOT NULL REFERENCES core.service_catalog(code),
    unit_code text NOT NULL,
    unit_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    contracted_quantity numeric(14,3),
    active boolean NOT NULL DEFAULT true,
    service_config jsonb NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (tenant_id, contract_id, service_code),
    FOREIGN KEY (tenant_id, contract_id)
        REFERENCES core.contracts(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS ops.process_definitions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    department_code text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.process_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    process_definition_id uuid NOT NULL REFERENCES ops.process_definitions(id),
    version_number integer NOT NULL CHECK (version_number > 0),
    process_config jsonb NOT NULL DEFAULT '{}'::jsonb,
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (process_definition_id, version_number)
);

CREATE TABLE IF NOT EXISTS ops.work_items (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    establishment_id uuid NOT NULL,
    contract_id uuid,
    process_version_id uuid NOT NULL REFERENCES ops.process_versions(id),
    work_code text NOT NULL,
    title text NOT NULL,
    competence char(7),
    status text NOT NULL DEFAULT 'received'
        CHECK (status IN ('received', 'triage', 'waiting_partner', 'waiting_approval', 'in_progress', 'in_review', 'correction', 'approved', 'delivered', 'completed', 'cancelled')),
    priority text NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'critical')),
    source_channel text NOT NULL DEFAULT 'portal',
    received_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz,
    started_at timestamptz,
    delivered_at timestamptz,
    created_by uuid REFERENCES core.users(id),
    idempotency_key text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, work_code),
    UNIQUE (tenant_id, idempotency_key),
    FOREIGN KEY (tenant_id, establishment_id)
        REFERENCES core.establishments(tenant_id, id),
    FOREIGN KEY (tenant_id, contract_id)
        REFERENCES core.contracts(tenant_id, id),
    CHECK (competence IS NULL OR competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
CREATE INDEX IF NOT EXISTS ix_work_items_queue
    ON ops.work_items (tenant_id, status, due_at);
CREATE INDEX IF NOT EXISTS ix_work_items_establishment_competence
    ON ops.work_items (tenant_id, establishment_id, competence);

CREATE TABLE IF NOT EXISTS ops.task_assignments (
    tenant_id uuid NOT NULL,
    work_item_id uuid NOT NULL,
    user_id uuid NOT NULL,
    assignment_type text NOT NULL
        CHECK (assignment_type IN ('executor', 'reviewer', 'approver', 'observer')),
    assigned_at timestamptz NOT NULL DEFAULT now(),
    assigned_by uuid REFERENCES core.users(id),
    PRIMARY KEY (tenant_id, work_item_id, user_id, assignment_type),
    FOREIGN KEY (tenant_id, work_item_id)
        REFERENCES ops.work_items(tenant_id, id),
    FOREIGN KEY (tenant_id, user_id)
        REFERENCES core.tenant_memberships(tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS ops.work_item_status_history (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    work_item_id uuid NOT NULL,
    old_status text,
    new_status text NOT NULL,
    changed_by uuid REFERENCES core.users(id),
    reason text,
    changed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    FOREIGN KEY (tenant_id, work_item_id)
        REFERENCES ops.work_items(tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_work_item_history
    ON ops.work_item_status_history (tenant_id, work_item_id, changed_at);

CREATE TABLE IF NOT EXISTS ops.obligations (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    establishment_id uuid NOT NULL,
    obligation_code text NOT NULL,
    competence char(7) NOT NULL CHECK (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    due_at timestamptz,
    status text NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'waiting_partner', 'completed', 'not_applicable', 'cancelled')),
    work_item_id uuid,
    source_reference text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, establishment_id, obligation_code, competence),
    FOREIGN KEY (tenant_id, establishment_id)
        REFERENCES core.establishments(tenant_id, id),
    FOREIGN KEY (tenant_id, work_item_id)
        REFERENCES ops.work_items(tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_obligations_due
    ON ops.obligations (tenant_id, status, due_at);

CREATE TABLE IF NOT EXISTS docs.documents (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    storage_key text NOT NULL,
    file_name text NOT NULL,
    media_type text NOT NULL,
    byte_size bigint NOT NULL CHECK (byte_size >= 0),
    sha256 char(64) NOT NULL,
    classification text NOT NULL DEFAULT 'internal'
        CHECK (classification IN ('public', 'internal', 'confidential', 'sensitive')),
    uploaded_by uuid REFERENCES core.users(id),
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    retention_until date,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'quarantined', 'archived', 'deleted')),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, storage_key)
);

CREATE TABLE IF NOT EXISTS docs.work_item_documents (
    tenant_id uuid NOT NULL,
    work_item_id uuid NOT NULL,
    document_id uuid NOT NULL,
    relation_type text NOT NULL DEFAULT 'input'
        CHECK (relation_type IN ('input', 'output', 'evidence', 'supporting')),
    linked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, work_item_id, document_id, relation_type),
    FOREIGN KEY (tenant_id, work_item_id)
        REFERENCES ops.work_items(tenant_id, id),
    FOREIGN KEY (tenant_id, document_id)
        REFERENCES docs.documents(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS integration.connections (
    tenant_id uuid NOT NULL REFERENCES core.tenants(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    provider_code text NOT NULL,
    display_name text NOT NULL,
    status text NOT NULL DEFAULT 'inactive'
        CHECK (status IN ('active', 'inactive', 'error', 'suspended')),
    secret_reference text,
    config jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS integration.runs (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    connection_id uuid NOT NULL,
    operation_code text NOT NULL,
    idempotency_key text NOT NULL,
    status text NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'dead_letter', 'cancelled')),
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    started_at timestamptz,
    finished_at timestamptz,
    error_summary text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, connection_id, idempotency_key),
    FOREIGN KEY (tenant_id, connection_id)
        REFERENCES integration.connections(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS finance.invoices (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    contract_id uuid NOT NULL,
    invoice_number text NOT NULL,
    issue_date date NOT NULL,
    due_date date,
    amount numeric(14,2) NOT NULL CHECK (amount >= 0),
    currency char(3) NOT NULL DEFAULT 'BRL',
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'issued', 'sent', 'partially_paid', 'paid', 'overdue', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, invoice_number),
    FOREIGN KEY (tenant_id, contract_id)
        REFERENCES core.contracts(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS audit.events (
    tenant_id uuid NOT NULL REFERENCES core.tenants(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    actor_user_id uuid REFERENCES core.users(id),
    action_code text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    request_id text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_audit_entity
    ON audit.events (tenant_id, entity_type, entity_id, occurred_at);

CREATE TABLE IF NOT EXISTS integration.outbox_events (
    tenant_id uuid NOT NULL REFERENCES core.tenants(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    event_type text NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id text NOT NULL,
    payload jsonb NOT NULL,
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'published', 'failed')),
    attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    PRIMARY KEY (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS ix_outbox_pending
    ON integration.outbox_events (status, created_at);

CREATE TABLE IF NOT EXISTS core.support_grants (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    approved_by uuid NOT NULL REFERENCES core.users(id),
    reason text NOT NULL,
    starts_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    FOREIGN KEY (tenant_id, user_id)
        REFERENCES core.tenant_memberships(tenant_id, user_id),
    CHECK (expires_at > starts_at)
);

-- Minimal reference data. The catalog is global; tenant-specific service availability
-- is controlled by contract_services and the service catalog active flag.
INSERT INTO core.roles (code, name, scope) VALUES
    ('platform-admin', 'ORBE Platform Administrator', 'platform'),
    ('orbe-manager', 'ORBE Internal Manager', 'platform'),
    ('partner-admin', 'Partner Tenant Administrator', 'tenant'),
    ('partner-operator', 'Partner Tenant Operator', 'tenant'),
    ('orbe-coordinator', 'ORBE Department Coordinator', 'department'),
    ('orbe-analyst', 'ORBE Analyst', 'department'),
    ('orbe-reviewer', 'ORBE Reviewer', 'department')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.permissions (code, description) VALUES
    ('tenant.read', 'Read the active tenant context'),
    ('portfolio.read', 'Read client accounts and establishments'),
    ('portfolio.write', 'Create and update client accounts and establishments'),
    ('workflow.read', 'Read assigned work items'),
    ('workflow.execute', 'Execute assigned work items'),
    ('workflow.review', 'Review and approve work items'),
    ('documents.read', 'Read authorized documents'),
    ('documents.write', 'Upload and link authorized documents'),
    ('billing.read', 'Read ORBE billing information'),
    ('identity.manage', 'Manage users and memberships')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.code = 'partner-admin'
   AND p.code IN ('tenant.read', 'portfolio.read', 'portfolio.write', 'workflow.read', 'workflow.execute', 'workflow.review', 'documents.read', 'documents.write', 'billing.read', 'identity.manage')
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.code = 'partner-operator'
   AND p.code IN ('tenant.read', 'portfolio.read', 'workflow.read', 'documents.read')
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.code = 'orbe-manager'
   AND p.code IN ('tenant.read', 'portfolio.read', 'portfolio.write', 'workflow.read', 'workflow.execute', 'workflow.review', 'documents.read', 'documents.write', 'billing.read', 'identity.manage')
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.code = 'orbe-coordinator'
   AND p.code IN ('tenant.read', 'portfolio.read', 'workflow.read', 'workflow.execute', 'workflow.review', 'documents.read', 'documents.write')
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.code = 'orbe-analyst'
   AND p.code IN ('tenant.read', 'workflow.read', 'workflow.execute', 'documents.read', 'documents.write')
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.code = 'orbe-reviewer'
   AND p.code IN ('tenant.read', 'workflow.read', 'workflow.review', 'documents.read')
ON CONFLICT DO NOTHING;

INSERT INTO core.service_catalog (code, name, department_code, description) VALUES
    ('FISCAL', 'Fiscal', 'FISCAL', 'Fiscal back-office production services'),
    ('ACCOUNTING', 'Contabil', 'ACCOUNTING', 'Accounting back-office production services'),
    ('PAYROLL', 'Departamento Pessoal', 'PAYROLL', 'Payroll and labor administration services'),
    ('CORPORATE', 'Societario', 'CORPORATE', 'Corporate registration and legalization services'),
    ('BPO_FINANCE', 'BPO Financeiro', 'FINANCE', 'Financial operations outsourcing')
ON CONFLICT (code) DO NOTHING;

INSERT INTO ops.process_definitions (code, name, department_code) VALUES
    ('FIS-001', 'Recebimento e protocolo fiscal', 'FISCAL'),
    ('CON-001', 'Recebimento e protocolo contabil', 'ACCOUNTING'),
    ('DP-001', 'Recebimento de movimentacoes de pessoal', 'PAYROLL')
ON CONFLICT (code) DO NOTHING;

-- RLS helper policies. The tenant context is transaction-local in the API.
-- Membership is checked again inside each tenant-scoped RLS policy. This prevents
-- a caller from gaining access merely by setting app.tenant_id to another UUID.
ALTER TABLE core.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.tenant_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_self_read ON core.tenant_memberships
    FOR SELECT
    USING (user_id = core.current_user_id());

CREATE OR REPLACE FUNCTION core.has_active_tenant_membership(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM core.tenant_memberships m
         WHERE m.tenant_id = p_tenant_id
           AND m.user_id = core.current_user_id()
           AND m.status = 'active'
    )
$$;

ALTER TABLE core.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenants_member_read ON core.tenants
    FOR SELECT
    USING (status = 'active' AND core.has_active_tenant_membership(id));

ALTER TABLE core.membership_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.membership_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_roles_self_read ON core.membership_roles
    FOR SELECT
    USING (
      tenant_id = core.current_tenant_id()
      AND user_id = core.current_user_id()
      AND core.has_active_tenant_membership(tenant_id)
    );

DO $$
DECLARE
    tbl regclass;
    tbls regclass[] := ARRAY[
        'crm.client_accounts'::regclass,
        'core.establishments'::regclass,
        'core.contracts'::regclass,
        'core.contract_services'::regclass,
        'ops.work_items'::regclass,
        'ops.task_assignments'::regclass,
        'ops.work_item_status_history'::regclass,
        'ops.obligations'::regclass,
        'docs.documents'::regclass,
        'docs.work_item_documents'::regclass,
        'integration.connections'::regclass,
        'integration.runs'::regclass,
        'finance.invoices'::regclass,
        'audit.events'::regclass,
        'integration.outbox_events'::regclass,
        'core.support_grants'::regclass
    ];
BEGIN
    FOREACH tbl IN ARRAY tbls LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format(
          'CREATE POLICY tenant_isolation ON %s USING (tenant_id = core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id = core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',
          tbl
        );
    END LOOP;
END $$;

-- Global catalogs are readable by the API but cannot be changed through the runtime role.
GRANT USAGE ON SCHEMA core, crm, ops, docs, integration, finance, audit TO orbe_app;
GRANT SELECT ON core.tenants, core.tenant_memberships,
    core.roles, core.permissions, core.role_permissions, core.membership_roles, core.service_catalog,
    ops.process_definitions, ops.process_versions TO orbe_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON crm.client_accounts,
    core.establishments, core.contracts, core.contract_services,
    ops.work_items, ops.task_assignments, ops.obligations,
    docs.documents, docs.work_item_documents,
    integration.connections, integration.runs, finance.invoices TO orbe_app;
GRANT SELECT ON core.support_grants TO orbe_app;

GRANT SELECT, INSERT ON ops.work_item_status_history, audit.events TO orbe_app;
GRANT SELECT, INSERT, UPDATE ON integration.outbox_events TO orbe_app;
GRANT EXECUTE ON FUNCTION core.current_tenant_id(), core.current_user_id(), core.has_active_tenant_membership(uuid) TO orbe_app;

ALTER DEFAULT PRIVILEGES FOR ROLE orbe_owner IN SCHEMA core
    GRANT SELECT ON TABLES TO orbe_app;
ALTER DEFAULT PRIVILEGES FOR ROLE orbe_owner IN SCHEMA crm, ops, docs, integration, finance, audit
    GRANT SELECT ON TABLES TO orbe_app;

RESET ROLE;
COMMIT;

-- Extensible operational records for registered module resources. Domain-critical
-- accounting/payroll/tax facts must graduate to normalized tables before production.
CREATE TABLE core.module_records (
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  module_slug text NOT NULL,
  resource_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES core.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  CHECK (module_slug ~ '^[a-z0-9-]+$'),
  CHECK (resource_key ~ '^[a-z0-9-]+$')
);
CREATE INDEX ix_module_records_lookup ON core.module_records(tenant_id,module_slug,resource_key,created_at DESC);
ALTER TABLE core.module_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.module_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON core.module_records USING (tenant_id=core.current_tenant_id()) WITH CHECK (tenant_id=core.current_tenant_id());
