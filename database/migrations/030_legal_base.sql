BEGIN;
SET LOCAL lock_timeout='5s';

-- Laws collected from official pages. Public content, shared by every office: no client data belongs here.
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
CREATE SCHEMA legal;
CREATE TEXT SEARCH CONFIGURATION legal.pt (COPY=pg_catalog.portuguese);
ALTER TEXT SEARCH CONFIGURATION legal.pt ALTER MAPPING FOR hword,hword_part,word,asciiword,asciihword,hword_asciipart WITH public.unaccent,pg_catalog.portuguese_stem;

CREATE TABLE legal.sources(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{2,60}$'),
  title text NOT NULL CHECK(length(title) BETWEEN 3 AND 300),
  url text NOT NULL UNIQUE CHECK(url ~ '^https://' AND length(url)<=500),
  jurisdiction text NOT NULL CHECK(jurisdiction='BR' OR jurisdiction ~ '^[A-Z]{2}$'),
  topics text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  last_checked_at timestamptz, last_status text CHECK(last_status IN ('same','changed','loaded','failed')),
  last_error text CHECK(length(last_error)<=300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE legal.versions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES legal.sources(id),
  number integer NOT NULL CHECK(number>0),
  sha256 char(64) NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','replaced','rejected')),
  effective_from date,
  characters integer NOT NULL CHECK(characters>0),
  collected_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES core.users(id), reviewed_at timestamptz, review_note text CHECK(length(review_note)<=1000),
  UNIQUE(source_id,number),
  CHECK((reviewed_by IS NULL)=(reviewed_at IS NULL)),
  CHECK(CASE status WHEN 'draft' THEN reviewed_by IS NULL WHEN 'replaced' THEN true ELSE reviewed_by IS NOT NULL END),
  CHECK(status<>'rejected' OR length(trim(review_note))>0)
);
CREATE UNIQUE INDEX versions_approved ON legal.versions(source_id) WHERE status='approved';
CREATE TABLE legal.passages(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES legal.versions(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK(position>0),
  label text NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
  -- Title of the law and heading of the article: a divided article keeps its subject in every part.
  context text NOT NULL DEFAULT '' CHECK(length(context)<=700),
  content text NOT NULL CHECK(length(content) BETWEEN 1 AND 4000),
  search tsvector GENERATED ALWAYS AS (setweight(to_tsvector('legal.pt'::regconfig,label),'A')||setweight(to_tsvector('legal.pt'::regconfig,context),'C')||to_tsvector('legal.pt'::regconfig,content)) STORED,
  UNIQUE(version_id,position)
);
CREATE INDEX passages_search ON legal.passages USING gin(search);

-- The approved text cannot be rewritten: a change in the law is always a new version.
CREATE FUNCTION legal.keep_version() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.source_id<>OLD.source_id OR NEW.sha256<>OLD.sha256 OR NEW.number<>OLD.number OR NEW.characters<>OLD.characters
     OR (OLD.status<>'draft' AND NOT(OLD.status='approved' AND NEW.status='replaced')) THEN
    RAISE EXCEPTION 'legal version is immutable' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER keep_version BEFORE UPDATE ON legal.versions FOR EACH ROW EXECUTE FUNCTION legal.keep_version();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sources','versions','passages'] LOOP
    EXECUTE format('ALTER TABLE legal.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE legal.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY signed_in_reads ON legal.%I FOR SELECT TO orbe_app USING (core.current_user_id() IS NOT NULL)',t);
    EXECUTE format('CREATE POLICY platform_adds ON legal.%I FOR INSERT TO orbe_app WITH CHECK (core.is_platform_admin())',t);
    IF t<>'passages' THEN
      EXECUTE format('CREATE POLICY platform_changes ON legal.%I FOR UPDATE TO orbe_app USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
    END IF;
  END LOOP;
END $$;
-- The first collection is quiet. After it, a new text waiting for review means that the official page changed.
CREATE FUNCTION legal.pending_changes() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,legal AS $$
  SELECT count(*)::int FROM legal.versions v JOIN legal.sources s ON s.id=v.source_id WHERE s.active AND v.status='draft' AND v.number>1
$$;
GRANT USAGE ON SCHEMA legal TO orbe_app,orbe_identity_owner;
GRANT SELECT ON legal.sources,legal.versions TO orbe_identity_owner;
ALTER FUNCTION legal.pending_changes() OWNER TO orbe_identity_owner;
REVOKE ALL ON FUNCTION legal.pending_changes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION legal.pending_changes() TO orbe_app;
GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA legal TO orbe_app;
GRANT UPDATE(active,last_checked_at,last_status,last_error) ON legal.sources TO orbe_app;
GRANT UPDATE(status,effective_from,reviewed_by,reviewed_at,review_note) ON legal.versions TO orbe_app;
REVOKE ALL ON FUNCTION legal.keep_version() FROM PUBLIC;
COMMIT;
