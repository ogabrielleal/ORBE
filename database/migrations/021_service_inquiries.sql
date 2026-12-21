BEGIN;

-- Inquiries precede an office contract. They are visible only to the platform team.
CREATE TABLE core.service_inquiries (
  id uuid PRIMARY KEY,
  office_name text NOT NULL CHECK (char_length(office_name) BETWEEN 2 AND 140),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  departments text[] NOT NULL CHECK (cardinality(departments) BETWEEN 1 AND 3
    AND departments <@ ARRAY['payroll','fiscal','accounting']::text[]),
  company_count integer NOT NULL CHECK (company_count BETWEEN 1 AND 999999),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  updated_at timestamptz
);

ALTER TABLE core.service_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.service_inquiries FORCE ROW LEVEL SECURITY;
CREATE POLICY receive_inquiries ON core.service_inquiries FOR INSERT TO orbe_app
  WITH CHECK (status='new' AND updated_by IS NULL);
CREATE POLICY read_inquiries ON core.service_inquiries FOR SELECT TO orbe_app
  USING (core.is_platform_admin());
CREATE POLICY manage_inquiries ON core.service_inquiries FOR UPDATE TO orbe_app
  USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin() AND updated_by=core.current_user_id());
GRANT SELECT, INSERT(id,office_name,email,departments,company_count), UPDATE(status,updated_at,updated_by)
  ON core.service_inquiries TO orbe_app;
CREATE INDEX service_inquiries_by_date ON core.service_inquiries (created_at DESC,id);
COMMIT;
