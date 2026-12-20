-- Fix the original automatically shortened constraint name in 016. The
-- environment-specific unique key created by 017 remains in force.
BEGIN;
SET ROLE orbe_owner;
ALTER TABLE government.submission_packages
  DROP CONSTRAINT IF EXISTS submission_packages_tenant_id_source_document_id_package_ty_key;
RESET ROLE;

-- Preserve the signed admin check and the advisory lock. Use the SLA, assignment
-- and notification columns actually created by migrations 001, 003 and 006.
CREATE OR REPLACE FUNCTION ops.process_overdue_work_items()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,ops,core,notifications AS $$
DECLARE t record; total integer := 0;
BEGIN
  IF core.is_platform_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'platform admin required' USING ERRCODE='42501';
  END IF;
  IF NOT pg_try_advisory_xact_lock(918273645) THEN RETURN 0; END IF;
  FOR t IN
    SELECT w.tenant_id,w.id,w.work_code,w.due_at,w.title,
           CASE WHEN w.visibility='partner' THEN i.requested_by END AS requested_by,
           CASE WHEN w.due_at <= now() THEN 'breached' ELSE 'warning' END AS kind
    FROM ops.work_items w
    LEFT JOIN ops.intake_requests i ON i.tenant_id=w.tenant_id AND i.id=w.intake_request_id
    WHERE w.due_at <= now()+interval '24 hours'
      AND w.status NOT IN ('completed','cancelled','delivered','waiting_partner')
      AND w.sla_paused_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM ops.sla_events e
        WHERE e.tenant_id=w.tenant_id AND e.work_item_id=w.id
          AND e.event_type=CASE WHEN w.due_at <= now() THEN 'breached' ELSE 'warning' END
      )
    ORDER BY w.due_at,w.id LIMIT 500
  LOOP
    INSERT INTO ops.sla_events(tenant_id,work_item_id,event_type,reason)
    VALUES(t.tenant_id,t.id,t.kind,CASE t.kind WHEN 'warning' THEN 'Prazo nas próximas 24 horas.'
      ELSE 'Prazo operacional excedido.' END);

    INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id)
    SELECT t.tenant_id,r.user_id,'sla.'||t.kind,
      CASE t.kind WHEN 'warning' THEN 'Prazo próximo' ELSE 'Tarefa com prazo excedido' END,
      'A tarefa '||t.work_code||CASE t.kind WHEN 'warning' THEN ' vence nas próximas 24 horas.'
        ELSE ' ultrapassou o prazo registrado.' END,'work_item',t.id::text
    FROM (
      SELECT a.user_id FROM ops.task_assignments a WHERE a.tenant_id=t.tenant_id AND a.work_item_id=t.id
      UNION SELECT t.requested_by WHERE t.requested_by IS NOT NULL
    ) r;

    IF t.kind='breached' THEN
      INSERT INTO notifications.events(tenant_id,recipient_user_id,event_type,payload,idempotency_key)
      SELECT t.tenant_id,a.user_id,'task.overdue',
        jsonb_build_object('title','Tarefa em atraso','body',t.title,'workItemId',t.id,'dueAt',t.due_at),
        concat_ws(':','task.overdue',t.tenant_id,t.id,a.user_id)
      FROM ops.task_assignments a
      WHERE a.tenant_id=t.tenant_id AND a.work_item_id=t.id AND a.assignment_type IN ('executor','reviewer')
      ON CONFLICT(idempotency_key) DO NOTHING;
    END IF;
    total := total + 1;
  END LOOP;
  RETURN total;
END $$;
ALTER FUNCTION ops.process_overdue_work_items() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION ops.process_overdue_work_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.process_overdue_work_items() TO orbe_app;
COMMIT;
