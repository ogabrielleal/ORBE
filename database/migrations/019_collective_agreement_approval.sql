-- Permit the initial independent review while keeping approved terms immutable.
BEGIN;
CREATE OR REPLACE FUNCTION payroll.guard_collective_agreement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (
    (OLD.status='draft' AND NEW.status IN ('draft','approved')) OR
    (OLD.status='approved' AND NEW.status IN ('approved','active')) OR
    (OLD.status='active' AND NEW.status IN ('active','suspended','expired')) OR
    (OLD.status='suspended' AND NEW.status IN ('suspended','active','expired')) OR
    (OLD.status='expired' AND NEW.status='expired')
  ) THEN RAISE EXCEPTION 'Invalid collective agreement status transition: % -> %', OLD.status, NEW.status; END IF;
  IF NEW.status='approved' AND NEW.approved_by=NEW.created_by THEN RAISE EXCEPTION 'Independent approval required.'; END IF;
  IF NEW.status='active' AND NEW.activated_by=NEW.approved_by THEN RAISE EXCEPTION 'Independent activation required.'; END IF;
  IF NEW.status='approved' AND NEW.approved_by IS NULL THEN RAISE EXCEPTION 'Approved collective agreements require approved_by.'; END IF;
  IF NEW.status='active' AND (NEW.activated_by IS NULL OR NEW.approved_by IS NULL) THEN RAISE EXCEPTION 'Active collective agreements require independent approval and activation.'; END IF;
  IF (OLD.status IN ('approved','active','suspended','expired') OR NEW.status IN ('approved','active','suspended','expired')) AND (
    NEW.employer_id IS DISTINCT FROM OLD.employer_id OR
    NEW.agreement_code IS DISTINCT FROM OLD.agreement_code OR
    NEW.instrument_type IS DISTINCT FROM OLD.instrument_type OR
    NEW.union_name IS DISTINCT FROM OLD.union_name OR
    NEW.category_code IS DISTINCT FROM OLD.category_code OR
    NEW.valid_from IS DISTINCT FROM OLD.valid_from OR
    NEW.valid_to IS DISTINCT FROM OLD.valid_to OR
    NEW.base_date IS DISTINCT FROM OLD.base_date OR
    NEW.rules_json IS DISTINCT FROM OLD.rules_json OR
    NEW.source_document_id IS DISTINCT FROM OLD.source_document_id OR
    NEW.created_by IS DISTINCT FROM OLD.created_by OR
    NEW.registration_number IS DISTINCT FROM OLD.registration_number OR
    (OLD.status <> 'draft' AND (NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at)) OR
    (OLD.status IN ('active','suspended','expired') AND NEW.activated_by IS DISTINCT FROM OLD.activated_by)
  ) THEN RAISE EXCEPTION 'Approved collective agreement content is immutable; create a new agreement version.'; END IF;
  RETURN NEW;
END $$;
COMMIT;
