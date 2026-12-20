-- P1 database/security smoke test. Run only against an isolated disposable database.
-- Requires ORBE_CONTEXT_HMAC_SECRET in the psql process environment.
-- The RLS cross-tenant read/write test is in rls-smoke.sql and requires tenant_a, tenant_b, user_a.
\set ON_ERROR_STOP on
\getenv context_secret ORBE_CONTEXT_HMAC_SECRET

DO $$
DECLARE
  v record;
  v_table text;
  required_tables text[] := ARRAY[
    'crm.client_accounts','core.establishments','core.contracts','core.contract_services','ops.work_items',
    'ops.task_assignments','ops.work_item_status_history','ops.obligations','docs.documents','docs.work_item_documents',
    'integration.connections','integration.runs','integration.webhook_endpoints','management.sla_breach_events','finance.invoices','audit.events','integration.outbox_events',
    'core.support_grants','core.module_records','core.tenant_settings','core.tenant_limits','core.tenant_branding',
    'core.user_invitations','crm.leads','crm.contacts','crm.opportunities','crm.activities','crm.diagnostics','crm.proposals',
    'core.contract_establishments','ops.onboarding_projects','ops.onboarding_checklist_items','ops.migration_batches',
    'ops.go_live_approvals','core.tax_profiles','core.accounting_profiles','core.payroll_profiles','ops.intake_requests',
    'ops.intake_request_documents','ops.work_item_dependencies','ops.work_item_checklist_items','ops.work_item_comments',
    'ops.work_item_approvals','ops.sla_events','ops.deliveries','ops.delivery_items','ops.portal_notifications',
    'engine.rule_packs','engine.rule_versions','engine.executions','tax.assessments','accounting.chart_of_accounts',
    'accounting.journal_entries','accounting.journal_lines','accounting.fixed_assets','accounting.depreciation_runs',
    'accounting.reconciliation_runs','payroll.employers','payroll.employees','payroll.runs','payroll.run_items',
    'payroll.employment_events','corporate.cases','corporate.case_documents','corporate.case_events','support.tickets',
    'support.ticket_messages','support.customer_health','support.satisfaction_surveys','quality.reviews',
    'quality.nonconformities','quality.corrective_actions','quality.risk_register','expansion.engagements',
    'expansion.engagement_events','expansion.engagement_checklist_items','expansion.workpapers','expansion.findings',
    'expansion.recommendations','expansion.deliverables','expansion.time_entries','expansion.audit_procedures',
    'expansion.expert_cases','expansion.expert_questions','expansion.bpo_bank_accounts','expansion.bpo_payables',
    'expansion.bpo_receivables','expansion.bpo_bank_imports','expansion.bpo_bank_transactions','expansion.bpo_payments',
    'expansion.bpo_receipts','expansion.bpo_payment_batches','expansion.bpo_payment_batch_items','expansion.bpo_cash_forecasts',
    'expansion.irpf_rule_versions','expansion.irpf_cases','expansion.irpf_items','expansion.irpf_case_documents',
    'expansion.irpf_calculations','expansion.irpf_case_events',
    'tax.fiscal_document_batches','tax.fiscal_documents','tax.obligations','tax.period_closures',
    'accounting.period_closures','accounting.journal_reversals','accounting.source_postings',
    'payroll.period_closures','payroll.time_entries','payroll.leave_periods','corporate.case_protocols',
    'government.fiscal_xml_imports','government.submission_packages','government.submission_events'
  ];
BEGIN
  SELECT rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolcanlogin INTO v
    FROM pg_roles WHERE rolname='orbe_app';
  IF v.rolsuper OR v.rolbypassrls OR v.rolcreatedb OR v.rolcreaterole OR NOT v.rolcanlogin THEN
    RAISE EXCEPTION 'orbe_app has unsafe role attributes';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM core.request_context_keys WHERE singleton) THEN
    RAISE EXCEPTION 'request context signing key is missing';
  END IF;
  IF has_table_privilege('orbe_app','core.request_context_keys','SELECT') THEN
    RAISE EXCEPTION 'orbe_app must not read the request context signing key';
  END IF;
  SELECT rolcanlogin,rolbypassrls INTO v FROM pg_roles WHERE rolname='orbe_identity_owner';
  IF v.rolcanlogin OR NOT v.rolbypassrls THEN
    RAISE EXCEPTION 'orbe_identity_owner must be a non-login BYPASSRLS function owner';
  END IF;

  FOREACH v_table IN ARRAY required_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c WHERE c.oid=to_regclass(v_table) AND c.relrowsecurity AND c.relforcerowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS/FORCE RLS missing on %',v_table;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
       WHERE p.schemaname=split_part(v_table,'.',1)
         AND p.tablename=split_part(v_table,'.',2)
         AND p.policyname='tenant_boundary_restrictive'
         AND p.permissive='RESTRICTIVE'
    ) THEN
      RAISE EXCEPTION 'Restrictive tenant boundary policy missing on %',v_table;
    END IF;
  END LOOP;

  IF to_regclass('integration.connections') IS NULL OR to_regclass('integration.runs') IS NULL THEN
    RAISE EXCEPTION 'Integration hub tables are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='integration' AND table_name='connections' AND column_name='created_by')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='integration' AND table_name='runs' AND column_name='direction') THEN
    RAISE EXCEPTION 'Integration compatibility upgrade was not applied';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='notifications.events'::regclass AND relrowsecurity AND relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='notifications' AND tablename='events' AND policyname='request_context_boundary' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'notifications.events is missing its restrictive recipient boundary';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='knowledge.articles'::regclass AND relrowsecurity AND relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='knowledge' AND tablename='articles' AND policyname='request_context_boundary' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'knowledge.articles is missing its restrictive publication boundary';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='notifications' AND tablename='deliveries' AND policyname='request_context_boundary' AND permissive='RESTRICTIVE')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='notifications' AND tablename='preferences' AND policyname='request_context_boundary' AND permissive='RESTRICTIVE')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='bi' AND tablename='metric_snapshots' AND policyname='request_context_boundary' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'Notifications/BI tables are missing restrictive context policies';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='core' AND tablename='platform_admins' AND policyname='platform_admin_boundary' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'core.platform_admins is missing its platform-admin boundary';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='company_finance' AND tablename='entries' AND policyname='platform_admin_boundary' AND permissive='RESTRICTIVE')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='itsm' AND tablename='tickets' AND policyname='platform_admin_boundary' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'Internal administrative tables are missing their platform-admin boundary';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='core.tenant_memberships'::regclass AND relrowsecurity AND relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='core.membership_roles'::regclass AND relrowsecurity AND relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='core.tenants'::regclass AND relrowsecurity AND relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='core.users'::regclass AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Core identity/tenant tables are missing RLS/FORCE RLS';
  END IF;
END $$;

-- A raw/forged GUC context must never become a database identity.
BEGIN;
SET LOCAL ROLE orbe_app;
SELECT set_config('app.user_id','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('app.tenant_id','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('app.context_issued_at',floor(extract(epoch FROM clock_timestamp()))::bigint::text,true);
SELECT set_config('app.context_signature',repeat('0',64),true);
DO $$
BEGIN
  IF core.current_user_id() IS NOT NULL OR core.current_tenant_id() IS NOT NULL THEN
    RAISE EXCEPTION 'Forged GUC context was accepted';
  END IF;
  IF core.is_platform_admin() THEN
    RAISE EXCEPTION 'Forged GUC context gained platform-admin privileges';
  END IF;
END $$;
ROLLBACK;

-- Valid signature and cross-tenant access are exercised by rls-smoke.sql.
