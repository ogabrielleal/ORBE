BEGIN;
-- Scoped operational capabilities for the owner of a newly paid office.
-- Existing partner roles, platform roles and approval permissions are unchanged.
INSERT INTO core.roles(code,name,scope) VALUES ('partner-erp','Operação do escritório','tenant');
INSERT INTO core.role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
 WHERE r.code='partner-erp' AND p.code IN (
  'accounting.journal.read','accounting.chart.manage','accounting.journal.manage','accounting.engine.calculate',
  'accounting.reconciliation.manage','accounting.asset.manage',
  'fiscal.documents.read','fiscal.documents.manage','fiscal.assessment.read','fiscal.engine.calculate',
  'fiscal.obligations.read','fiscal.obligations.manage','fiscal.xml.read','fiscal.xml.import',
  'payroll.employer.manage','payroll.employee.manage','payroll.event.manage','payroll.leave.manage',
  'payroll.time.manage','payroll.run.read','payroll.run.detail','payroll.engine.calculate',
  'corporate.case.manage','corporate.case.read','engine.rules.read'
 );

CREATE FUNCTION core.bind_paid_office_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,core AS $$
BEGIN
  IF NOT core.is_platform_admin() OR NEW.environment <> 'production' OR NOT EXISTS (
    SELECT 1 FROM core.tenants t JOIN core.membership_roles mr ON mr.tenant_id=t.id
    JOIN core.roles r ON r.id=mr.role_id
    WHERE t.id=NEW.tenant_id AND t.cnpj=NEW.cnpj AND t.slug='orbe-'||NEW.txid
      AND mr.user_id=NEW.owner_id AND r.code='partner-admin' AND t.created_at>=NEW.created_at
  ) THEN RAISE EXCEPTION 'Invalid paid office binding'; END IF;
  INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
    SELECT NEW.tenant_id,NEW.owner_id,id,'ALL' FROM core.roles WHERE code='partner-erp';
  IF NOT FOUND THEN RAISE EXCEPTION 'Office role missing'; END IF;
  RETURN NEW;
END
$$;
ALTER FUNCTION core.bind_paid_office_owner() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION core.bind_paid_office_owner() FROM PUBLIC;
CREATE TRIGGER bind_paid_office_owner AFTER UPDATE OF status ON saas.pix_orders
 FOR EACH ROW WHEN (NEW.status='active' AND OLD.status='pending') EXECUTE FUNCTION core.bind_paid_office_owner();
COMMIT;
