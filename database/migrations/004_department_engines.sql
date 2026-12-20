-- ORBE ERP 0.5.0 - Deterministic department engines
-- All money values are integer cents. No statutory tax/payroll rates are seeded here.
-- A legal rule pack must be sourced, reviewed, approved and activated before production calculation.
BEGIN;
CREATE SCHEMA IF NOT EXISTS engine;
CREATE SCHEMA IF NOT EXISTS tax;
CREATE SCHEMA IF NOT EXISTS accounting;
CREATE SCHEMA IF NOT EXISTS payroll;
CREATE SCHEMA IF NOT EXISTS corporate;

CREATE TABLE IF NOT EXISTS engine.rule_packs (
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  department_code text NOT NULL CHECK(department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE')),
  regime_code text NOT NULL DEFAULT 'GENERAL',
  jurisdiction_type text NOT NULL DEFAULT 'NATIONAL' CHECK(jurisdiction_type IN ('NATIONAL','FEDERAL','STATE','MUNICIPAL','EMPLOYER','CUSTOM')),
  jurisdiction_code text NOT NULL DEFAULT 'BR',
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','suspended','retired')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,code),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS engine.rule_versions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  rule_pack_id uuid NOT NULL,
  version_number integer NOT NULL CHECK(version_number > 0),
  valid_from date NOT NULL,
  valid_to date,
  rules_json jsonb NOT NULL,
  source_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','approved','active','retired','rejected')),
  created_by uuid NOT NULL,
  approved_by uuid,
  activated_by uuid,
  approved_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,rule_pack_id,version_number),
  FOREIGN KEY(tenant_id,rule_pack_id) REFERENCES engine.rule_packs(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,activated_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(valid_to IS NULL OR valid_to >= valid_from),
  CHECK(status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK(status <> 'active' OR (approved_by IS NOT NULL AND activated_by IS NOT NULL AND activated_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_one_active_rule_version ON engine.rule_versions(tenant_id,rule_pack_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS ix_rule_version_validity ON engine.rule_versions(tenant_id,rule_pack_id,status,valid_from,valid_to);

CREATE TABLE IF NOT EXISTS engine.executions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  department_code text NOT NULL CHECK(department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE')),
  engine_code text NOT NULL,
  rule_version_id uuid,
  work_item_id uuid,
  competence char(7),
  input_payload jsonb NOT NULL,
  result_payload jsonb NOT NULL,
  input_hash char(64) NOT NULL,
  result_hash char(64) NOT NULL,
  status text NOT NULL CHECK(status IN ('calculated','requires_review','approved','rejected','posted','superseded')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,rule_version_id) REFERENCES engine.rule_versions(tenant_id,id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(competence IS NULL OR competence ~ '^\d{4}-(0[1-9]|1[0-2])$')
);
CREATE INDEX IF NOT EXISTS ix_engine_exec_lookup ON engine.executions(tenant_id,department_code,competence,created_at DESC);

CREATE TABLE IF NOT EXISTS tax.assessments (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  execution_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL,
  regime_code text NOT NULL,
  jurisdiction_type text NOT NULL,
  jurisdiction_code text NOT NULL,
  total_tax_cents bigint NOT NULL,
  status text NOT NULL DEFAULT 'requires_review' CHECK(status IN ('draft','requires_review','approved','transmitted','cancelled')),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,execution_id),
  FOREIGN KEY(tenant_id,execution_id) REFERENCES engine.executions(tenant_id,id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(total_tax_cents >= 0)
);
CREATE INDEX IF NOT EXISTS ix_tax_assessment_status ON tax.assessments(tenant_id,status,competence DESC);

CREATE TABLE IF NOT EXISTS accounting.chart_of_accounts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  account_code text NOT NULL,
  account_name text NOT NULL,
  account_type text NOT NULL CHECK(account_type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE','COST','TRANSITORY')),
  normal_side text NOT NULL CHECK(normal_side IN ('DEBIT','CREDIT')),
  parent_account_code text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,account_code),
  FOREIGN KEY(tenant_id,parent_account_code) REFERENCES accounting.chart_of_accounts(tenant_id,account_code)
);
CREATE TABLE IF NOT EXISTS accounting.journal_entries (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  entry_number text NOT NULL,
  entry_date date NOT NULL,
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL,
  description text NOT NULL,
  source_type text NOT NULL DEFAULT 'manual',
  source_reference text,
  execution_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','validated','approved','posted','reversed')),
  total_debits_cents bigint NOT NULL DEFAULT 0,
  total_credits_cents bigint NOT NULL DEFAULT 0,
  created_by uuid NOT NULL,
  approved_by uuid,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,entry_number),
  FOREIGN KEY(tenant_id,execution_id) REFERENCES engine.executions(tenant_id,id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(total_debits_cents=total_credits_cents OR status IN ('draft','reversed'))
);
CREATE TABLE IF NOT EXISTS accounting.journal_lines (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  journal_entry_id uuid NOT NULL,
  line_number integer NOT NULL,
  account_code text NOT NULL,
  description text,
  debit_cents bigint NOT NULL DEFAULT 0,
  credit_cents bigint NOT NULL DEFAULT 0,
  document_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,journal_entry_id,line_number),
  FOREIGN KEY(tenant_id,journal_entry_id) REFERENCES accounting.journal_entries(tenant_id,id),
  FOREIGN KEY(tenant_id,account_code) REFERENCES accounting.chart_of_accounts(tenant_id,account_code),
  CHECK(debit_cents>=0 AND credit_cents>=0 AND ((debit_cents>0 AND credit_cents=0) OR (credit_cents>0 AND debit_cents=0)))
);
CREATE TABLE IF NOT EXISTS accounting.fixed_assets (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  asset_code text NOT NULL,
  description text NOT NULL,
  acquisition_date date NOT NULL,
  cost_cents bigint NOT NULL CHECK(cost_cents>=0),
  residual_cents bigint NOT NULL DEFAULT 0 CHECK(residual_cents>=0),
  useful_life_months integer NOT NULL CHECK(useful_life_months>0),
  accumulated_depreciation_cents bigint NOT NULL DEFAULT 0 CHECK(accumulated_depreciation_cents>=0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','disposed','impaired')),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,asset_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  CHECK(residual_cents<=cost_cents)
);
CREATE TABLE IF NOT EXISTS accounting.depreciation_runs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL,
  competence char(7) NOT NULL,
  execution_id uuid NOT NULL,
  depreciation_cents bigint NOT NULL CHECK(depreciation_cents>=0),
  accumulated_after_cents bigint NOT NULL CHECK(accumulated_after_cents>=0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,asset_id,competence),
  FOREIGN KEY(tenant_id,asset_id) REFERENCES accounting.fixed_assets(tenant_id,id),
  FOREIGN KEY(tenant_id,execution_id) REFERENCES engine.executions(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE TABLE IF NOT EXISTS accounting.reconciliation_runs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL,
  execution_id uuid,
  result_payload jsonb NOT NULL,
  status text NOT NULL CHECK(status IN ('reconciled','requires_review')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,execution_id) REFERENCES engine.executions(tenant_id,id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS payroll.employers (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  payroll_code text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,payroll_code), UNIQUE(tenant_id,establishment_id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS payroll.employees (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL,
  employee_code text NOT NULL,
  full_name_ciphertext bytea NOT NULL,
  cpf_ciphertext bytea NOT NULL,
  cpf_hash char(64) NOT NULL,
  admission_date date NOT NULL,
  termination_date date,
  monthly_salary_cents bigint NOT NULL CHECK(monthly_salary_cents>=0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','leave','terminated')),
  data_classification text NOT NULL DEFAULT 'sensitive' CHECK(data_classification='sensitive'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,employer_id,employee_code), UNIQUE(tenant_id,employer_id,cpf_hash),
  FOREIGN KEY(tenant_id,employer_id) REFERENCES payroll.employers(tenant_id,id),
  CHECK(termination_date IS NULL OR termination_date>=admission_date)
);
CREATE INDEX IF NOT EXISTS ix_payroll_employees_employer_status ON payroll.employees(tenant_id,employer_id,status);
CREATE TABLE IF NOT EXISTS payroll.runs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL,
  competence char(7) NOT NULL,
  run_type text NOT NULL CHECK(run_type IN ('MONTHLY','THIRTEENTH','VACATION','TERMINATION','PRO_LABORE','COMPLEMENTARY')),
  execution_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'calculated' CHECK(status IN ('calculated','requires_review','approved','closed','cancelled')),
  approved_by uuid,
  approved_at timestamptz,
  closed_at timestamptz,
  total_gross_cents bigint NOT NULL,
  total_deductions_cents bigint NOT NULL,
  total_net_cents bigint NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,execution_id),
  FOREIGN KEY(tenant_id,employer_id) REFERENCES payroll.employers(tenant_id,id),
  FOREIGN KEY(tenant_id,execution_id) REFERENCES engine.executions(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(total_gross_cents>=0 AND total_deductions_cents>=0 AND total_net_cents>=0)
);
CREATE TABLE IF NOT EXISTS payroll.run_items (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  payroll_run_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  result_payload jsonb NOT NULL,
  gross_cents bigint NOT NULL,
  deductions_cents bigint NOT NULL,
  net_cents bigint NOT NULL,
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,payroll_run_id,employee_id),
  FOREIGN KEY(tenant_id,payroll_run_id) REFERENCES payroll.runs(tenant_id,id),
  FOREIGN KEY(tenant_id,employee_id) REFERENCES payroll.employees(tenant_id,id),
  CHECK(gross_cents>=0 AND deductions_cents>=0 AND net_cents>=0)
);
CREATE TABLE IF NOT EXISTS payroll.employment_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL,
  event_code text NOT NULL,
  effective_date date NOT NULL,
  payload_ciphertext bytea NOT NULL,
  payload_hash char(64) NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','validated','approved','transmitted','rejected')),
  source_document_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,employee_id) REFERENCES payroll.employees(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE INDEX IF NOT EXISTS ix_payroll_runs_employer_competence ON payroll.runs(tenant_id,employer_id,competence DESC,status);
CREATE TABLE IF NOT EXISTS corporate.cases (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  case_code text NOT NULL,
  case_type text NOT NULL,
  opened_at date NOT NULL,
  execution_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'intake' CHECK(status IN ('intake','pending_documents','ready_review','protocolled','under_analysis','requirement','approved','rejected','closed','cancelled')),
  checklist_payload jsonb NOT NULL DEFAULT '[]'::jsonb,
  external_protocol text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,case_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,execution_id) REFERENCES engine.executions(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_corporate_cases_status ON corporate.cases(tenant_id,status,created_at DESC);
CREATE TABLE IF NOT EXISTS corporate.case_documents (
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL,
  document_id uuid NOT NULL,
  requirement_code text NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','validated','rejected')),
  validated_by uuid,
  validated_at timestamptz,
  PRIMARY KEY(tenant_id,case_id,document_id),
  FOREIGN KEY(tenant_id,case_id) REFERENCES corporate.cases(tenant_id,id),
  FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,validated_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE TABLE IF NOT EXISTS corporate.case_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  event_type text NOT NULL,
  description text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,case_id) REFERENCES corporate.cases(tenant_id,id),
  FOREIGN KEY(tenant_id,actor_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);


-- Immutable calculation/rule evidence: only controlled status transitions may update records.
CREATE OR REPLACE FUNCTION engine.guard_rule_version_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('approved','active','retired') AND (
    NEW.rules_json IS DISTINCT FROM OLD.rules_json OR
    NEW.source_references IS DISTINCT FROM OLD.source_references OR
    NEW.valid_from IS DISTINCT FROM OLD.valid_from OR
    NEW.version_number IS DISTINCT FROM OLD.version_number OR
    NEW.rule_pack_id IS DISTINCT FROM OLD.rule_pack_id
  ) THEN
    RAISE EXCEPTION 'Approved rule version content and source references are immutable.';
  END IF;
  IF OLD.status='retired' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Retired rule versions are immutable.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_rule_version_mutation ON engine.rule_versions;
CREATE TRIGGER trg_guard_rule_version_mutation BEFORE UPDATE ON engine.rule_versions FOR EACH ROW EXECUTE FUNCTION engine.guard_rule_version_mutation();

CREATE OR REPLACE FUNCTION engine.guard_execution_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.department_code IS DISTINCT FROM OLD.department_code OR NEW.engine_code IS DISTINCT FROM OLD.engine_code OR
     NEW.rule_version_id IS DISTINCT FROM OLD.rule_version_id OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id OR
     NEW.competence IS DISTINCT FROM OLD.competence OR NEW.input_payload IS DISTINCT FROM OLD.input_payload OR
     NEW.result_payload IS DISTINCT FROM OLD.result_payload OR NEW.input_hash IS DISTINCT FROM OLD.input_hash OR
     NEW.result_hash IS DISTINCT FROM OLD.result_hash OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Engine execution inputs, outputs and hashes are immutable.';
  END IF;
  IF OLD.status IN ('approved','rejected','posted','superseded') AND NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status='approved' AND NEW.status='posted') THEN
    RAISE EXCEPTION 'Finalized engine execution status is immutable.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_execution_mutation ON engine.executions;
CREATE TRIGGER trg_guard_execution_mutation BEFORE UPDATE ON engine.executions FOR EACH ROW EXECUTE FUNCTION engine.guard_execution_mutation();

CREATE OR REPLACE FUNCTION engine.guard_posted_journal_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='posted' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Posted journal entries are immutable; use a reversal entry.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_posted_journal_mutation ON accounting.journal_entries;
CREATE TRIGGER trg_guard_posted_journal_mutation BEFORE UPDATE ON accounting.journal_entries FOR EACH ROW EXECUTE FUNCTION engine.guard_posted_journal_mutation();

CREATE OR REPLACE FUNCTION engine.guard_closed_payroll_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='closed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Closed payroll runs are immutable; create a complementary or correction run.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_closed_payroll_mutation ON payroll.runs;
CREATE TRIGGER trg_guard_closed_payroll_mutation BEFORE UPDATE ON payroll.runs FOR EACH ROW EXECUTE FUNCTION engine.guard_closed_payroll_mutation();


CREATE OR REPLACE FUNCTION engine.reject_immutable_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'This record is immutable; create a new version or correction record.';
END $$;
DROP TRIGGER IF EXISTS trg_journal_lines_immutable ON accounting.journal_lines;
CREATE TRIGGER trg_journal_lines_immutable BEFORE UPDATE OR DELETE ON accounting.journal_lines FOR EACH ROW EXECUTE FUNCTION engine.reject_immutable_row_change();
DROP TRIGGER IF EXISTS trg_payroll_run_items_immutable ON payroll.run_items;
CREATE TRIGGER trg_payroll_run_items_immutable BEFORE UPDATE OR DELETE ON payroll.run_items FOR EACH ROW EXECUTE FUNCTION engine.reject_immutable_row_change();

CREATE OR REPLACE FUNCTION engine.guard_employment_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.employee_id IS DISTINCT FROM OLD.employee_id OR
     NEW.event_code IS DISTINCT FROM OLD.event_code OR NEW.effective_date IS DISTINCT FROM OLD.effective_date OR
     NEW.payload_ciphertext IS DISTINCT FROM OLD.payload_ciphertext OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash OR
     NEW.source_document_id IS DISTINCT FROM OLD.source_document_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Employment event payload and origin are immutable.';
  END IF;
  IF OLD.status IN ('approved','transmitted','rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Finalized employment event status is immutable.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_employment_event_mutation ON payroll.employment_events;
CREATE TRIGGER trg_guard_employment_event_mutation BEFORE UPDATE ON payroll.employment_events FOR EACH ROW EXECUTE FUNCTION engine.guard_employment_event_mutation();

-- Tenant isolation for every tenant-owned table.
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY[
  'engine.rule_packs'::regclass,'engine.rule_versions'::regclass,'engine.executions'::regclass,
  'tax.assessments'::regclass,'accounting.chart_of_accounts'::regclass,'accounting.journal_entries'::regclass,
  'accounting.journal_lines'::regclass,'accounting.fixed_assets'::regclass,'accounting.depreciation_runs'::regclass,'accounting.reconciliation_runs'::regclass,
  'payroll.employers'::regclass,'payroll.employees'::regclass,'payroll.runs'::regclass,'payroll.run_items'::regclass,'payroll.employment_events'::regclass,
  'corporate.cases'::regclass,'corporate.case_documents'::regclass,'corporate.case_events'::regclass
 ] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_active_member ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
 END LOOP;
END $$;

INSERT INTO core.permissions(code,description) VALUES
 ('engine.rules.read','Consultar pacotes de regras e versões'),('engine.rules.manage','Cadastrar e aprovar pacotes de regras'),
 ('fiscal.engine.calculate','Executar motor fiscal'),('fiscal.assessment.read','Consultar apurações fiscais'),
 ('accounting.engine.calculate','Executar motor contábil'),('accounting.chart.manage','Gerenciar plano de contas'),('accounting.journal.manage','Criar e validar lançamentos contábeis'),('accounting.journal.read','Consultar lançamentos contábeis'),('accounting.journal.approve','Aprovar lançamentos contábeis'),('accounting.journal.post','Contabilizar lançamentos aprovados'),('accounting.asset.manage','Gerenciar ativo imobilizado'),
 ('accounting.reconciliation.manage','Executar conciliações contábeis'),('payroll.engine.calculate','Executar motor de folha'),
 ('payroll.employer.manage','Gerenciar empregadores de folha'),('payroll.employee.manage','Gerenciar cadastros de empregados'),('payroll.event.manage','Gerenciar eventos contratuais de empregados'),('payroll.run.read','Consultar folhas calculadas'),
 ('corporate.case.manage','Gerenciar processos societários'),('corporate.case.read','Consultar processos societários'),('corporate.case.document.review','Revisar documentos societários'),('tax.assessment.approve','Aprovar apurações fiscais'),('payroll.run.approve','Aprovar folhas calculadas'),('payroll.run.close','Fechar folhas aprovadas')
ON CONFLICT(code) DO NOTHING;

-- Management roles can administer rule packs; department roles can calculate within their own department.
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-manager','orbe-coordinator') AND p.code IN ('engine.rules.read','engine.rules.manage','fiscal.engine.calculate','fiscal.assessment.read','accounting.engine.calculate','accounting.chart.manage','accounting.journal.manage','accounting.journal.read','accounting.journal.approve','accounting.journal.post','accounting.asset.manage','accounting.reconciliation.manage','payroll.engine.calculate','payroll.employer.manage','payroll.employee.manage','payroll.event.manage','payroll.run.read','corporate.case.manage','corporate.case.read','corporate.case.document.review','tax.assessment.approve','payroll.run.approve','payroll.run.close')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE (r.code='orbe-analyst' AND p.code IN ('engine.rules.read','fiscal.engine.calculate','fiscal.assessment.read','accounting.engine.calculate','accounting.journal.manage','accounting.journal.read','accounting.reconciliation.manage','payroll.engine.calculate','payroll.event.manage','payroll.run.read','corporate.case.manage','corporate.case.read','corporate.case.document.review'))
   OR (r.code='orbe-reviewer' AND p.code IN ('engine.rules.read','fiscal.assessment.read','tax.assessment.approve','payroll.run.read','payroll.run.approve','corporate.case.read','corporate.case.document.review','accounting.engine.calculate','accounting.journal.approve','accounting.journal.read','accounting.reconciliation.manage'))
ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA engine,tax,accounting,payroll,corporate TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON engine.rule_packs,engine.rule_versions,engine.executions TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON tax.assessments TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON accounting.chart_of_accounts,accounting.journal_entries,accounting.journal_lines,accounting.fixed_assets,accounting.depreciation_runs,accounting.reconciliation_runs TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON payroll.employers,payroll.employees,payroll.runs,payroll.run_items,payroll.employment_events TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON corporate.cases,corporate.case_documents,corporate.case_events TO orbe_app;
GRANT EXECUTE ON FUNCTION core.current_tenant_id(),core.current_user_id(),core.has_active_tenant_membership(uuid) TO orbe_app;
COMMIT;
