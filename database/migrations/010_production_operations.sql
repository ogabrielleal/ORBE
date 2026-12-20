-- ORBE ERP 0.11.0 — production operations for Fiscal, Accounting, Payroll and Corporate.
-- This migration adds operational registers and period controls; it does not claim official government transmission.
BEGIN;

CREATE TABLE IF NOT EXISTS tax.fiscal_document_batches (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  source_code text NOT NULL DEFAULT 'PORTAL' CHECK (source_code IN ('PORTAL','MANUAL','INTEGRATION','MIGRATION')),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','validated','partially_rejected','rejected')),
  received_count integer NOT NULL DEFAULT 0 CHECK (received_count >= 0),
  accepted_count integer NOT NULL DEFAULT 0 CHECK (accepted_count >= 0),
  rejected_count integer NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS tax.fiscal_documents (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL,
  establishment_id uuid NOT NULL,
  source_document_id uuid NOT NULL,
  document_type text NOT NULL CHECK (document_type IN ('NFE','NFCE','NFSE','CTE','OTHER')),
  document_key text NOT NULL CHECK (length(document_key) BETWEEN 8 AND 160),
  document_number text,
  series text,
  issued_at date NOT NULL,
  competence char(7) NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  issuer_cnpj text,
  recipient_cnpj text,
  gross_amount_cents bigint NOT NULL CHECK (gross_amount_cents >= 0),
  tax_amount_cents bigint NOT NULL DEFAULT 0 CHECK (tax_amount_cents >= 0),
  content_hash char(64) NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  normalized_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','validated','rejected','posted')),
  validation_message text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,document_key),
  UNIQUE (tenant_id,content_hash),
  FOREIGN KEY (tenant_id,batch_id) REFERENCES tax.fiscal_document_batches(tenant_id,id),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY (tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_tax_fiscal_documents_competence ON tax.fiscal_documents(tenant_id,establishment_id,competence,status);

ALTER TABLE tax.assessments ADD COLUMN IF NOT EXISTS document_batch_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_tax_assessment_document_batch') THEN
    ALTER TABLE tax.assessments ADD CONSTRAINT fk_tax_assessment_document_batch
      FOREIGN KEY (tenant_id,document_batch_id) REFERENCES tax.fiscal_document_batches(tenant_id,id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS tax.obligations (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  obligation_code text NOT NULL,
  jurisdiction_type text NOT NULL CHECK (jurisdiction_type IN ('FEDERAL','STATE','MUNICIPAL','OTHER')),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','prepared','reviewed','approved','transmitted','overdue','cancelled')),
  prepared_document_id uuid,
  receipt_document_id uuid,
  external_protocol text,
  created_by uuid NOT NULL,
  reviewed_by uuid,
  approved_by uuid,
  transmitted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,establishment_id,competence,obligation_code),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY (tenant_id,prepared_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY (tenant_id,receipt_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,reviewed_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,transmitted_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_tax_obligations_due ON tax.obligations(tenant_id,status,due_date);

CREATE TABLE IF NOT EXISTS tax.period_closures (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed')),
  summary jsonb NOT NULL,
  closed_by uuid NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,establishment_id,competence),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY (tenant_id,closed_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS accounting.period_closures (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  competence char(7) NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed')),
  summary jsonb NOT NULL,
  closed_by uuid NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,establishment_id,competence),
  FOREIGN KEY (tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY (tenant_id,closed_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS payroll.period_closures (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL,
  competence char(7) NOT NULL CHECK (competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed')),
  summary jsonb NOT NULL,
  closed_by uuid NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,employer_id,competence),
  FOREIGN KEY (tenant_id,employer_id) REFERENCES payroll.employers(tenant_id,id),
  FOREIGN KEY (tenant_id,closed_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS accounting.journal_reversals (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  original_entry_id uuid NOT NULL,
  reversal_entry_id uuid NOT NULL,
  reason text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,original_entry_id),
  UNIQUE (tenant_id,reversal_entry_id),
  FOREIGN KEY (tenant_id,original_entry_id) REFERENCES accounting.journal_entries(tenant_id,id),
  FOREIGN KEY (tenant_id,reversal_entry_id) REFERENCES accounting.journal_entries(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK (original_entry_id <> reversal_entry_id)
);

CREATE TABLE IF NOT EXISTS accounting.source_postings (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('FISCAL_ASSESSMENT','PAYROLL_RUN','DEPRECIATION_RUN')),
  source_id uuid NOT NULL,
  journal_entry_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,source_type,source_id),
  UNIQUE (tenant_id,journal_entry_id),
  FOREIGN KEY (tenant_id,journal_entry_id) REFERENCES accounting.journal_entries(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

-- Depreciation is prepared first, independently reviewed, then integrated into a journal.
-- Existing 0.5.x runs already updated accumulated depreciation at calculation time, so they are
-- marked legacy_applied and must be reviewed without applying the accumulated amount a second time.
ALTER TABLE accounting.depreciation_runs ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'legacy_applied';
ALTER TABLE accounting.depreciation_runs ADD COLUMN IF NOT EXISTS approved_by uuid;
ALTER TABLE accounting.depreciation_runs ADD COLUMN IF NOT EXISTS approved_at timestamptz;
CREATE INDEX IF NOT EXISTS ix_accounting_depreciation_status ON accounting.depreciation_runs(tenant_id,competence,status);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_accounting_depreciation_status' AND conrelid='accounting.depreciation_runs'::regclass) THEN
    ALTER TABLE accounting.depreciation_runs ADD CONSTRAINT ck_accounting_depreciation_status CHECK (status IN ('legacy_applied','requires_review','approved','posted'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_accounting_depreciation_approved_by' AND conrelid='accounting.depreciation_runs'::regclass) THEN
    ALTER TABLE accounting.depreciation_runs ADD CONSTRAINT fk_accounting_depreciation_approved_by FOREIGN KEY (tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS payroll.time_entries (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL,
  work_date date NOT NULL,
  rubric_code text NOT NULL,
  quantity_milli integer NOT NULL CHECK (quantity_milli >= 0),
  unit_rate_cents bigint CHECK (unit_rate_cents IS NULL OR unit_rate_cents >= 0),
  source_document_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','processed')),
  notes text,
  payroll_run_id uuid,
  created_by uuid NOT NULL,
  approved_by uuid,
  reviewed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,employee_id) REFERENCES payroll.employees(tenant_id,id),
  FOREIGN KEY (tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY (tenant_id,payroll_run_id) REFERENCES payroll.runs(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,reviewed_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK ((status='processed' AND payroll_run_id IS NOT NULL) OR (status<>'processed' AND payroll_run_id IS NULL)),
  CHECK ((status='approved' OR status='processed') = (approved_by IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_payroll_time_entries_period ON payroll.time_entries(tenant_id,employee_id,work_date,status);

CREATE TABLE IF NOT EXISTS payroll.leave_periods (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL,
  leave_type text NOT NULL CHECK (leave_type IN ('VACATION','SICK_LEAVE','MATERNITY','PATERNITY','UNPAID','OTHER')),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  requested_days integer NOT NULL CHECK (requested_days > 0),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','cancelled')),
  source_document_id uuid,
  created_by uuid NOT NULL,
  reviewed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,employee_id) REFERENCES payroll.employees(tenant_id,id),
  FOREIGN KEY (tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY (tenant_id,reviewed_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS ix_payroll_leave_periods_employee ON payroll.leave_periods(tenant_id,employee_id,starts_on,ends_on,status);

CREATE TABLE IF NOT EXISTS corporate.case_protocols (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  external_system text NOT NULL,
  protocol_number text NOT NULL,
  protocol_status text NOT NULL DEFAULT 'submitted' CHECK (protocol_status IN ('submitted','under_analysis','requirement','approved','rejected','closed')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz,
  response_summary text,
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,external_system,protocol_number),
  FOREIGN KEY (tenant_id,case_id) REFERENCES corporate.cases(tenant_id,id),
  FOREIGN KEY (tenant_id,recorded_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_corporate_protocol_case ON corporate.case_protocols(tenant_id,case_id,created_at DESC);

-- Enable forced tenant isolation on all P3 operational tables.
DO $$ DECLARE t regclass; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tax.fiscal_document_batches'::regclass,'tax.fiscal_documents'::regclass,'tax.obligations'::regclass,'tax.period_closures'::regclass,
    'accounting.period_closures'::regclass,'accounting.journal_reversals'::regclass,'accounting.source_postings'::regclass,
    'payroll.period_closures'::regclass,'payroll.time_entries'::regclass,'payroll.leave_periods'::regclass,'corporate.case_protocols'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_active_member ON %s',t);
    EXECUTE format('CREATE POLICY tenant_active_member ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_boundary_restrictive ON %s',t);
    EXECUTE format('CREATE POLICY tenant_boundary_restrictive ON %s AS RESTRICTIVE FOR ALL USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
  END LOOP;
END $$;

INSERT INTO core.permissions(code,description) VALUES
 ('fiscal.documents.read','Consultar documentos fiscais'),('fiscal.documents.manage','Importar e validar documentos fiscais'),('fiscal.obligations.read','Consultar obrigações fiscais'),('fiscal.obligations.manage','Gerenciar obrigações fiscais'),('fiscal.period.close','Fechar competência fiscal'),
 ('accounting.journal.reverse','Criar estorno contábil'),('accounting.depreciation.approve','Aprovar cálculo de depreciação'),('accounting.source.post','Gerar lançamentos de integração fiscal, folha e depreciação'),('accounting.period.close','Fechar competência contábil'),
 ('payroll.time.manage','Gerenciar apontamentos de jornada'),('payroll.leave.manage','Gerenciar afastamentos e férias'),('payroll.run.detail','Consultar demonstrativos de folha'),('payroll.period.close','Fechar competência da folha'),
 ('corporate.case.transition','Movimentar processos societários'),('corporate.protocol.manage','Registrar e acompanhar protocolos societários')
ON CONFLICT (code) DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-manager','orbe-coordinator') AND p.code IN (
 'fiscal.documents.read','fiscal.documents.manage','fiscal.obligations.read','fiscal.obligations.manage','fiscal.period.close',
 'accounting.journal.reverse','accounting.depreciation.approve','accounting.source.post','accounting.period.close',
 'payroll.time.manage','payroll.leave.manage','payroll.run.detail','payroll.period.close',
 'corporate.case.transition','corporate.protocol.manage'
) ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-analyst' AND p.code IN ('fiscal.documents.read','fiscal.documents.manage','fiscal.obligations.read','fiscal.obligations.manage','accounting.journal.reverse','accounting.source.post','payroll.time.manage','payroll.leave.manage','payroll.run.detail','corporate.case.transition','corporate.protocol.manage')
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-reviewer' AND p.code IN ('fiscal.documents.read','fiscal.documents.manage','fiscal.obligations.read','fiscal.obligations.manage','fiscal.period.close','accounting.journal.reverse','accounting.depreciation.approve','accounting.period.close','payroll.run.detail','payroll.time.manage','payroll.leave.manage','payroll.period.close','corporate.protocol.manage','corporate.case.transition')
ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA tax,accounting,payroll,corporate TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON tax.fiscal_document_batches,tax.fiscal_documents,tax.obligations,tax.period_closures TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON accounting.period_closures,accounting.journal_reversals,accounting.source_postings TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON payroll.period_closures,payroll.time_entries,payroll.leave_periods TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON corporate.case_protocols TO orbe_app;

COMMIT;
