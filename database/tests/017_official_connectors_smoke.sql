-- Verify credential/connector boundaries and the new submission key using local fixtures only.
\set ON_ERROR_STOP on
BEGIN;
\ir fixtures/tenant-context.psql
INSERT INTO core.tenant_memberships(tenant_id,user_id,status,joined_at)
VALUES (:'tenant_b', :'test_user_id', 'active', now());
SELECT set_config('app.test_tenant_b', :'tenant_b', true);
DO $$
DECLARE t regclass;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'government.integration_credentials'::regclass,'government.integration_procurations'::regclass,
    'government.connector_configs'::regclass,'government.xsd_validation_runs'::regclass,
    'government.pva_validation_evidence'::regclass
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=t AND relrowsecurity AND relforcerowsecurity)
       OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=t AND polname='tenant_boundary_restrictive'
                     AND NOT polpermissive AND polcmd='*') THEN
      RAISE EXCEPTION 'Missing restrictive tenant boundary on %',t;
    END IF;
    IF NOT has_table_privilege('orbe_app',t,'SELECT') OR NOT has_table_privilege('orbe_app',t,'INSERT')
       OR NOT has_table_privilege('orbe_app',t,'UPDATE') OR has_table_privilege('orbe_app',t,'DELETE') THEN
      RAISE EXCEPTION 'Incorrect runtime privileges on %',t;
    END IF;
  END LOOP;
END $$;
INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name)
SELECT tenant_id,id,'00000000000000','Smoke' FROM crm.client_accounts WHERE tenant_id=:'tenant_a'
RETURNING id AS establishment_id \gset
INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256)
VALUES(:'tenant_a',gen_random_uuid()::text,'smoke.xml','application/xml',0,repeat('0',64))
RETURNING id AS source_id \gset
\ir fixtures/signed-context.psql
INSERT INTO government.connector_configs(tenant_id,system_code,jurisdiction,environment,endpoint_url,api_version,created_by)
VALUES(:'tenant_a','SEFAZ_NFE','SP','HOMOLOGATION','https://smoke.invalid','1',:'test_user_id');
DO $$
BEGIN
  INSERT INTO government.connector_configs(tenant_id,system_code,jurisdiction,environment,endpoint_url,api_version,created_by)
  VALUES(current_setting('app.test_tenant_b')::uuid,'SEFAZ_NFE','SP','HOMOLOGATION','https://smoke.invalid','1',core.current_user_id());
  RAISE EXCEPTION 'Cross-tenant connector was accepted';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
-- A document may exist in both environments, but retrying within either must not duplicate it.
INSERT INTO government.submission_packages(tenant_id,establishment_id,source_document_id,system_code,
  package_type,environment,payload_format,content_hash,validation_report,status,external_system,created_by)
SELECT :'tenant_a',:'establishment_id',:'source_id','SEFAZ','NFE',env,'XML',repeat('0',64),'{}',
       'prepared','Smoke',:'test_user_id'
FROM unnest(ARRAY['HOMOLOGATION','PRODUCTION','HOMOLOGATION']) AS env
ON CONFLICT(tenant_id,source_document_id,package_type,environment) DO NOTHING;
DO $$
BEGIN
  IF (SELECT count(*) FROM government.submission_packages) <> 2 THEN
    RAISE EXCEPTION 'Submission deduplication must be scoped by environment';
  END IF;
  BEGIN
    UPDATE government.submission_packages SET status='accepted';
    RAISE EXCEPTION 'Package accepted without a receipt';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
ROLLBACK;
