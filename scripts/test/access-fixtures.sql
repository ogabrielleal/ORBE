-- Disposable QA database only. The runner supplies a fresh random database marker.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_database WHERE datname=current_database()
    AND shobj_description(oid,'pg_database') ~ '^orbe-qa-[a-f0-9]{12}$') THEN
    RAISE EXCEPTION 'Disposable database required';
  END IF;
END $$;
INSERT INTO core.users(id,idp_subject,email,full_name,status)
SELECT ('d0000000-0000-4000-8000-00000000000'||n)::uuid,'qa-load-'||n,'load-'||n||'@example.invalid','QA '||n,
       CASE WHEN n=4 THEN 'blocked' ELSE 'active' END FROM generate_series(1,5) n;
INSERT INTO core.tenants(id,slug,legal_name) VALUES ('d1000000-0000-4000-8000-000000000001','qa-second','QA second');
INSERT INTO core.tenant_memberships(tenant_id,user_id,status)
SELECT '00000000-0000-4000-8000-000000000001',id,CASE WHEN idp_subject='qa-load-3' THEN 'revoked' ELSE 'active' END
FROM core.users WHERE idp_subject LIKE 'qa-load-%';
INSERT INTO core.tenant_memberships(tenant_id,user_id,status)
VALUES ('d1000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000005','active');
INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
SELECT m.tenant_id,m.user_id,r.id,CASE WHEN u.idp_subject='qa-load-2' THEN 'FISCAL' ELSE 'ALL' END
FROM core.tenant_memberships m JOIN core.users u ON u.id=m.user_id
JOIN core.roles r ON r.code='orbe-coordinator' WHERE u.idp_subject LIKE 'qa-load-%' AND u.idp_subject<>'qa-load-5';
-- Positive permission control for the synthetic reviewer in the disposable copy only.
INSERT INTO core.roles(code,name,scope) VALUES ('qa-matrix','QA matrix','tenant');
INSERT INTO core.role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM core.roles r CROSS JOIN core.permissions p WHERE r.code='qa-matrix';
INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
 SELECT '00000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000001',id,'ALL'
 FROM core.roles WHERE code='qa-matrix';
INSERT INTO core.platform_admins(user_id,status) VALUES ('d0000000-0000-4000-8000-000000000001','active');
CREATE TEMP TABLE qa_firms AS
SELECT tenant_id,id,row_number() OVER (ORDER BY id) AS n FROM core.establishments
WHERE tenant_id='00000000-0000-4000-8000-000000000001' AND status='active' ORDER BY id LIMIT 2;
INSERT INTO expansion.bpo_payables(tenant_id,establishment_id,payable_code,payee_name,description,category_code,due_date,amount_cents,status,requested_by)
SELECT tenant_id,id,'qa-'||n||'-'||i,'QA','QA','QA',current_date+i%30,100*n+i,'approved','d0000000-0000-4000-8000-000000000001'
FROM qa_firms CROSS JOIN generate_series(1,1000) i;
INSERT INTO expansion.bpo_receivables(tenant_id,establishment_id,receivable_code,payer_name,description,category_code,due_date,amount_cents,created_by)
SELECT tenant_id,id,'qa-'||n||'-'||i,'QA','QA','QA',current_date+i%30,200*n+i,'d0000000-0000-4000-8000-000000000001'
FROM qa_firms CROSS JOIN generate_series(1,1000) i;
ANALYZE expansion.bpo_payables;
ANALYZE expansion.bpo_receivables;
COMMIT;
