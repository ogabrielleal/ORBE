-- E-mail notices of the client portal. Off until the office turns them on. The message only says that there is news, never what it is.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE portal.mail_settings(
 tenant_id uuid PRIMARY KEY REFERENCES core.tenants(id),mode text NOT NULL CHECK(mode IN ('off','soon','daily')),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE portal.mail_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal.mail_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON portal.mail_settings TO orbe_app USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))
 WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id));
CREATE POLICY portal_client_read ON portal.mail_settings AS RESTRICTIVE FOR SELECT TO orbe_app USING (NOT (SELECT core.portal_restricted()));
CREATE POLICY portal_client_insert ON portal.mail_settings AS RESTRICTIVE FOR INSERT TO orbe_app WITH CHECK (NOT (SELECT core.portal_restricted()));
CREATE POLICY portal_client_update ON portal.mail_settings AS RESTRICTIVE FOR UPDATE TO orbe_app USING (NOT (SELECT core.portal_restricted())) WITH CHECK (NOT (SELECT core.portal_restricted()));
GRANT SELECT,INSERT,UPDATE ON portal.mail_settings TO orbe_app;

-- Each notice enters at most one e-mail.
ALTER TABLE ops.portal_notifications ADD COLUMN emailed_at timestamptz;
CREATE INDEX ix_portal_notifications_mail ON ops.portal_notifications(tenant_id,created_at) WHERE read_at IS NULL AND emailed_at IS NULL;
GRANT UPDATE(emailed_at) ON ops.portal_notifications TO orbe_app;
COMMIT;
