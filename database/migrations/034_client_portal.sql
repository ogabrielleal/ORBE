-- Client portal. A person of a client company sees only the companies and sectors released to them, enforced here and not only in the API.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE SCHEMA portal;
REVOKE ALL ON SCHEMA portal FROM PUBLIC;
GRANT USAGE ON SCHEMA portal TO orbe_app,orbe_identity_owner;

INSERT INTO core.roles(code,name,scope) VALUES('portal-client','Cliente do escritório','tenant');
INSERT INTO core.permissions(code,description) VALUES
 ('portal.client.use','Usar o portal do cliente nas empresas liberadas'),
 ('portal.client.manage','Atender o portal do cliente: acessos, solicitações, publicações e avisos');
INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p
WHERE (p.code='portal.client.use' AND r.code IN ('portal-client','partner-admin','partner-erp','partner-operator','orbe-manager','orbe-coordinator','orbe-analyst','orbe-reviewer'))
   OR (p.code='portal.client.manage' AND r.code IN ('partner-admin','partner-erp','orbe-manager','orbe-coordinator','orbe-analyst'));

CREATE TABLE portal.access(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),establishment_id uuid NOT NULL,
 user_id uuid,invitation_id uuid REFERENCES core.user_invitations(id) ON DELETE SET NULL,
 profile text NOT NULL CHECK(profile IN ('owner','hr','finance','viewer')),
 sectors text[] NOT NULL CHECK(cardinality(sectors)>0 AND sectors<@ARRAY['GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE']),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),revoked_at timestamptz,revoked_by uuid,
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),
 FOREIGN KEY(tenant_id,user_id) REFERENCES core.tenant_memberships(tenant_id,user_id));
CREATE UNIQUE INDEX ux_portal_access_user ON portal.access(tenant_id,user_id,establishment_id) WHERE revoked_at IS NULL AND user_id IS NOT NULL;
CREATE UNIQUE INDEX ux_portal_access_invitation ON portal.access(tenant_id,invitation_id,establishment_id) WHERE revoked_at IS NULL AND user_id IS NULL;
CREATE INDEX ix_portal_access_company ON portal.access(tenant_id,establishment_id);

-- A person with any office role is staff. Only who has the client role alone is restricted.
CREATE FUNCTION core.is_portal_client(p_tenant_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT coalesce(bool_and(r.code='portal-client'),false) FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id
 WHERE mr.tenant_id=p_tenant_id AND mr.user_id=core.current_user_id();
$$;
CREATE FUNCTION core.portal_restricted() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT core.is_portal_client(core.current_tenant_id());
$$;
CREATE FUNCTION core.portal_scopes() RETURNS TABLE(establishment_id uuid,sector text,can_write boolean,can_manage boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
 SELECT a.establishment_id,s.sector,a.profile<>'viewer',a.profile='owner' FROM portal.access a CROSS JOIN LATERAL unnest(a.sectors) AS s(sector)
 WHERE a.tenant_id=core.current_tenant_id() AND a.user_id=core.current_user_id() AND a.revoked_at IS NULL
   AND core.has_active_tenant_membership(a.tenant_id);
$$;

-- Accepting any invitation failed: the output column tenant_id clashed with the column of the tables. Same body, with the conflict resolved.
CREATE OR REPLACE FUNCTION core.accept_tenant_invitation(p_tenant_id uuid, p_token_hash character, p_user_id uuid)
 RETURNS TABLE(tenant_id uuid, role_code text, department_code text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'core'
AS $function$
#variable_conflict use_column
DECLARE inv core.user_invitations%ROWTYPE; usr core.users%ROWTYPE;
BEGIN
 IF core.current_user_id() IS NULL OR p_user_id IS DISTINCT FROM core.current_user_id() THEN
   RAISE EXCEPTION 'invitation must be accepted by the authenticated identity' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM core.tenants WHERE id=p_tenant_id AND status='active') THEN RAISE EXCEPTION 'tenant is not active' USING ERRCODE='42501'; END IF;
 SELECT * INTO inv FROM core.user_invitations WHERE tenant_id=p_tenant_id AND token_hash=p_token_hash AND status='pending' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'invitation invalid or expired' USING ERRCODE='P0002'; END IF;
 SELECT * INTO usr FROM core.users WHERE id=p_user_id AND status='active';
 IF NOT FOUND OR lower(usr.email)<>lower(inv.email) THEN RAISE EXCEPTION 'identity does not match invitation' USING ERRCODE='42501'; END IF;
 INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at) VALUES(inv.tenant_id,p_user_id,'active',now())
 ON CONFLICT(tenant_id,user_id) DO UPDATE SET status='active',joined_at=COALESCE(core.tenant_memberships.joined_at,now());
 INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
 SELECT inv.tenant_id,p_user_id,r.id,inv.department_code FROM core.roles r WHERE r.code=inv.role_code ON CONFLICT DO NOTHING;
 UPDATE core.user_invitations SET status='accepted',accepted_user_id=p_user_id,token_hash=repeat('0',64) WHERE id=inv.id;
 INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES(p_tenant_id,p_user_id,'membership.invitation_accepted','user_invitation',inv.id::text,jsonb_build_object('role',inv.role_code,'department',inv.department_code));
 RETURN QUERY SELECT inv.tenant_id,inv.role_code,inv.department_code;
END $function$;
CREATE FUNCTION core.portal_link_invitation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
BEGIN
 UPDATE portal.access a SET revoked_at=now(),revoked_by=NEW.accepted_user_id WHERE a.tenant_id=NEW.tenant_id AND a.user_id=NEW.accepted_user_id AND a.revoked_at IS NULL
   AND EXISTS(SELECT 1 FROM portal.access n WHERE n.tenant_id=a.tenant_id AND n.invitation_id=NEW.id AND n.establishment_id=a.establishment_id AND n.revoked_at IS NULL);
 UPDATE portal.access SET user_id=NEW.accepted_user_id WHERE tenant_id=NEW.tenant_id AND invitation_id=NEW.id AND revoked_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER portal_link_invitation AFTER UPDATE OF status ON core.user_invitations FOR EACH ROW
 WHEN (NEW.status='accepted' AND OLD.status='pending' AND NEW.role_code='portal-client') EXECUTE FUNCTION core.portal_link_invitation();

-- The office, or the owner of the company, may manage who enters.
CREATE FUNCTION core.portal_can_manage(p_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT CASE WHEN core.portal_restricted() THEN EXISTS(SELECT 1 FROM core.portal_scopes() s WHERE s.establishment_id=p_company AND s.can_manage)
   ELSE core.has_tenant_permission(core.current_tenant_id(),'portal.client.manage') END;
$$;
CREATE FUNCTION core.portal_invite(p_company uuid,p_email text,p_name text,p_profile text,p_sectors text[],p_hash char(64))
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
DECLARE t uuid:=core.current_tenant_id(); me uuid:=core.current_user_id(); mail text:=lower(trim(p_email)); person uuid; invite uuid; staff boolean;
BEGIN
 IF NOT core.portal_can_manage(p_company) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE='42501'; END IF;
 IF core.portal_restricted() AND (p_profile='owner' OR NOT p_sectors<@(SELECT array_agg(sector) FROM core.portal_scopes() WHERE establishment_id=p_company AND can_manage)) THEN
   RAISE EXCEPTION 'not allowed' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM core.establishments WHERE tenant_id=t AND id=p_company AND status='active') THEN RAISE EXCEPTION 'company' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(t||':portal-invite:'||mail,0));
 -- Accepting an invitation reactivates the membership with its old roles, so a former member of the staff cannot become a client.
 IF EXISTS(SELECT 1 FROM core.users u JOIN core.membership_roles mr ON mr.user_id=u.id AND mr.tenant_id=t JOIN core.roles r ON r.id=mr.role_id WHERE lower(u.email)=mail AND r.code<>'portal-client') THEN
   RAISE EXCEPTION 'staff' USING ERRCODE='23505'; END IF;
 SELECT u.id INTO person FROM core.users u JOIN core.tenant_memberships m ON m.user_id=u.id WHERE m.tenant_id=t AND lower(u.email)=mail AND m.status='active';
 IF FOUND THEN
   SELECT bool_or(r.code<>'portal-client') INTO staff FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE mr.tenant_id=t AND mr.user_id=person;
   IF coalesce(staff,true) THEN RAISE EXCEPTION 'staff' USING ERRCODE='23505'; END IF;
   UPDATE portal.access SET revoked_at=now(),revoked_by=me WHERE tenant_id=t AND user_id=person AND establishment_id=p_company AND revoked_at IS NULL;
   INSERT INTO portal.access(tenant_id,establishment_id,user_id,profile,sectors,created_by) VALUES(t,p_company,person,p_profile,p_sectors,me);
   RETURN 'linked';
 END IF;
 SELECT id INTO invite FROM core.user_invitations WHERE tenant_id=t AND email=mail AND status='pending' AND expires_at>now() FOR UPDATE;
 IF FOUND THEN
   IF EXISTS(SELECT 1 FROM core.user_invitations WHERE id=invite AND role_code<>'portal-client') THEN RAISE EXCEPTION 'staff' USING ERRCODE='23505'; END IF;
   UPDATE core.user_invitations SET token_hash=p_hash,expires_at=now()+interval '7 days' WHERE id=invite;
   UPDATE portal.access SET revoked_at=now(),revoked_by=me WHERE tenant_id=t AND invitation_id=invite AND establishment_id=p_company AND revoked_at IS NULL;
 ELSE
   DELETE FROM core.user_invitations WHERE tenant_id=t AND email=mail AND role_code='portal-client';
   INSERT INTO core.user_invitations(tenant_id,email,full_name,role_code,department_code,invited_by,expires_at,token_hash)
   VALUES(t,mail,trim(p_name),'portal-client','ALL',me,now()+interval '7 days',p_hash) RETURNING id INTO invite;
 END IF;
 INSERT INTO portal.access(tenant_id,establishment_id,invitation_id,profile,sectors,created_by) VALUES(t,p_company,invite,p_profile,p_sectors,me);
 RETURN 'invited';
END $$;
CREATE FUNCTION core.portal_people(p_company uuid) RETURNS TABLE(id uuid,name text,email text,profile text,sectors text[],status text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
 SELECT a.id,coalesce(u.full_name,i.full_name),coalesce(u.email,i.email),a.profile,a.sectors,
   CASE WHEN a.user_id IS NOT NULL THEN 'active' WHEN i.status='pending' AND i.expires_at>now() THEN 'invited' ELSE 'expired' END,a.created_at
 FROM portal.access a LEFT JOIN core.users u ON u.id=a.user_id LEFT JOIN core.user_invitations i ON i.id=a.invitation_id
 WHERE a.tenant_id=core.current_tenant_id() AND a.establishment_id=p_company AND a.revoked_at IS NULL AND core.portal_can_manage(p_company)
 ORDER BY 2;
$$;
CREATE FUNCTION core.portal_revoke(p_access uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
DECLARE a portal.access%ROWTYPE;
BEGIN
 SELECT * INTO a FROM portal.access WHERE tenant_id=core.current_tenant_id() AND id=p_access AND revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT core.portal_can_manage(a.establishment_id) THEN RETURN false; END IF;
 IF core.portal_restricted() AND (a.profile='owner' OR a.user_id=core.current_user_id()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE='42501'; END IF;
 UPDATE portal.access SET revoked_at=now(),revoked_by=core.current_user_id() WHERE tenant_id=a.tenant_id AND id=a.id;
 IF a.user_id IS NULL AND NOT EXISTS(SELECT 1 FROM portal.access WHERE tenant_id=a.tenant_id AND invitation_id=a.invitation_id AND revoked_at IS NULL) THEN
   DELETE FROM core.user_invitations WHERE id=a.invitation_id AND status='pending'; END IF;
 RETURN true;
END $$;
CREATE FUNCTION core.portal_notify_office(p_type text,p_title text,p_body text,p_entity text,p_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,core,ops AS $$
 INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id)
 SELECT DISTINCT m.tenant_id,m.user_id,p_type,p_title,p_body,p_entity,p_id FROM core.tenant_memberships m
 JOIN core.membership_roles mr ON mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id JOIN core.role_permissions rp ON rp.role_id=mr.role_id
 JOIN core.permissions p ON p.id=rp.permission_id AND p.code='portal.client.manage'
 WHERE m.tenant_id=core.current_tenant_id() AND m.status='active' AND core.has_active_tenant_membership(core.current_tenant_id());
$$;
-- Totals of the office that a client cannot read, needed to respect its limits.
CREATE FUNCTION core.storage_used() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT coalesce(sum(byte_size),0)::bigint FROM docs.documents WHERE tenant_id=core.current_tenant_id() AND status IN ('active','archived')
   AND core.has_active_tenant_membership(core.current_tenant_id());
$$;
-- A client needs to know that the month is closed, without reading the closures of the office.
CREATE FUNCTION core.portal_payroll_closed(p_company uuid,p_competence text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT EXISTS(SELECT 1 FROM payroll.period_closures c JOIN payroll.employers e ON e.tenant_id=c.tenant_id AND e.id=c.employer_id
   WHERE c.tenant_id=core.current_tenant_id() AND e.establishment_id=p_company AND c.competence=p_competence)
   AND core.has_active_tenant_membership(core.current_tenant_id());
$$;
CREATE FUNCTION core.ai_month_spent() RETURNS float8 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core AS $$
 SELECT coalesce(sum(cost_micros),0)::float8/1000000 FROM ai.calls WHERE tenant_id=core.current_tenant_id() AND created_at>=date_trunc('month',now())
   AND core.has_active_tenant_membership(core.current_tenant_id());
$$;

CREATE TABLE portal.settings(
 tenant_id uuid NOT NULL,establishment_id uuid NOT NULL,payroll_day smallint NOT NULL DEFAULT 20 CHECK(payroll_day BETWEEN 1 AND 28),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,establishment_id),
 FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id));
CREATE TABLE portal.publication_rules(
 tenant_id uuid NOT NULL REFERENCES core.tenants(id),report text NOT NULL CHECK(report IN ('PAYROLL_SUMMARY','TAX_SUMMARY','TRIAL_BALANCE')),
 mode text NOT NULL CHECK(mode IN ('off','review','automatic')),updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,report));
CREATE TABLE portal.news(
 tenant_id uuid NOT NULL REFERENCES core.tenants(id),id uuid NOT NULL DEFAULT gen_random_uuid(),title text NOT NULL CHECK(length(title) BETWEEN 3 AND 140),
 body text NOT NULL CHECK(length(body) BETWEEN 3 AND 2000),url text CHECK(url ~ '^https://' AND length(url)<=500),
 establishment_id uuid,regime_code text,sector text NOT NULL DEFAULT 'GENERAL' CHECK(sector IN ('GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE')),
 starts_on date NOT NULL DEFAULT current_date,ends_on date NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),removed_at timestamptz,
 PRIMARY KEY(tenant_id,id),CHECK(ends_on>=starts_on),FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id));
CREATE TABLE portal.events(
 tenant_id uuid NOT NULL REFERENCES core.tenants(id),id uuid NOT NULL DEFAULT gen_random_uuid(),establishment_id uuid,
 sector text NOT NULL DEFAULT 'GENERAL' CHECK(sector IN ('GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE')),
 kind text NOT NULL CHECK(kind IN ('EVENT','HOLIDAY','DEADLINE','CONTRACT_END','PAYMENT')),title text NOT NULL CHECK(length(title) BETWEEN 3 AND 140),
 event_date date NOT NULL,notes text CHECK(length(notes)<=1000),request_id uuid,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),removed_at timestamptz,
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id));
CREATE INDEX ix_portal_events_date ON portal.events(tenant_id,event_date);

-- Where each file is shown to the client: company / sector / month / type. The file itself stays in docs.documents.
CREATE TABLE portal.files(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),document_id uuid NOT NULL,establishment_id uuid NOT NULL,
 sector text NOT NULL CHECK(sector IN ('GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE')),competence char(7) CHECK(competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 kind text NOT NULL CHECK(kind ~ '^[A-Z][A-Z0-9_]{1,39}$'),title text NOT NULL CHECK(length(title) BETWEEN 1 AND 180),
 direction text CHECK(direction IN ('IN','OUT','TAKEN','PROVIDED')),origin text NOT NULL CHECK(origin IN ('office','client','system')),
 source_type text,source_id uuid,access_key text CHECK(length(access_key)<=80),amount_cents bigint,issued_on date,due_on date,needs text NOT NULL DEFAULT 'none' CHECK(needs IN ('none','read','approve','sign')),
 warning text CHECK(length(warning)<=300),imported_at timestamptz,published_at timestamptz,published_by uuid,removed_at timestamptz,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id),FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id));
CREATE UNIQUE INDEX ux_portal_files_document ON portal.files(tenant_id,document_id,establishment_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX ux_portal_files_source ON portal.files(tenant_id,source_type,source_id) WHERE source_id IS NOT NULL;
CREATE INDEX ix_portal_files_key ON portal.files(tenant_id,establishment_id,access_key) WHERE access_key IS NOT NULL;
CREATE INDEX ix_portal_files_folder ON portal.files(tenant_id,establishment_id,sector,competence);
-- Append only: who opened, approved, contested or signed, and the exact content (hash) that was on the screen.
CREATE TABLE portal.file_actions(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),file_id uuid NOT NULL,user_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('viewed','read','approved','contested','signed')),sha256 char(64) NOT NULL,signer_name text CHECK(length(signer_name)<=140),
 note text CHECK(length(note)<=1000),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,file_id) REFERENCES portal.files(tenant_id,id),FOREIGN KEY(tenant_id,user_id) REFERENCES core.tenant_memberships(tenant_id,user_id),
 CHECK((action='signed')=(signer_name IS NOT NULL)));
CREATE INDEX ix_portal_file_actions ON portal.file_actions(tenant_id,file_id);

CREATE TABLE portal.benefits(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),establishment_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('TRANSPORT','MEAL','FOOD','HEALTH','DENTAL','LIFE','CHILDCARE','OTHER')),name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
 amount_cents bigint CHECK(amount_cents>=0),discount_bps integer CHECK(discount_bps BETWEEN 0 AND 10000),active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,establishment_id,name),
 FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id));

-- Personal data stays encrypted. The columns in clear are enough for the queue and never name the person.
CREATE TABLE portal.requests(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,establishment_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('GENERAL','ADMISSION','VACATION','TERMINATION','ENTRIES','TIMESHEET','ABSENCE','CHANGE')),
 sector text NOT NULL CHECK(sector IN ('GENERAL','FISCAL','ACCOUNTING','PAYROLL','CORPORATE')),employee_id uuid,competence char(7) CHECK(competence ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sent','review','information','approved','rejected','cancelled')),
 subject_ciphertext bytea NOT NULL,payload_ciphertext bytea NOT NULL,checks jsonb NOT NULL DEFAULT '[]'::jsonb,result jsonb NOT NULL DEFAULT '{}'::jsonb,
 revision integer NOT NULL DEFAULT 1,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz,reviewed_by uuid,reviewed_at timestamptz,PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id),FOREIGN KEY(tenant_id,employee_id) REFERENCES payroll.employees(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES core.tenant_memberships(tenant_id,user_id),CHECK(status<>'approved' OR reviewed_by IS NOT NULL));
CREATE INDEX ix_portal_requests_queue ON portal.requests(tenant_id,status,updated_at);
CREATE INDEX ix_portal_requests_company ON portal.requests(tenant_id,establishment_id,kind);
CREATE TABLE portal.request_events(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),request_id uuid NOT NULL,status text NOT NULL,message text CHECK(length(message)<=2000),
 from_client boolean NOT NULL,actor_user_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,request_id) REFERENCES portal.requests(tenant_id,id));
CREATE INDEX ix_portal_request_events ON portal.request_events(tenant_id,request_id);
CREATE TABLE portal.request_documents(
 tenant_id uuid NOT NULL,request_id uuid NOT NULL,document_id uuid NOT NULL,kind text NOT NULL CHECK(kind ~ '^[A-Z][A-Z0-9_]{1,39}$'),PRIMARY KEY(tenant_id,request_id,document_id),
 FOREIGN KEY(tenant_id,request_id) REFERENCES portal.requests(tenant_id,id),FOREIGN KEY(tenant_id,document_id) REFERENCES docs.documents(tenant_id,id));
CREATE TABLE portal.time_models(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),establishment_id uuid NOT NULL,signature char(64) NOT NULL,mapping jsonb NOT NULL,
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,establishment_id,signature),
 FOREIGN KEY(tenant_id,establishment_id) REFERENCES core.establishments(tenant_id,id));
CREATE TABLE portal.candidate_links(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),request_id uuid NOT NULL,token_hash char(64) NOT NULL UNIQUE,expires_at timestamptz NOT NULL,
 payload_ciphertext bytea CHECK(octet_length(payload_ciphertext)<=60000),used_at timestamptz,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,request_id) REFERENCES portal.requests(tenant_id,id));

-- Public page of the candidate: reached only with the token, works once and returns nothing about the request beyond the company.
CREATE FUNCTION core.portal_link_open(p_hash char(64)) RETURNS TABLE(company text,expires_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,core,portal AS $$
 SELECT coalesce(e.trade_name,e.legal_name),l.expires_at FROM portal.candidate_links l JOIN portal.requests r ON r.tenant_id=l.tenant_id AND r.id=l.request_id
 JOIN core.establishments e ON e.tenant_id=r.tenant_id AND e.id=r.establishment_id JOIN core.tenants t ON t.id=l.tenant_id AND t.status='active'
 WHERE l.token_hash=p_hash AND l.used_at IS NULL AND l.expires_at>now() AND r.status IN ('draft','information');
$$;
CREATE FUNCTION core.portal_link_submit(p_hash char(64),p_payload bytea) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,core,portal,ops AS $$
DECLARE l portal.candidate_links%ROWTYPE; r portal.requests%ROWTYPE;
BEGIN
 SELECT * INTO l FROM portal.candidate_links WHERE token_hash=p_hash AND used_at IS NULL AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO r FROM portal.requests WHERE tenant_id=l.tenant_id AND id=l.request_id AND status IN ('draft','information');
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE portal.candidate_links SET payload_ciphertext=p_payload,used_at=now() WHERE tenant_id=l.tenant_id AND id=l.id;
 INSERT INTO ops.portal_notifications(tenant_id,recipient_user_id,notification_type,title,body,entity_type,entity_id)
 VALUES(l.tenant_id,l.created_by,'PORTAL_CANDIDATE','Dados do candidato recebidos','Abra a admissão '||r.code||' para conferir e usar os dados.','portal_request',r.id::text);
 RETURN true;
END $$;

DO $$ DECLARE f regprocedure; BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='core'
   AND p.proname IN ('is_portal_client','portal_restricted','portal_scopes','portal_link_invitation','portal_can_manage','portal_invite','portal_people','portal_revoke',
     'portal_notify_office','portal_payroll_closed','storage_used','ai_month_spent','portal_link_open','portal_link_submit') LOOP
   EXECUTE format('ALTER FUNCTION %s OWNER TO orbe_identity_owner',f);
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO orbe_app',f);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA docs,ai,payroll TO orbe_identity_owner;
GRANT SELECT ON payroll.period_closures,payroll.employers TO orbe_identity_owner;
GRANT SELECT ON docs.documents,ai.calls,core.establishments TO orbe_identity_owner;
GRANT SELECT,INSERT ON ops.portal_notifications TO orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE,DELETE ON core.user_invitations TO orbe_identity_owner;
GRANT SELECT,INSERT,UPDATE ON portal.access,portal.candidate_links TO orbe_identity_owner;
GRANT SELECT ON portal.requests TO orbe_identity_owner;

-- Every table of the office is closed to a client, except the ones listed below. A table created later must repeat this block.
DO $$
DECLARE t record; companies text:='(SELECT s.establishment_id FROM core.portal_scopes() s)'; hr text:='(SELECT s.establishment_id FROM core.portal_scopes() s WHERE s.sector=''PAYROLL'')';
 reading jsonb:=jsonb_build_object(
  'core.establishments','id IN '||companies,
  'tax.fiscal_documents','establishment_id IN (SELECT s.establishment_id FROM core.portal_scopes() s WHERE s.sector=''FISCAL'')',
  'tax.obligations','establishment_id IN (SELECT s.establishment_id FROM core.portal_scopes() s WHERE s.sector=''FISCAL'')',
  'ops.obligations','establishment_id IN '||companies,
  'ops.portal_notifications','recipient_user_id=core.current_user_id()',
  'payroll.employers','establishment_id IN '||hr,
  'payroll.employees','employer_id IN (SELECT e.id FROM payroll.employers e)',
  'payroll.leave_periods','employee_id IN (SELECT e.id FROM payroll.employees e)',
  'engine.calculation_defaults','establishment_id IN '||hr,
  'engine.rule_packs','department_code=''PAYROLL'' AND EXISTS '||hr,
  'engine.rule_versions','rule_pack_id IN (SELECT p.id FROM engine.rule_packs p)',
  'docs.documents','uploaded_by=core.current_user_id() OR id IN (SELECT f.document_id FROM portal.files f) OR id IN (SELECT x.document_id FROM portal.request_documents x) OR id IN (SELECT d.source_document_id FROM tax.fiscal_documents d)',
  'core.user_invitations','false','audit.events','false','ai.calls','false');
BEGIN
 FOR t IN SELECT n.nspname||'.'||c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='tenant_id' AND NOT a.attisdropped
   WHERE c.relkind IN ('r','p') AND c.relrowsecurity AND n.nspname<>'portal'
     AND n.nspname||'.'||c.relname NOT IN ('core.tenant_memberships','core.membership_roles','core.tenant_limits') LOOP
   EXECUTE format('CREATE POLICY portal_client_read ON %s AS RESTRICTIVE FOR SELECT TO orbe_app USING (NOT (SELECT core.portal_restricted()) OR (%s))',t.name,coalesce(reading->>t.name,'false'));
   -- A client may add a file, the record of an action and the record of an AI call. Nothing else is written directly.
   EXECUTE format('CREATE POLICY portal_client_insert ON %s AS RESTRICTIVE FOR INSERT TO orbe_app WITH CHECK (NOT (SELECT core.portal_restricted()) OR (%s))',t.name,
     CASE t.name WHEN 'docs.documents' THEN 'uploaded_by=core.current_user_id()' WHEN 'audit.events' THEN 'actor_user_id=core.current_user_id()' WHEN 'ai.calls' THEN 'true' ELSE 'false' END);
   EXECUTE format('CREATE POLICY portal_client_update ON %s AS RESTRICTIVE FOR UPDATE TO orbe_app USING (NOT (SELECT core.portal_restricted()) OR (%s))',t.name,
     CASE t.name WHEN 'ops.portal_notifications' THEN 'recipient_user_id=core.current_user_id()' ELSE 'false' END);
   EXECUTE format('CREATE POLICY portal_client_delete ON %s AS RESTRICTIVE FOR DELETE TO orbe_app USING (NOT (SELECT core.portal_restricted()))',t.name);
 END LOOP;
END $$;

DO $$
DECLARE t text; seen text:='(establishment_id,sector) IN (SELECT s.establishment_id,s.sector FROM core.portal_scopes() s)';
 writes text:='(establishment_id,sector) IN (SELECT s.establishment_id,s.sector FROM core.portal_scopes() s WHERE s.can_write)';
 hr text:='establishment_id IN (SELECT s.establishment_id FROM core.portal_scopes() s WHERE s.sector=''PAYROLL'')';
 hrw text:='establishment_id IN (SELECT s.establishment_id FROM core.portal_scopes() s WHERE s.sector=''PAYROLL'' AND s.can_write)';
 parent text:='request_id IN (SELECT r.id FROM portal.requests r)'; r text[];
 rules text[][]:=ARRAY[
  -- table, read, insert, update (using), update (check)
  ['access','false','false','false','false'],
  ['settings','establishment_id IN (SELECT s.establishment_id FROM core.portal_scopes() s)','false','false','false'],
  ['publication_rules','false','false','false','false'],
  ['news','removed_at IS NULL AND (establishment_id IS NULL OR establishment_id IN (SELECT s.establishment_id FROM core.portal_scopes() s))','false','false','false'],
  ['events','removed_at IS NULL AND (establishment_id IS NULL OR '||seen||')','false','false','false'],
  ['files','removed_at IS NULL AND (published_at IS NOT NULL OR origin=''client'') AND '||seen,'origin=''client'' AND created_by=core.current_user_id() AND '||writes,'false','false'],
  ['file_actions','file_id IN (SELECT f.id FROM portal.files f)','user_id=core.current_user_id() AND file_id IN (SELECT f.id FROM portal.files f)','false','false'],
  ['benefits',hr,'false','false','false'],
  ['requests',seen,'created_by=core.current_user_id() AND status IN (''draft'',''sent'') AND '||writes,'status IN (''draft'',''sent'',''information'') AND '||writes,'status IN (''draft'',''sent'',''information'',''cancelled'') AND '||writes],
  ['request_events',parent,'actor_user_id=core.current_user_id() AND from_client AND '||parent,'false','false'],
  ['request_documents',parent,parent,'false','false'],
  ['time_models',hr,hrw,hrw,hrw],
  ['candidate_links',parent,'created_by=core.current_user_id() AND '||parent,parent,parent]];
BEGIN
 FOREACH r SLICE 1 IN ARRAY rules LOOP
   t:='portal.'||r[1];
   EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY tenant_isolation ON %s TO orbe_app USING (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id)) WITH CHECK (tenant_id=core.current_tenant_id() AND core.has_active_tenant_membership(tenant_id))',t);
   EXECUTE format('CREATE POLICY portal_client_read ON %s AS RESTRICTIVE FOR SELECT TO orbe_app USING (NOT (SELECT core.portal_restricted()) OR (%s))',t,r[2]);
   EXECUTE format('CREATE POLICY portal_client_insert ON %s AS RESTRICTIVE FOR INSERT TO orbe_app WITH CHECK (NOT (SELECT core.portal_restricted()) OR (%s))',t,r[3]);
   EXECUTE format('CREATE POLICY portal_client_update ON %s AS RESTRICTIVE FOR UPDATE TO orbe_app USING (NOT (SELECT core.portal_restricted()) OR (%s)) WITH CHECK (NOT (SELECT core.portal_restricted()) OR (%s))',t,r[4],r[5]);
   EXECUTE format('GRANT SELECT,INSERT ON %s TO orbe_app',t);
 END LOOP;
END $$;
-- Linking a file is what makes it readable, so a client only links a file already within reach.
CREATE FUNCTION portal.check_document() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,core AS $$
BEGIN
 IF core.portal_restricted() AND NOT EXISTS(SELECT 1 FROM docs.documents d WHERE d.tenant_id=NEW.tenant_id AND d.id=NEW.document_id) THEN
   RAISE EXCEPTION 'document out of reach' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_document BEFORE INSERT ON portal.files FOR EACH ROW EXECUTE FUNCTION portal.check_document();
CREATE TRIGGER check_document BEFORE INSERT ON portal.request_documents FOR EACH ROW EXECUTE FUNCTION portal.check_document();
GRANT UPDATE ON portal.settings,portal.publication_rules,portal.time_models TO orbe_app;
GRANT UPDATE(removed_at) ON portal.news,portal.events TO orbe_app;
GRANT UPDATE(title,sector,competence,kind,direction,due_on,needs,warning,imported_at,published_at,published_by,removed_at) ON portal.files TO orbe_app;
GRANT UPDATE(name,amount_cents,discount_bps,active) ON portal.benefits TO orbe_app;
GRANT UPDATE(employee_id,competence,status,subject_ciphertext,payload_ciphertext,checks,result,revision,updated_at,sent_at,reviewed_by,reviewed_at) ON portal.requests TO orbe_app;
GRANT UPDATE(expires_at) ON portal.candidate_links TO orbe_app;
GRANT DELETE ON portal.request_documents TO orbe_app;
CREATE POLICY portal_client_delete ON portal.request_documents AS RESTRICTIVE FOR DELETE TO orbe_app
 USING (NOT (SELECT core.portal_restricted()) OR request_id IN (SELECT r.id FROM portal.requests r WHERE r.status IN ('draft','information')));
COMMIT;
