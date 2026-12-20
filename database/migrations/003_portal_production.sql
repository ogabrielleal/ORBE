BEGIN;
SET ROLE orbe_owner;

CREATE TABLE IF NOT EXISTS ops.intake_requests (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  request_code text NOT NULL,
  establishment_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  department_code text NOT NULL CHECK (department_code IN ('FISCAL','ACCOUNTING','PAYROLL','CORPORATE','GENERAL')),
  service_code text NOT NULL,
  competence char(7),
  subject text NOT NULL,
  description text,
  priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
  status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','triage','waiting_partner','accepted','rejected','converted','cancelled')),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,request_code), UNIQUE(tenant_id,idempotency_key),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,requested_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  CHECK(competence IS NULL OR competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

CREATE TABLE IF NOT EXISTS ops.intake_request_documents (
  tenant_id uuid NOT NULL,
  intake_request_id uuid NOT NULL,
  document_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,intake_request_id,document_id),
  FOREIGN KEY(tenant_id,intake_request_id) REFERENCES ops.intake_requests(tenant_id,id),
  FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ops.work_item_dependencies (
  tenant_id uuid NOT NULL,
  work_item_id uuid NOT NULL,
  depends_on_work_item_id uuid NOT NULL,
  dependency_type text NOT NULL DEFAULT 'finish_to_start' CHECK(dependency_type IN ('finish_to_start','start_to_start')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,work_item_id,depends_on_work_item_id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,depends_on_work_item_id) REFERENCES ops.work_items(tenant_id,id),
  CHECK(work_item_id <> depends_on_work_item_id)
);

CREATE TABLE IF NOT EXISTS ops.work_item_checklist_items (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  work_item_id uuid NOT NULL,
  item_code text NOT NULL,
  title text NOT NULL,
  required boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','not_applicable')),
  completed_by uuid,
  completed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,work_item_id,item_code),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,completed_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS ops.work_item_comments (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  work_item_id uuid NOT NULL,
  author_user_id uuid NOT NULL,
  visibility text NOT NULL DEFAULT 'partner' CHECK(visibility IN ('partner','internal')),
  message text NOT NULL CHECK(length(trim(message)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,author_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS ops.work_item_approvals (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  work_item_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  approver_user_id uuid,
  approval_type text NOT NULL CHECK(approval_type IN ('partner_acceptance','technical_release','delivery_acceptance')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
  decision_notes text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,requested_by) REFERENCES core.tenant_memberships(tenant_id,user_id),
  FOREIGN KEY(tenant_id,approver_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS ops.sla_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  work_item_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN ('started','paused','resumed','warning','breached','delivered','completed')),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id),
  FOREIGN KEY(tenant_id,actor_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS ops.deliveries (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  delivery_code text NOT NULL,
  establishment_id uuid NOT NULL,
  competence char(7),
  department_code text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ready','delivered','acknowledged','cancelled')),
  created_by uuid NOT NULL,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,delivery_code),
  FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
  FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE TABLE IF NOT EXISTS ops.delivery_items (
  tenant_id uuid NOT NULL,
  delivery_id uuid NOT NULL,
  document_id uuid NOT NULL,
  work_item_id uuid,
  item_label text NOT NULL,
  PRIMARY KEY(tenant_id,delivery_id,document_id),
  FOREIGN KEY(tenant_id,delivery_id) REFERENCES ops.deliveries(tenant_id,id),
  FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id),
  FOREIGN KEY(tenant_id,work_item_id) REFERENCES ops.work_items(tenant_id,id)
);

CREATE TABLE IF NOT EXISTS ops.portal_notifications (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL,
  notification_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  entity_type text,
  entity_id text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,recipient_user_id) REFERENCES core.tenant_memberships(tenant_id,user_id)
);

CREATE INDEX IF NOT EXISTS ix_intake_queue ON ops.intake_requests(tenant_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS ix_comments_task ON ops.work_item_comments(tenant_id,work_item_id,created_at);
CREATE INDEX IF NOT EXISTS ix_approvals_pending ON ops.work_item_approvals(tenant_id,status,requested_at);
CREATE INDEX IF NOT EXISTS ix_sla_task ON ops.sla_events(tenant_id,work_item_id,occurred_at);
CREATE INDEX IF NOT EXISTS ix_deliveries_establishment ON ops.deliveries(tenant_id,establishment_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ix_notifications_inbox ON ops.portal_notifications(tenant_id,recipient_user_id,read_at,created_at DESC);

-- Reuse the existing documents and work_items tables; this migration extends their lifecycle, not duplicates it.
RESET ROLE;
GRANT USAGE,CREATE ON SCHEMA ops TO orbe_identity_owner;
GRANT USAGE ON SCHEMA core TO orbe_identity_owner;
ALTER TABLE ops.work_items ADD COLUMN IF NOT EXISTS intake_request_id uuid;
ALTER TABLE ops.work_items ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE ops.work_items ADD COLUMN IF NOT EXISTS sla_due_at timestamptz;
ALTER TABLE ops.work_items ADD COLUMN IF NOT EXISTS sla_paused_at timestamptz;
ALTER TABLE ops.work_items ADD COLUMN IF NOT EXISTS sla_remaining_seconds integer;
ALTER TABLE ops.work_items ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'partner' CHECK(visibility IN ('partner','internal'));
ALTER TABLE docs.documents ADD COLUMN IF NOT EXISTS department_code text NOT NULL DEFAULT 'GENERAL' CHECK(department_code IN ('GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE'));
CREATE INDEX IF NOT EXISTS ix_documents_department ON docs.documents(tenant_id,department_code,uploaded_at DESC);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='work_items_intake_request_fk') THEN
    ALTER TABLE ops.work_items ADD CONSTRAINT work_items_intake_request_fk
      FOREIGN KEY(tenant_id,intake_request_id) REFERENCES ops.intake_requests(tenant_id,id);
  END IF;
END $$;

-- RLS: all portal/production rows are tenant scoped and require an active membership.
DO $$ DECLARE t regclass; BEGIN
 FOREACH t IN ARRAY ARRAY[
  'ops.intake_requests'::regclass,'ops.intake_request_documents'::regclass,
  'ops.work_item_dependencies'::regclass,'ops.work_item_checklist_items'::regclass,
  'ops.work_item_comments'::regclass,'ops.work_item_approvals'::regclass,
  'ops.sla_events'::regclass,'ops.deliveries'::regclass,'ops.delivery_items'::regclass,
  'ops.portal_notifications'::regclass
 ] LOOP
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_active_member ON %s USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
 END LOOP;
END $$;

INSERT INTO core.permissions(code,description) VALUES
 ('portal.intake.read','Consultar solicitações do portal'),('portal.intake.write','Criar solicitações do portal'),
 ('portal.approval.write','Decidir aprovações do parceiro'),('portal.delivery.read','Consultar entregas'),
 ('portal.delivery.acknowledge','Confirmar recebimento de entregas'),
 ('documents.download','Baixar documentos autorizados'),('workflow.assign','Atribuir tarefas'),
 ('workflow.transition','Alterar status de tarefas'),('workflow.comment','Comentar tarefas'),
 ('workflow.checklist','Executar checklists'),('workflow.dependency','Gerenciar dependências'),
 ('workflow.sla.manage','Gerenciar prazos e SLA')
ON CONFLICT(code) DO NOTHING;

-- Partner administrators can submit/track/approve their own work; operators can submit and track only.
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-admin' AND p.code IN ('portal.intake.read','portal.intake.write','portal.approval.write','portal.delivery.read','portal.delivery.acknowledge','documents.download','documents.write','workflow.read','workflow.comment')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='partner-operator' AND p.code IN ('portal.intake.read','portal.intake.write','portal.delivery.read','portal.delivery.acknowledge','documents.download','documents.write','workflow.read','workflow.comment')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code IN ('orbe-manager','orbe-coordinator') AND p.code IN ('portal.intake.read','portal.intake.write','portal.approval.write','portal.delivery.read','portal.delivery.acknowledge','documents.download','workflow.read','workflow.execute','workflow.review','workflow.assign','workflow.transition','workflow.comment','workflow.checklist','workflow.dependency','workflow.sla.manage','documents.read','documents.write')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-analyst' AND p.code IN ('portal.intake.read','documents.read','documents.write','documents.download','workflow.read','workflow.execute','workflow.transition','workflow.comment','workflow.checklist')
ON CONFLICT DO NOTHING;
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE r.code='orbe-reviewer' AND p.code IN ('portal.intake.read','documents.read','documents.download','workflow.read','workflow.review','workflow.transition','workflow.comment','workflow.checklist')
ON CONFLICT DO NOTHING;

GRANT SELECT,INSERT,UPDATE,DELETE ON ops.intake_requests,ops.intake_request_documents,
 ops.work_item_dependencies,ops.work_item_checklist_items,ops.work_item_comments,
 ops.work_item_approvals,ops.sla_events,ops.deliveries,ops.delivery_items,
 ops.portal_notifications TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON ops.work_items,ops.work_item_status_history,ops.obligations TO orbe_app;
GRANT SELECT,INSERT,UPDATE ON docs.documents,docs.work_item_documents TO orbe_app;
GRANT USAGE ON SCHEMA ops,docs TO orbe_app;

-- Background SLA monitor. Advisory lock prevents duplicate work across API replicas.
CREATE OR REPLACE FUNCTION ops.process_overdue_work_items()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ops,core AS $$
DECLARE t record; total integer := 0;
BEGIN
 IF NOT core.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501'; END IF;
 IF NOT pg_try_advisory_xact_lock(918273645) THEN RETURN 0; END IF;
 -- Warning window: notify assigned operators and the partner requester once, 24 hours before due time.
 FOR t IN
   SELECT w.tenant_id,w.id,w.work_code,w.due_at,i.requested_by
   FROM ops.work_items w
   LEFT JOIN ops.intake_requests i ON i.tenant_id=w.tenant_id AND i.id=w.intake_request_id
   WHERE w.due_at IS NOT NULL AND w.due_at > now() AND w.due_at <= now()+interval '24 hours'
     AND w.status NOT IN ('completed','cancelled','delivered','waiting_partner')
     AND NOT EXISTS(SELECT 1 FROM ops.sla_events s WHERE s.tenant_id=w.tenant_id AND s.work_item_id=w.id AND s.event_type='warning')
   ORDER BY w.due_at LIMIT 500
 LOOP
   INSERT INTO ops.sla_events(tenant_id,work_item_id,event_type,reason)
   VALUES(t.tenant_id,t.id,'warning','Aviso automático: prazo previsto nas próximas 24 horas.');
   INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id)
   SELECT t.tenant_id,recipients.user_id,'sla.warning','Prazo próximo',
     'A tarefa '||t.work_code||' vence nas próximas 24 horas. Verifique o andamento.',
     'work_item',t.id::text
   FROM (SELECT a.user_id FROM ops.task_assignments a WHERE a.tenant_id=t.tenant_id AND a.work_item_id=t.id
         UNION SELECT t.requested_by WHERE t.requested_by IS NOT NULL) recipients;
   total := total + 1;
 END LOOP;
 FOR t IN
   SELECT w.tenant_id,w.id,w.work_code,w.due_at,i.requested_by
   FROM ops.work_items w
   LEFT JOIN ops.intake_requests i ON i.tenant_id=w.tenant_id AND i.id=w.intake_request_id
   WHERE w.due_at IS NOT NULL AND w.due_at < now()
     AND w.status NOT IN ('completed','cancelled','delivered','waiting_partner')
     AND NOT EXISTS(SELECT 1 FROM ops.sla_events s WHERE s.tenant_id=w.tenant_id AND s.work_item_id=w.id AND s.event_type='breached')
   ORDER BY w.due_at
   LIMIT 500
 LOOP
   INSERT INTO ops.sla_events(tenant_id,work_item_id,event_type,reason)
   VALUES(t.tenant_id,t.id,'breached','Prazo operacional excedido; notificação automática do monitor de SLA.');
   INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id)
   SELECT t.tenant_id,recipients.user_id,'sla.breached','Tarefa com prazo excedido',
     'A tarefa '||t.work_code||' ultrapassou o prazo registrado. Verifique a fila e registre justificativa ou nova previsão.',
     'work_item',t.id::text
   FROM (SELECT a.user_id FROM ops.task_assignments a WHERE a.tenant_id=t.tenant_id AND a.work_item_id=t.id
         UNION SELECT t.requested_by WHERE t.requested_by IS NOT NULL) recipients;
   total := total + 1;
 END LOOP;
 RETURN total;
END $$;
ALTER FUNCTION ops.process_overdue_work_items() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION ops.process_overdue_work_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.process_overdue_work_items() TO orbe_app;

-- Reusable published process definitions. These are global templates; actual tasks are tenant-scoped.
INSERT INTO ops.process_definitions(code,name,department_code,active) VALUES
 ('PORTAL.GENERAL.REQUEST','Solicitação geral do parceiro','GENERAL',true),
 ('PORTAL.FISCAL.INTAKE','Entrada fiscal','FISCAL',true),
 ('PORTAL.ACCOUNTING.INTAKE','Entrada contábil','ACCOUNTING',true),
 ('PORTAL.PAYROLL.INTAKE','Entrada de Departamento Pessoal','PAYROLL',true)
ON CONFLICT(code) DO NOTHING;
INSERT INTO ops.process_versions(process_definition_id,version_number,process_config,published_at)
SELECT p.id,1,jsonb_build_object('initialStatus','received','reviewRequired',true,'source','portal'),now()
FROM ops.process_definitions p
WHERE p.code LIKE 'PORTAL.%'
ON CONFLICT(process_definition_id,version_number) DO NOTHING;

RESET ROLE;
GRANT SELECT ON ops.work_items,ops.task_assignments TO orbe_identity_owner;
GRANT SELECT ON ops.intake_requests TO orbe_identity_owner;
GRANT SELECT,INSERT ON ops.sla_events,ops.portal_notifications TO orbe_identity_owner;
COMMIT;
