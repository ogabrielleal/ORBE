-- ORBE ERP 0.14.0 — P3 completion: collective agreements and salary history.
-- Legal values are configuration-driven; no statutory percentages are seeded here.
BEGIN;

ALTER TABLE payroll.employees ADD COLUMN IF NOT EXISTS category_code text;
CREATE INDEX IF NOT EXISTS ix_payroll_employees_category ON payroll.employees(tenant_id,employer_id,category_code,status);

CREATE TABLE IF NOT EXISTS payroll.collective_agreements (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL,
  agreement_code text NOT NULL,
  instrument_type text NOT NULL CHECK (instrument_type IN ('CCT','ACT','POLICY')),
  union_name text NOT NULL,
  category_code text NOT NULL,
  registration_number text,
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  base_date date NOT NULL,
  source_document_id uuid NOT NULL,
  rules_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rules_json)='object'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','active','suspended','expired')),
  created_by uuid NOT NULL,
  approved_by uuid,
  activated_by uuid,
  approved_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,employer_id,agreement_code),
  FOREIGN KEY (tenant_id,employer_id) REFERENCES payroll.employers(tenant_id,id),
  FOREIGN KEY (tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,activated_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK (valid_to >= valid_from),
  CHECK (base_date >= valid_from AND base_date <= valid_to),
  CHECK (approved_by IS NULL OR approved_by <> created_by)
);
CREATE INDEX IF NOT EXISTS ix_payroll_collective_agreements_active
  ON payroll.collective_agreements(tenant_id,employer_id,category_code,valid_from,valid_to,status);

CREATE TABLE IF NOT EXISTS payroll.salary_adjustments (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  agreement_id uuid NOT NULL,
  effective_date date NOT NULL,
  old_salary_cents bigint NOT NULL CHECK (old_salary_cents >= 0),
  new_salary_cents bigint NOT NULL CHECK (new_salary_cents > old_salary_cents),
  adjustment_bps integer NOT NULL CHECK (adjustment_bps >= 0),
  service_months integer NOT NULL CHECK (service_months >= 0),
  applied_progressions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(applied_progressions)='array'),
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','applied','rejected')),
  created_by uuid NOT NULL,
  approved_by uuid,
  applied_by uuid,
  approved_at timestamptz,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,employee_id,agreement_id),
  FOREIGN KEY (tenant_id,employer_id) REFERENCES payroll.employers(tenant_id,id),
  FOREIGN KEY (tenant_id,employee_id) REFERENCES payroll.employees(tenant_id,id),
  FOREIGN KEY (tenant_id,agreement_id) REFERENCES payroll.collective_agreements(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,applied_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  CHECK (applied_by IS NULL OR applied_by <> approved_by)
);
CREATE INDEX IF NOT EXISTS ix_payroll_salary_adjustments_effective
  ON payroll.salary_adjustments(tenant_id,employer_id,effective_date,status);

-- Enforce tenant membership for all new payroll records.
DO $$ DECLARE t regclass; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'payroll.collective_agreements'::regclass,
    'payroll.salary_adjustments'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_active_member ON %s',t);
    EXECUTE format('CREATE POLICY tenant_active_member ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_boundary_restrictive ON %s',t);
    EXECUTE format('CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION payroll.guard_collective_agreement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (
    (OLD.status='draft' AND NEW.status IN ('draft','approved')) OR
    (OLD.status='approved' AND NEW.status IN ('approved','active')) OR
    (OLD.status='active' AND NEW.status IN ('active','suspended','expired')) OR
    (OLD.status='suspended' AND NEW.status IN ('suspended','active','expired')) OR
    (OLD.status='expired' AND NEW.status='expired')
  ) THEN RAISE EXCEPTION 'Invalid collective agreement status transition: % -> %', OLD.status, NEW.status; END IF;
  IF NEW.status='approved' AND NEW.approved_by IS NULL THEN RAISE EXCEPTION 'Approved collective agreements require approved_by.'; END IF;
  IF NEW.status='active' AND (NEW.activated_by IS NULL OR NEW.approved_by IS NULL) THEN RAISE EXCEPTION 'Active collective agreements require independent approval and activation.'; END IF;
  IF (OLD.status IN ('approved','active','suspended','expired') OR NEW.status IN ('approved','active','suspended','expired')) AND (
    NEW.employer_id IS DISTINCT FROM OLD.employer_id OR
    NEW.agreement_code IS DISTINCT FROM OLD.agreement_code OR
    NEW.instrument_type IS DISTINCT FROM OLD.instrument_type OR
    NEW.union_name IS DISTINCT FROM OLD.union_name OR
    NEW.category_code IS DISTINCT FROM OLD.category_code OR
    NEW.valid_from IS DISTINCT FROM OLD.valid_from OR
    NEW.valid_to IS DISTINCT FROM OLD.valid_to OR
    NEW.base_date IS DISTINCT FROM OLD.base_date OR
    NEW.rules_json IS DISTINCT FROM OLD.rules_json OR
    NEW.source_document_id IS DISTINCT FROM OLD.source_document_id OR
    NEW.created_by IS DISTINCT FROM OLD.created_by OR
    NEW.approved_by IS DISTINCT FROM OLD.approved_by OR
    (OLD.status IN ('active','suspended','expired') AND NEW.activated_by IS DISTINCT FROM OLD.activated_by)
  ) THEN RAISE EXCEPTION 'Approved collective agreement content is immutable; create a new agreement version.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_collective_agreement_mutation ON payroll.collective_agreements;
CREATE TRIGGER trg_guard_collective_agreement_mutation BEFORE UPDATE ON payroll.collective_agreements
FOR EACH ROW EXECUTE FUNCTION payroll.guard_collective_agreement_mutation();

CREATE OR REPLACE FUNCTION payroll.validate_salary_adjustment_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE agreement payroll.collective_agreements%ROWTYPE;
DECLARE employee payroll.employees%ROWTYPE;
BEGIN
  SELECT * INTO agreement FROM payroll.collective_agreements WHERE tenant_id=NEW.tenant_id AND id=NEW.agreement_id;
  IF NOT FOUND OR agreement.status<>'active' THEN RAISE EXCEPTION 'An active collective agreement is required for a salary adjustment.'; END IF;
  SELECT * INTO employee FROM payroll.employees WHERE tenant_id=NEW.tenant_id AND id=NEW.employee_id;
  IF NOT FOUND OR employee.employer_id<>NEW.employer_id OR agreement.employer_id<>NEW.employer_id THEN RAISE EXCEPTION 'Salary adjustment employee, employer and agreement must match.'; END IF;
  IF employee.status='terminated' OR employee.category_code IS NULL OR upper(employee.category_code)<>upper(agreement.category_code) THEN RAISE EXCEPTION 'Employee labor category must match the active collective agreement.'; END IF;
  IF NEW.effective_date<agreement.valid_from OR NEW.effective_date>agreement.valid_to THEN RAISE EXCEPTION 'Salary adjustment effective date is outside agreement validity.'; END IF;
  IF NEW.old_salary_cents<>employee.monthly_salary_cents THEN RAISE EXCEPTION 'Salary adjustment old salary does not match current employee salary.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_validate_salary_adjustment_insert ON payroll.salary_adjustments;
CREATE TRIGGER trg_validate_salary_adjustment_insert BEFORE INSERT ON payroll.salary_adjustments
FOR EACH ROW EXECUTE FUNCTION payroll.validate_salary_adjustment_insert();

CREATE OR REPLACE FUNCTION payroll.guard_applied_salary_adjustment_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.status IN ('approved','applied','rejected') OR NEW.status IN ('approved','applied','rejected')) AND (NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.employer_id IS DISTINCT FROM OLD.employer_id OR NEW.agreement_id IS DISTINCT FROM OLD.agreement_id OR NEW.effective_date IS DISTINCT FROM OLD.effective_date OR NEW.old_salary_cents IS DISTINCT FROM OLD.old_salary_cents OR NEW.new_salary_cents IS DISTINCT FROM OLD.new_salary_cents OR NEW.adjustment_bps IS DISTINCT FROM OLD.adjustment_bps OR NEW.service_months IS DISTINCT FROM OLD.service_months OR NEW.applied_progressions IS DISTINCT FROM OLD.applied_progressions OR NEW.created_by IS DISTINCT FROM OLD.created_by OR (OLD.status IN ('approved','applied') AND NEW.approved_by IS DISTINCT FROM OLD.approved_by)) THEN RAISE EXCEPTION 'Approved salary adjustment details are immutable.'; END IF;
  IF OLD.status='pending' AND NEW.status NOT IN ('pending','approved','rejected') THEN RAISE EXCEPTION 'Invalid pending salary adjustment transition.'; END IF;
  IF OLD.status='approved' AND NEW.status NOT IN ('approved','applied') THEN RAISE EXCEPTION 'Invalid approved salary adjustment transition.'; END IF;
  IF OLD.status IN ('applied','rejected') AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Applied or rejected salary adjustments are immutable; create a correcting adjustment.'; END IF;
  IF OLD.status='pending' AND NEW.status='approved' AND (NEW.approved_by IS NULL OR NEW.approved_by=OLD.created_by) THEN RAISE EXCEPTION 'Salary adjustment approval must be independent.'; END IF;
  IF OLD.status='approved' AND NEW.status='applied' THEN
    IF NEW.applied_by IS NULL OR NEW.applied_by=NEW.approved_by THEN RAISE EXCEPTION 'Salary adjustment application must be independent from approval.'; END IF;
    IF NEW.effective_date>CURRENT_DATE THEN RAISE EXCEPTION 'Salary adjustment cannot be applied before its effective date.'; END IF;
    UPDATE payroll.employees SET monthly_salary_cents=NEW.new_salary_cents
     WHERE tenant_id=NEW.tenant_id AND id=NEW.employee_id AND monthly_salary_cents=NEW.old_salary_cents;
    IF NOT FOUND THEN RAISE EXCEPTION 'Employee salary changed; salary adjustment must be recalculated.'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_applied_salary_adjustment_mutation ON payroll.salary_adjustments;
CREATE TRIGGER trg_guard_applied_salary_adjustment_mutation BEFORE UPDATE ON payroll.salary_adjustments
FOR EACH ROW EXECUTE FUNCTION payroll.guard_applied_salary_adjustment_mutation();

INSERT INTO core.permissions(code,description) VALUES
 ('payroll.collective_agreement.read','Consultar convenções e acordos coletivos'),
 ('payroll.collective_agreement.manage','Cadastrar convenções e acordos coletivos'),
 ('payroll.collective_agreement.approve','Aprovar convenções e acordos coletivos'),
 ('payroll.collective_agreement.activate','Ativar convenções e acordos coletivos'),
 ('payroll.salary_adjustment.read','Consultar histórico de reajustes salariais'),
 ('payroll.salary_adjustment.manage','Preparar reajustes salariais'),
 ('payroll.salary_adjustment.approve','Aprovar reajustes salariais'),
 ('payroll.salary_adjustment.apply','Aplicar reajustes salariais aprovados')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-admin' AND p.code IN (
 'payroll.collective_agreement.read','payroll.collective_agreement.manage','payroll.salary_adjustment.read','payroll.salary_adjustment.manage'
) ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-manager','orbe-coordinator') AND p.code IN (
 'payroll.collective_agreement.read','payroll.collective_agreement.manage','payroll.collective_agreement.approve','payroll.collective_agreement.activate',
 'payroll.salary_adjustment.read','payroll.salary_adjustment.manage','payroll.salary_adjustment.approve','payroll.salary_adjustment.apply'
) ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-analyst' AND p.code IN (
 'payroll.collective_agreement.read','payroll.collective_agreement.manage','payroll.salary_adjustment.read','payroll.salary_adjustment.manage'
) ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-reviewer' AND p.code IN (
 'payroll.collective_agreement.read','payroll.collective_agreement.approve','payroll.collective_agreement.activate',
 'payroll.salary_adjustment.read','payroll.salary_adjustment.approve','payroll.salary_adjustment.apply'
) ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA payroll TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON payroll.collective_agreements,payroll.salary_adjustments TO orbe_app;

COMMIT;
