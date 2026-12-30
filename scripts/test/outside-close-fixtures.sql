-- Disposable copy only. Moves December of one demonstration company in the Simples to March 2027,
-- as if it had issued invoices outside the DAS. Never run this in a database that is kept.
BEGIN;
SET LOCAL session_replication_role=replica;
CREATE TEMP TABLE moved ON COMMIT DROP AS
  SELECT id FROM core.establishments WHERE tax_regime_code='SIMPLES' AND legal_name LIKE 'Aurora Comércio%';
UPDATE tax.fiscal_document_batches SET competence='2027-03',status='validated'
  WHERE competence='2026-12' AND establishment_id IN (SELECT id FROM moved);
UPDATE tax.fiscal_documents d SET competence='2027-03',status='validated',
  normalized_payload=d.normalized_payload||jsonb_build_object('crt','3','items',(
    SELECT jsonb_agg(CASE WHEN i->'metadata'->>'operation'='REVENDA' THEN
      i||jsonb_build_object('icmsBaseCents',i->>'grossCents','icmsCents',round((i->>'grossCents')::numeric*0.18)::bigint::text,'reformBaseCents',i->>'grossCents',
        'metadata',(i->'metadata')||'{"cst":"00","csosn":"","taxClass":"000001","reformCst":"000"}')
      ELSE i END ORDER BY n)
    FROM jsonb_array_elements(d.normalized_payload->'items') WITH ORDINALITY AS x(i,n)))
  WHERE d.competence='2026-12' AND d.establishment_id IN (SELECT id FROM moved);
COMMIT;
