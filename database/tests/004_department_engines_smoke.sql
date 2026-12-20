-- Run only in an isolated test database after all migrations.
-- Start as the bootstrap role for fixtures; test as orbe_app. Never use production data.

\set ON_ERROR_STOP on
BEGIN;
\ir fixtures/tenant-context.psql
-- The same employee has memberships in both tenants. Foreign keys are valid in
-- both, so a failed cross-tenant write must be an RLS denial (SQLSTATE 42501).
INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at)
VALUES (:'tenant_b', :'test_user_id', 'active', now());
INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name)
SELECT tenant_id,id,'00000000000000','Department Smoke'
FROM crm.client_accounts WHERE tenant_id IN (:'tenant_a',:'tenant_b');
SELECT id AS establishment_b FROM core.establishments WHERE tenant_id=:'tenant_b' \gset
SELECT set_config('app.test_tenant_b', :'tenant_b', true),
       set_config('app.test_establishment_b', :'establishment_b', true);
\ir fixtures/signed-context.psql
DO $$
DECLARE other uuid := current_setting('app.test_tenant_b')::uuid;
BEGIN
  INSERT INTO engine.rule_packs(tenant_id,code,name,department_code,created_by)
    VALUES(core.current_tenant_id(),'LOCAL','Local','FISCAL',core.current_user_id());
  BEGIN
    INSERT INTO engine.rule_packs(tenant_id,code,name,department_code,created_by)
      VALUES(other,'CROSS','Cross','FISCAL',core.current_user_id());
    RAISE EXCEPTION 'Cross-tenant rule pack was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO payroll.employers(tenant_id,establishment_id,payroll_code)
      VALUES(other,current_setting('app.test_establishment_b')::uuid,'CROSS');
    RAISE EXCEPTION 'Cross-tenant payroll employer was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
-- Populate the second tenant under its own valid signed context.
RESET ROLE;
\set test_tenant_id :tenant_b
\ir fixtures/signed-context.psql
INSERT INTO engine.rule_packs(tenant_id,code,name,department_code,created_by)
VALUES(:'tenant_b','CROSS','Other tenant','FISCAL',:'test_user_id');
INSERT INTO payroll.employers(tenant_id,establishment_id,payroll_code)
VALUES(:'tenant_b',:'establishment_b','CROSS');
INSERT INTO accounting.chart_of_accounts(tenant_id,account_code,account_name,account_type,normal_side)
VALUES(:'tenant_b','1','Cash','ASSET','DEBIT');
INSERT INTO tax.obligations(tenant_id,establishment_id,competence,obligation_code,jurisdiction_type,due_date,created_by)
VALUES(:'tenant_b',:'establishment_b','2026-01','TEST','FEDERAL',current_date,:'test_user_id');
INSERT INTO engine.executions(tenant_id,department_code,engine_code,input_payload,result_payload,input_hash,result_hash,created_by,status)
VALUES(:'tenant_b','CORPORATE','TEST','{}','{}',repeat('0',64),repeat('0',64),:'test_user_id','calculated')
RETURNING id AS execution_b \gset
INSERT INTO corporate.cases(tenant_id,establishment_id,case_code,case_type,opened_at,execution_id,created_by)
VALUES(:'tenant_b',:'establishment_b','TEST','TEST',current_date,:'execution_b',:'test_user_id');
DO $$ BEGIN
  IF (SELECT count(*) FROM engine.rule_packs) <> 1 OR
     (SELECT count(*) FROM payroll.employers) <> 1 OR
     (SELECT count(*) FROM accounting.chart_of_accounts) <> 1 OR
     (SELECT count(*) FROM tax.obligations) <> 1 OR
     (SELECT count(*) FROM corporate.cases) <> 1 THEN
    RAISE EXCEPTION 'Second tenant has unexpected visible data';
  END IF;
END $$;
RESET ROLE;
\set test_tenant_id :tenant_a
\ir fixtures/signed-context.psql
DO $$ BEGIN
  IF (SELECT count(*) FROM engine.rule_packs) <> 1 OR
     NOT EXISTS (SELECT 1 FROM engine.rule_packs WHERE code='LOCAL') OR
     EXISTS (SELECT 1 FROM payroll.employers) OR
     EXISTS (SELECT 1 FROM accounting.chart_of_accounts) OR
     EXISTS (SELECT 1 FROM tax.obligations) OR
     EXISTS (SELECT 1 FROM corporate.cases) THEN
    RAISE EXCEPTION 'Data leaked across tenant contexts';
  END IF;
  UPDATE corporate.cases SET status='approved' WHERE tenant_id=current_setting('app.test_tenant_b')::uuid;
  IF FOUND THEN RAISE EXCEPTION 'Cross-tenant corporate case was modified'; END IF;
  UPDATE tax.obligations SET status='approved' WHERE tenant_id=current_setting('app.test_tenant_b')::uuid;
  IF FOUND THEN RAISE EXCEPTION 'Cross-tenant tax obligation was modified'; END IF;
END $$;
ROLLBACK;
