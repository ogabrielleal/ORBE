-- Sectors each person of the office is told about by e-mail. No row means every sector, so nobody stops receiving by accident.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE portal.mail_sectors(
 tenant_id uuid NOT NULL REFERENCES core.tenants(id),user_id uuid NOT NULL,
 sectors text[] NOT NULL CHECK(cardinality(sectors)>0 AND sectors<@ARRAY['GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE']::text[]),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,user_id),FOREIGN KEY(tenant_id,user_id) REFERENCES core.tenant_memberships(tenant_id,user_id) ON DELETE CASCADE);
ALTER TABLE portal.mail_sectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal.mail_sectors FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON portal.mail_sectors TO orbe_app USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
 WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY portal_client_read ON portal.mail_sectors AS RESTRICTIVE FOR SELECT TO orbe_app USING (NOT (SELECT core.portal_restricted()));
CREATE POLICY portal_client_insert ON portal.mail_sectors AS RESTRICTIVE FOR INSERT TO orbe_app WITH CHECK (NOT (SELECT core.portal_restricted()));
CREATE POLICY portal_client_update ON portal.mail_sectors AS RESTRICTIVE FOR UPDATE TO orbe_app USING (NOT (SELECT core.portal_restricted())) WITH CHECK (NOT (SELECT core.portal_restricted()));
CREATE POLICY portal_client_delete ON portal.mail_sectors AS RESTRICTIVE FOR DELETE TO orbe_app USING (NOT (SELECT core.portal_restricted()));
GRANT SELECT,INSERT,UPDATE,DELETE ON portal.mail_sectors TO orbe_app;

-- Who attends the portal. Whoever attends it may see the names, even without permission to manage users.
CREATE FUNCTION core.portal_team() RETURNS TABLE(user_id uuid,name text,sectors text[],receives boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
 SELECT u.id,coalesce(nullif(trim(u.full_name),''),u.email::text),c.sectors,
   NOT EXISTS(SELECT 1 FROM notifications.preferences p WHERE p.user_id=u.id AND p.channel='email' AND p.event_type='PORTAL_TEAM_DIGEST' AND NOT p.enabled)
 FROM core.tenant_memberships m JOIN core.users u ON u.id=m.user_id LEFT JOIN portal.mail_sectors c ON c.tenant_id=m.tenant_id AND c.user_id=m.user_id
 WHERE m.tenant_id=core.current_tenant_id() AND m.status='active' AND core.has_tenant_permission(m.tenant_id,'portal.client.manage')
   AND EXISTS(SELECT 1 FROM core.membership_roles mr JOIN core.role_permissions rp ON rp.role_id=mr.role_id JOIN core.permissions p ON p.id=rp.permission_id
     WHERE mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id AND mr.department_code IN ('ALL','ADMIN') AND p.code='portal.client.manage');
$$;
REVOKE ALL ON FUNCTION core.portal_team() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.portal_team() TO orbe_app;
COMMIT;
