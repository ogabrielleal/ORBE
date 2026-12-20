-- ORBE ERP 0.8.0 - G. Expansao de Servicos
-- Tenant-scoped BPO Financeiro, IRPF, consultoria, auditoria, pericia e projetos.
-- Reuses core.establishments, core.contracts, docs.documents, ops.work_items,
-- integration.outbox_events and audit.events. No duplicate GED/workflow ledger.
BEGIN;
SET ROLE orbe_owner;

CREATE SCHEMA IF NOT EXISTS expansion;

CREATE TABLE IF NOT EXISTS expansion.engagements (
  tenant_id uuid NOT NULL REFERENCES core.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_code text NOT NULL,
  service_type text NOT NULL CHECK(service_type IN ('tax_consulting','business_consulting','audit','expert_accounting','specialized_project','irpf')),
  service_code text NOT NULL REFERENCES core.service_catalog(code),
  title text NOT NULL CHECK(length(trim(title)) BETWEEN 3 AND 240),
  description text,
  client_name text,
  client_reference text,
  establishment_id uuid,
  contract_id uuid,
  work_item_id uuid,
  competence char(7) CHECK(competence IS NULL OR competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scoped','awaiting_documents','in_progress','in_review','awaiting_approval','delivered','closed','cancelled')),
  scope_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  fee_cents bigint NOT NULL DEFAULT 0 CHECK(fee_cents>=0),
  budget_cents bigint NOT NULL DEFAULT 0 CHECK(budget_cents>=0),
  actual_cost_cents bigint NOT NULL DEFAULT 0 CHECK(actual_cost_cents>=0),
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency ~ '^[A-Z]{3}$'),
  owner_user_id uuid,
  due_date date,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,contract_id) REFERENCES core.contracts(tenant_id,id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_expansion_engagements_queue ON expansion.engagements(tenant_id,status,due_date);
CREATE INDEX IF NOT EXISTS ix_expansion_engagements_type ON expansion.engagements(tenant_id,service_type,created_at DESC);

CREATE TABLE IF NOT EXISTS expansion.engagement_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  description text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,actor_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_expansion_engagement_events ON expansion.engagement_events(tenant_id,engagement_id,occurred_at DESC);

CREATE TABLE IF NOT EXISTS expansion.engagement_checklist_items (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  item_code text NOT NULL,
  title text NOT NULL,
  required boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','not_applicable')),
  notes text,
  completed_by uuid,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_id,item_code),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,completed_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.workpapers (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  workpaper_code text NOT NULL,
  version_number integer NOT NULL DEFAULT 1 CHECK(version_number>0),
  workpaper_type text NOT NULL DEFAULT 'other' CHECK(workpaper_type IN ('planning','analytical','evidence','calculation','reconciliation','sampling','memo','conclusion','other')),
  title text NOT NULL,
  objective text,
  methodology text,
  conclusion text,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_progress','ready_review','approved','rejected')),
  source_document_id uuid,
  output_document_id uuid,
  owner_user_id uuid NOT NULL,
  reviewer_user_id uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_id,workpaper_code,version_number),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,output_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,reviewer_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_expansion_workpapers ON expansion.workpapers(tenant_id,engagement_id,status);

CREATE TABLE IF NOT EXISTS expansion.findings (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  workpaper_id uuid,
  finding_code text NOT NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK(severity IN ('critical','high','medium','low','observation')),
  title text NOT NULL,
  criteria text,
  condition text,
  cause text,
  effect text,
  recommendation text,
  management_response text,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','action_planned','accepted','remediated','closed')),
  owner_user_id uuid,
  due_date date,
  closed_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_id,finding_code),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,workpaper_id) REFERENCES expansion.workpapers(tenant_id,id),
  FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.recommendations (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  finding_id uuid,
  priority text NOT NULL DEFAULT 'medium' CHECK(priority IN ('critical','high','medium','low')),
  title text NOT NULL,
  description text NOT NULL,
  expected_benefit_cents bigint NOT NULL DEFAULT 0 CHECK(expected_benefit_cents>=0),
  estimated_cost_cents bigint NOT NULL DEFAULT 0 CHECK(estimated_cost_cents>=0),
  effort_days numeric(10,2) NOT NULL DEFAULT 0 CHECK(effort_days>=0),
  owner_user_id uuid,
  due_date date,
  status text NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','in_progress','implemented','rejected')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,finding_id) REFERENCES expansion.findings(tenant_id,id),
  FOREIGN KEY(tenant_id,owner_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.deliverables (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  deliverable_code text NOT NULL,
  deliverable_type text NOT NULL CHECK(deliverable_type IN ('report','opinion','workbook','tax_return','financial_model','audit_report','expert_report','presentation','other')),
  title text NOT NULL,
  description text,
  document_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','in_review','approved','delivered','rejected')),
  created_by uuid NOT NULL,
  approved_by uuid,
  approved_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_id,deliverable_code),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(approved_by IS NULL OR approved_by<>created_by)
);

CREATE TABLE IF NOT EXISTS expansion.time_entries (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  workpaper_id uuid,
  user_id uuid NOT NULL,
  work_date date NOT NULL,
  minutes integer NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
  hourly_rate_cents bigint NOT NULL DEFAULT 0 CHECK(hourly_rate_cents>=0),
  amount_cents bigint GENERATED ALWAYS AS (((minutes::bigint*hourly_rate_cents)+30)/60) STORED,
  billable boolean NOT NULL DEFAULT true,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval','approved','rejected')),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,workpaper_id) REFERENCES expansion.workpapers(tenant_id,id),
  FOREIGN KEY(tenant_id,user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(approved_by IS NULL OR approved_by<>user_id)
);

CREATE TABLE IF NOT EXISTS expansion.audit_procedures (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  procedure_code text NOT NULL,
  title text NOT NULL,
  objective text NOT NULL,
  criteria text,
  method text NOT NULL DEFAULT 'inspection',
  population_description text,
  population_size integer CHECK(population_size IS NULL OR population_size>=0),
  sample_size integer NOT NULL DEFAULT 0 CHECK(sample_size>=0),
  exception_count integer NOT NULL DEFAULT 0 CHECK(exception_count>=0 AND exception_count<=sample_size),
  result text,
  status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','ready_review','approved','rejected')),
  evidence_document_id uuid,
  performed_by uuid,
  reviewed_by uuid,
  performed_at timestamptz,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_id,procedure_code),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,evidence_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,performed_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,reviewed_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(reviewed_by IS NULL OR reviewed_by<>performed_by)
);

CREATE TABLE IF NOT EXISTS expansion.expert_cases (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  expert_role text NOT NULL CHECK(expert_role IN ('judicial_expert','party_assistant','technical_consultant')),
  court_name text,
  court_branch text,
  case_number text NOT NULL,
  subject_matter text NOT NULL,
  parties_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  appointed_at date,
  inspection_date date,
  deadline date,
  fee_cents bigint NOT NULL DEFAULT 0 CHECK(fee_cents>=0),
  status text NOT NULL DEFAULT 'opened' CHECK(status IN ('opened','documents_pending','analysis','inspection_scheduled','report_drafting','report_review','report_delivered','closed','cancelled')),
  report_document_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,engagement_id),
  UNIQUE(tenant_id,case_number),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,report_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.expert_questions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  expert_case_id uuid NOT NULL,
  question_number text NOT NULL,
  submitted_by text NOT NULL,
  question_text text NOT NULL,
  answer_text text,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','draft_answer','answered','not_applicable')),
  answered_by uuid,
  answered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,expert_case_id,question_number,submitted_by),
  FOREIGN KEY(tenant_id,expert_case_id) REFERENCES expansion.expert_cases(tenant_id,id),
  FOREIGN KEY(tenant_id,answered_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

-- BPO Financeiro: independent tenant data; never reuses company_finance.* (ORBE's own ledger).
CREATE TABLE IF NOT EXISTS expansion.bpo_bank_accounts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  account_name text NOT NULL,
  bank_code text,
  bank_name text NOT NULL,
  branch_masked text,
  account_masked text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency ~ '^[A-Z]{3}$'),
  secret_reference text,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','closed')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,establishment_id,bank_name,account_masked),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.bpo_payables (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  payable_code text NOT NULL,
  payee_name text NOT NULL,
  payee_tax_id_masked text,
  description text NOT NULL,
  category_code text NOT NULL,
  competence char(7) CHECK(competence IS NULL OR competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  issue_date date,
  due_date date NOT NULL,
  amount_cents bigint NOT NULL CHECK(amount_cents>0),
  amount_paid_cents bigint NOT NULL DEFAULT 0 CHECK(amount_paid_cents>=0 AND amount_paid_cents<=amount_cents),
  source_document_id uuid,
  status text NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('draft','pending_approval','approved','scheduled','partially_paid','paid','overdue','rejected','cancelled')),
  requested_by uuid NOT NULL,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,payable_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,requested_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(approved_by IS NULL OR approved_by<>requested_by)
);
CREATE INDEX IF NOT EXISTS ix_bpo_payables_due ON expansion.bpo_payables(tenant_id,establishment_id,status,due_date);

CREATE TABLE IF NOT EXISTS expansion.bpo_receivables (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  receivable_code text NOT NULL,
  payer_name text NOT NULL,
  description text NOT NULL,
  category_code text NOT NULL,
  invoice_reference text,
  competence char(7) CHECK(competence IS NULL OR competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  issue_date date,
  due_date date NOT NULL,
  amount_cents bigint NOT NULL CHECK(amount_cents>0),
  amount_received_cents bigint NOT NULL DEFAULT 0 CHECK(amount_received_cents>=0 AND amount_received_cents<=amount_cents),
  source_document_id uuid,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','partially_received','received','overdue','disputed','cancelled')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,receivable_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,source_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS ix_bpo_receivables_due ON expansion.bpo_receivables(tenant_id,establishment_id,status,due_date);

CREATE TABLE IF NOT EXISTS expansion.bpo_bank_imports (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL,
  source_format text NOT NULL CHECK(source_format IN ('ofx','csv','manual')),
  file_name text,
  content_hash char(64) NOT NULL,
  imported_rows integer NOT NULL DEFAULT 0 CHECK(imported_rows>=0),
  duplicate_rows integer NOT NULL DEFAULT 0 CHECK(duplicate_rows>=0),
  status text NOT NULL DEFAULT 'completed' CHECK(status IN ('processing','completed','failed')),
  imported_by uuid NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,bank_account_id,content_hash),
  FOREIGN KEY(tenant_id,bank_account_id) REFERENCES expansion.bpo_bank_accounts(tenant_id,id),
  FOREIGN KEY(tenant_id,imported_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.bpo_bank_transactions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL,
  import_id uuid,
  external_id text NOT NULL,
  posted_at date NOT NULL,
  description text NOT NULL,
  amount_cents bigint NOT NULL CHECK(amount_cents>0),
  direction text NOT NULL CHECK(direction IN ('credit','debit')),
  matched_payable_id uuid,
  matched_receivable_id uuid,
  status text NOT NULL DEFAULT 'unmatched' CHECK(status IN ('unmatched','matched','ignored')),
  import_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,bank_account_id,external_id),
  UNIQUE(tenant_id,bank_account_id,import_hash),
  FOREIGN KEY(tenant_id,bank_account_id) REFERENCES expansion.bpo_bank_accounts(tenant_id,id),
  FOREIGN KEY(tenant_id,import_id) REFERENCES expansion.bpo_bank_imports(tenant_id,id),
  FOREIGN KEY(tenant_id,matched_payable_id) REFERENCES expansion.bpo_payables(tenant_id,id),
  FOREIGN KEY(tenant_id,matched_receivable_id) REFERENCES expansion.bpo_receivables(tenant_id,id),
  CHECK(NOT (matched_payable_id IS NOT NULL AND matched_receivable_id IS NOT NULL)),
  CHECK((status='matched')=(matched_payable_id IS NOT NULL OR matched_receivable_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_bpo_bank_transactions_queue ON expansion.bpo_bank_transactions(tenant_id,bank_account_id,status,posted_at DESC);

CREATE TABLE IF NOT EXISTS expansion.bpo_payments (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  payable_id uuid NOT NULL,
  bank_transaction_id uuid,
  amount_cents bigint NOT NULL CHECK(amount_cents>0),
  paid_at date NOT NULL,
  external_reference text NOT NULL,
  proof_document_id uuid,
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,payable_id) REFERENCES expansion.bpo_payables(tenant_id,id),
  FOREIGN KEY(tenant_id,bank_transaction_id) REFERENCES expansion.bpo_bank_transactions(tenant_id,id),
  FOREIGN KEY(tenant_id,proof_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,recorded_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.bpo_receipts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  receivable_id uuid NOT NULL,
  bank_transaction_id uuid,
  amount_cents bigint NOT NULL CHECK(amount_cents>0),
  received_at date NOT NULL,
  external_reference text NOT NULL,
  proof_document_id uuid,
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,receivable_id) REFERENCES expansion.bpo_receivables(tenant_id,id),
  FOREIGN KEY(tenant_id,bank_transaction_id) REFERENCES expansion.bpo_bank_transactions(tenant_id,id),
  FOREIGN KEY(tenant_id,proof_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,recorded_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.bpo_payment_batches (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  batch_code text NOT NULL,
  status text NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval','approved','exported','execution_reported','cancelled')),
  total_cents bigint NOT NULL CHECK(total_cents>0),
  requested_by uuid NOT NULL,
  approved_by uuid,
  approved_at timestamptz,
  exported_at timestamptz,
  execution_reference text,
  execution_proof_document_id uuid,
  execution_reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,batch_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,requested_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,execution_proof_document_id) REFERENCES docs.documents(tenant_id,id),
  CHECK(approved_by IS NULL OR approved_by<>requested_by)
);

CREATE TABLE IF NOT EXISTS expansion.bpo_payment_batch_items (
  tenant_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  payable_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK(amount_cents>0),
  PRIMARY KEY(tenant_id,batch_id,payable_id),
  FOREIGN KEY(tenant_id,batch_id) REFERENCES expansion.bpo_payment_batches(tenant_id,id),
  FOREIGN KEY(tenant_id,payable_id) REFERENCES expansion.bpo_payables(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS expansion.bpo_cash_forecasts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  establishment_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  opening_cash_cents bigint NOT NULL,
  expected_receipts_cents bigint NOT NULL,
  expected_payments_cents bigint NOT NULL,
  projected_closing_cents bigint NOT NULL,
  minimum_balance_cents bigint NOT NULL,
  alert_negative_balance boolean NOT NULL DEFAULT false,
  assumptions_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  projection_json jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(period_end>=period_start)
);

-- IRPF: taxpayer identifier is encrypted and blind-indexed; full CPF is never returned by APIs.
CREATE TABLE IF NOT EXISTS expansion.irpf_rule_versions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  tax_year integer NOT NULL CHECK(tax_year BETWEEN 2000 AND 2200),
  version_number integer NOT NULL CHECK(version_number>0),
  rules_json jsonb NOT NULL CHECK(jsonb_typeof(rules_json)='object'),
  source_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_review','approved','active','retired','rejected')),
  created_by uuid NOT NULL,
  approved_by uuid,
  activated_by uuid,
  approved_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,tax_year,version_number),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,activated_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(approved_by IS NULL OR approved_by<>created_by),
  CHECK(activated_by IS NULL OR activated_by<>created_by)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_irpf_active_rule_year ON expansion.irpf_rule_versions(tenant_id,tax_year) WHERE status='active';

CREATE TABLE IF NOT EXISTS expansion.irpf_cases (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  engagement_id uuid NOT NULL,
  tax_year integer NOT NULL CHECK(tax_year BETWEEN 2000 AND 2200),
  declarant_name text NOT NULL,
  cpf_ciphertext bytea NOT NULL,
  cpf_blind_index char(64) NOT NULL,
  cpf_last4 char(4) NOT NULL,
  client_reference text,
  deduction_method text NOT NULL DEFAULT 'auto' CHECK(deduction_method IN ('auto','legal','simplified')),
  status text NOT NULL DEFAULT 'collecting' CHECK(status IN ('collecting','ready_calculation','calculated','in_review','approved','filed','closed','cancelled')),
  filing_protocol text,
  filed_at timestamptz,
  filing_receipt_document_id uuid,
  created_by uuid NOT NULL,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,tax_year,cpf_blind_index),
  UNIQUE(tenant_id,engagement_id),
  FOREIGN KEY(tenant_id,engagement_id) REFERENCES expansion.engagements(tenant_id,id),
  FOREIGN KEY(tenant_id,filing_receipt_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(approved_by IS NULL OR approved_by<>created_by),
  CHECK((status='filed')=(filing_protocol IS NOT NULL AND filed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS expansion.irpf_items (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  item_type text NOT NULL CHECK(item_type IN ('income','deduction','asset','debt','tax_paid','dependent')),
  category_code text NOT NULL,
  description text NOT NULL,
  source_name text,
  amount_cents bigint NOT NULL DEFAULT 0 CHECK(amount_cents>=0),
  tax_withheld_cents bigint NOT NULL DEFAULT 0 CHECK(tax_withheld_cents>=0),
  taxable boolean NOT NULL DEFAULT false,
  deductible boolean NOT NULL DEFAULT false,
  supporting_document_id uuid,
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,case_id) REFERENCES expansion.irpf_cases(tenant_id,id),
  FOREIGN KEY(tenant_id,supporting_document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(item_type='income' OR tax_withheld_cents=0),
  CHECK(item_type='income' OR taxable=false),
  CHECK(item_type='deduction' OR deductible=false)
);
CREATE INDEX IF NOT EXISTS ix_irpf_items_case ON expansion.irpf_items(tenant_id,case_id,item_type);

CREATE TABLE IF NOT EXISTS expansion.irpf_case_documents (
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL,
  document_id uuid NOT NULL,
  document_type text NOT NULL,
  linked_by uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,case_id,document_id),
  FOREIGN KEY(tenant_id,case_id) REFERENCES expansion.irpf_cases(tenant_id,id),
  FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,linked_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS expansion.irpf_calculations (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  rule_version_id uuid NOT NULL,
  input_hash char(64) NOT NULL,
  result_json jsonb NOT NULL,
  taxable_income_cents bigint NOT NULL,
  deduction_cents bigint NOT NULL,
  taxable_base_cents bigint NOT NULL,
  tax_due_cents bigint NOT NULL,
  refund_cents bigint NOT NULL,
  status text NOT NULL DEFAULT 'calculated' CHECK(status IN ('calculated','approved','superseded')),
  created_by uuid NOT NULL,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,case_id) REFERENCES expansion.irpf_cases(tenant_id,id),
  FOREIGN KEY(tenant_id,rule_version_id) REFERENCES expansion.irpf_rule_versions(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approved_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(approved_by IS NULL OR approved_by<>created_by)
);
CREATE INDEX IF NOT EXISTS ix_irpf_calculations_case ON expansion.irpf_calculations(tenant_id,case_id,created_at DESC);

CREATE TABLE IF NOT EXISTS expansion.irpf_case_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  event_type text NOT NULL,
  description text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,case_id) REFERENCES expansion.irpf_cases(tenant_id,id),
  FOREIGN KEY(tenant_id,actor_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

-- All expansion records are tenant-scoped and require active membership, including child tables.
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY[
  'expansion.engagements'::regclass,'expansion.engagement_events'::regclass,'expansion.engagement_checklist_items'::regclass,
  'expansion.workpapers'::regclass,'expansion.findings'::regclass,'expansion.recommendations'::regclass,'expansion.deliverables'::regclass,
  'expansion.time_entries'::regclass,'expansion.audit_procedures'::regclass,'expansion.expert_cases'::regclass,'expansion.expert_questions'::regclass,
  'expansion.bpo_bank_accounts'::regclass,'expansion.bpo_payables'::regclass,'expansion.bpo_receivables'::regclass,
  'expansion.bpo_bank_imports'::regclass,'expansion.bpo_bank_transactions'::regclass,'expansion.bpo_payments'::regclass,
  'expansion.bpo_receipts'::regclass,'expansion.bpo_payment_batches'::regclass,'expansion.bpo_payment_batch_items'::regclass,
  'expansion.bpo_cash_forecasts'::regclass,'expansion.irpf_rule_versions'::regclass,'expansion.irpf_cases'::regclass,
  'expansion.irpf_items'::regclass,'expansion.irpf_case_documents'::regclass,'expansion.irpf_calculations'::regclass,'expansion.irpf_case_events'::regclass
 ] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_membership_isolation ON %s',t);
  EXECUTE format('CREATE POLICY tenant_membership_isolation ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
 END LOOP;
END $$;

INSERT INTO core.service_catalog(code,name,department_code,description) VALUES
 ('IRPF','Imposto de Renda Pessoa Física','EXPANSION','Preparação, revisão e organização de declarações IRPF'),
 ('TAX_CONSULTING','Consultoria tributária','EXPANSION','Diagnóstico, planejamento e estudos tributários'),
 ('BUSINESS_CONSULTING','Consultoria empresarial','EXPANSION','Diagnóstico gerencial, custos e planejamento empresarial'),
 ('AUDIT','Auditoria e revisão especializada','EXPANSION','Planejamento, procedimentos, evidências e relatórios de auditoria'),
 ('ACCOUNTING_EXPERT','Perícia contábil','EXPANSION','Assistência técnica, perícia, quesitos e laudos contábeis'),
 ('SPECIAL_PROJECT','Projeto especializado','EXPANSION','Projetos profissionais com escopo, horas e entregáveis controlados')
ON CONFLICT(code) DO NOTHING;

INSERT INTO core.roles(code,name,scope) VALUES
 ('orbe-expansion-specialist','ORBE Expansion Specialist','department'),
 ('orbe-expansion-reviewer','ORBE Expansion Reviewer','department')
ON CONFLICT(code) DO NOTHING;

INSERT INTO core.permissions(code,description) VALUES
 ('expansion.read','Consultar BPO financeiro e serviços especializados'),
 ('expansion.manage','Criar e atualizar demandas de expansão'),
 ('expansion.engagement.manage','Gerenciar projetos e contratos de serviços especializados'),
 ('expansion.financial.approve','Aprovar compromissos e lotes de pagamento do BPO'),
 ('expansion.irpf.manage','Gerenciar casos e itens de IRPF'),
 ('expansion.irpf.review','Revisar e aprovar cálculos e declarações IRPF'),
 ('expansion.rules.manage','Gerenciar regras versionadas de IRPF'),
 ('expansion.workpaper.manage','Criar e atualizar papéis de trabalho'),
 ('expansion.workpaper.review','Revisar papéis de trabalho e procedimentos'),
 ('expansion.deliverable.approve','Aprovar e liberar entregáveis de projetos')
ON CONFLICT(code) DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('partner-admin','orbe-manager','orbe-coordinator')
  AND p.code IN ('expansion.read','expansion.manage','expansion.engagement.manage','expansion.financial.approve','expansion.irpf.manage','expansion.irpf.review','expansion.rules.manage','expansion.workpaper.manage','expansion.workpaper.review','expansion.deliverable.approve')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-operator' AND p.code IN ('expansion.read','expansion.manage','expansion.irpf.manage','expansion.workpaper.manage')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-expansion-specialist' AND p.code IN ('expansion.read','expansion.manage','expansion.engagement.manage','expansion.irpf.manage','expansion.workpaper.manage')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-expansion-reviewer' AND p.code IN ('expansion.read','expansion.financial.approve','expansion.irpf.review','expansion.workpaper.review','expansion.deliverable.approve')
ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA expansion TO orbe_app,orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA expansion TO orbe_app,orbe_identity_owner;
GRANT SELECT ON core.service_catalog TO orbe_app;
GRANT EXECUTE ON FUNCTION core.current_tenant_id(),core.current_user_id(),core.has_active_tenant_membership(uuid) TO orbe_app;

RESET ROLE;
COMMIT;
