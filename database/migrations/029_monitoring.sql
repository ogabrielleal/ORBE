BEGIN;
SET LOCAL lock_timeout='5s';

-- Aggregated performance numbers. No user, company, document or request content is stored.
CREATE SCHEMA monitoring;
CREATE TABLE monitoring.samples(
  bucket timestamptz NOT NULL,
  kind text NOT NULL CHECK(kind IN ('api','sql','web','ai')),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
  tenant_id uuid REFERENCES core.tenants(id) ON DELETE CASCADE,
  requests integer NOT NULL CHECK(requests>0),
  rejected integer NOT NULL CHECK(rejected>=0),
  failed integer NOT NULL CHECK(failed>=0),
  total_ms bigint NOT NULL CHECK(total_ms>=0),
  max_ms integer NOT NULL CHECK(max_ms>=0),
  histogram integer[] NOT NULL CHECK(cardinality(histogram)=11),
  UNIQUE NULLS NOT DISTINCT(bucket,kind,name,tenant_id)
);
CREATE TABLE monitoring.components(
  code text PRIMARY KEY CHECK(code ~ '^[a-z_]{2,40}$'),
  status text NOT NULL CHECK(status IN ('ok','warning','down','off')),
  detail text NOT NULL DEFAULT '' CHECK(length(detail)<=300),
  latency_ms integer CHECK(latency_ms>=0),
  failures integer NOT NULL DEFAULT 0,
  checked_at timestamptz NOT NULL DEFAULT now(), last_ok_at timestamptz
);
CREATE TABLE monitoring.alerts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK(length(code) BETWEEN 2 AND 120),
  severity text NOT NULL CHECK(severity IN ('warning','critical')),
  message text NOT NULL CHECK(length(message) BETWEEN 1 AND 500),
  opened_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  acknowledged_by uuid REFERENCES core.users(id), acknowledged_at timestamptz,
  CHECK((acknowledged_by IS NULL)=(acknowledged_at IS NULL))
);
CREATE UNIQUE INDEX alerts_open ON monitoring.alerts(code) WHERE resolved_at IS NULL;
CREATE INDEX alerts_recent ON monitoring.alerts(opened_at DESC);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['samples','components','alerts'] LOOP
    EXECUTE format('ALTER TABLE monitoring.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE monitoring.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY platform_only ON monitoring.%I TO orbe_app USING (core.is_platform_admin()) WITH CHECK (core.is_platform_admin())',t);
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA monitoring TO orbe_app,orbe_identity_owner;
GRANT SELECT ON ALL TABLES IN SCHEMA monitoring TO orbe_app;
GRANT UPDATE(acknowledged_by,acknowledged_at) ON monitoring.alerts TO orbe_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA monitoring TO orbe_identity_owner;
GRANT USAGE ON SCHEMA core,integration,management,notifications,bi TO orbe_identity_owner;
GRANT SELECT ON core.tenants,core.users,core.platform_admins,integration.runs,integration.outbox_events,integration.sieg_sync,
  management.platform_outbox,notifications.deliveries,bi.report_runs TO orbe_identity_owner;
GRANT SELECT,INSERT ON notifications.events,notifications.deliveries TO orbe_identity_owner;

-- The processes have no signed-in user, so they write only through these functions.
CREATE FUNCTION monitoring.record_samples(p_rows jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,monitoring AS $$
BEGIN
  IF jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>3000 THEN RAISE EXCEPTION 'invalid samples' USING ERRCODE='22023'; END IF;
  INSERT INTO monitoring.samples AS s(bucket,kind,name,tenant_id,requests,rejected,failed,total_ms,max_ms,histogram)
  SELECT date_bin('5 minutes',now(),'2026-01-01'),r.kind,r.name,r.tenant_id,r.requests,r.rejected,r.failed,r.total_ms,r.max_ms,r.histogram
  FROM jsonb_to_recordset(p_rows) AS r(kind text,name text,tenant_id uuid,requests int,rejected int,failed int,total_ms bigint,max_ms int,histogram int[])
  WHERE r.tenant_id IS NULL OR EXISTS(SELECT 1 FROM core.tenants t WHERE t.id=r.tenant_id)
  ORDER BY r.kind,r.name,r.tenant_id
  ON CONFLICT(bucket,kind,name,tenant_id) DO UPDATE SET
    requests=s.requests+excluded.requests,rejected=s.rejected+excluded.rejected,failed=s.failed+excluded.failed,
    total_ms=s.total_ms+excluded.total_ms,max_ms=greatest(s.max_ms,excluded.max_ms),
    histogram=(SELECT array_agg(u.a+u.b ORDER BY u.i) FROM unnest(s.histogram,excluded.histogram) WITH ORDINALITY u(a,b,i));
END $$;

CREATE FUNCTION monitoring.record_component(p_code text,p_status text,p_detail text,p_latency integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,monitoring AS $$
  INSERT INTO monitoring.components AS c(code,status,detail,latency_ms,failures,last_ok_at)
  VALUES(p_code,p_status,left(coalesce(p_detail,''),300),p_latency,(p_status='down')::int,CASE WHEN p_status='ok' THEN now() END)
  ON CONFLICT(code) DO UPDATE SET status=excluded.status,detail=excluded.detail,latency_ms=excluded.latency_ms,checked_at=now(),
    failures=CASE WHEN excluded.status='down' THEN c.failures+1 ELSE 0 END,last_ok_at=coalesce(excluded.last_ok_at,c.last_ok_at)
$$;

-- Counts only. It never returns the content of a queue.
CREATE FUNCTION monitoring.snapshot() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,monitoring AS $$
  SELECT jsonb_build_object(
    'api',(SELECT jsonb_build_object('requests',coalesce(sum(requests),0),'failed',coalesce(sum(failed),0),'max',coalesce(max(max_ms),0),
        'histogram',(SELECT coalesce(jsonb_agg(x.n ORDER BY x.i),'[]') FROM (SELECT u.i,sum(u.v) AS n FROM monitoring.samples h,unnest(h.histogram) WITH ORDINALITY u(v,i)
          WHERE h.kind='api' AND h.bucket>now()-interval '15 minutes' GROUP BY u.i) x))
      FROM monitoring.samples WHERE kind='api' AND bucket>now()-interval '15 minutes'),
    'components',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'status',status,'detail',detail,'failures',failures,
        'age',extract(epoch FROM now()-checked_at)::int)),'[]') FROM monitoring.components),
    'queues',(SELECT jsonb_agg(q) FROM (
      SELECT 'platform' AS code,count(*) FILTER(WHERE status='pending')::int AS pending,count(*) FILTER(WHERE status IN ('failed','dead_letter'))::int AS failed,
        coalesce(extract(epoch FROM now()-min(greatest(created_at,available_at)) FILTER(WHERE status='pending')),0)::int AS oldest FROM management.platform_outbox
      UNION ALL SELECT 'events',count(*) FILTER(WHERE status='pending')::int,count(*) FILTER(WHERE status IN ('failed','dead_letter'))::int,
        coalesce(extract(epoch FROM now()-min(greatest(created_at,available_at)) FILTER(WHERE status='pending')),0)::int FROM integration.outbox_events
      UNION ALL SELECT 'integrations',count(*) FILTER(WHERE status='queued')::int,count(*) FILTER(WHERE status IN ('failed','dead_letter'))::int,
        coalesce(extract(epoch FROM now()-min(greatest(created_at,available_at)) FILTER(WHERE status='queued')),0)::int FROM integration.runs
      UNION ALL SELECT 'notifications',count(*) FILTER(WHERE status='queued')::int,count(*) FILTER(WHERE status IN ('failed','dead_letter'))::int,
        coalesce(extract(epoch FROM now()-min(created_at) FILTER(WHERE status='queued')),0)::int FROM notifications.deliveries
      UNION ALL SELECT 'reports',count(*) FILTER(WHERE status='queued')::int,count(*) FILTER(WHERE status='failed')::int,
        coalesce(extract(epoch FROM now()-min(created_at) FILTER(WHERE status='queued')),0)::int FROM bi.report_runs
      UNION ALL SELECT 'sieg',count(*) FILTER(WHERE enabled AND next_at<now())::int,count(*) FILTER(WHERE last_error IS NOT NULL)::int,
        coalesce(extract(epoch FROM now()-min(next_at) FILTER(WHERE enabled AND next_at<now())),0)::int FROM integration.sieg_sync) q))
$$;

-- Keeps the open alerts equal to the list received. New ones go to the inbox of the platform administrators.
CREATE FUNCTION monitoring.sync_alerts(p_open jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,monitoring AS $$
DECLARE a record; v_id uuid; v_event uuid; v_user uuid; n integer:=0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('monitoring.alerts'));
  UPDATE monitoring.alerts SET resolved_at=now() WHERE resolved_at IS NULL
    AND code NOT IN (SELECT x.code FROM jsonb_to_recordset(p_open) AS x(code text));
  FOR a IN SELECT * FROM jsonb_to_recordset(p_open) AS x(code text,severity text,message text) LOOP
    UPDATE monitoring.alerts SET last_seen_at=now(),severity=a.severity,message=a.message WHERE code=a.code AND resolved_at IS NULL;
    CONTINUE WHEN FOUND;
    INSERT INTO monitoring.alerts(code,severity,message) VALUES(a.code,a.severity,a.message) RETURNING id INTO v_id;
    n:=n+1;
    -- A flapping component does not fill the inbox: one notice per code and hour.
    CONTINUE WHEN EXISTS(SELECT 1 FROM monitoring.alerts o WHERE o.code=a.code AND o.id<>v_id AND o.opened_at>now()-interval '1 hour');
    FOR v_user IN SELECT p.user_id FROM core.platform_admins p JOIN core.users u ON u.id=p.user_id WHERE p.status='active' AND u.status='active' LOOP
      INSERT INTO notifications.events(recipient_user_id,event_type,payload,status,idempotency_key)
        VALUES(v_user,'monitoring.alert',jsonb_build_object('title','Alerta de monitoramento','message',a.message),'sent','monitoring:'||v_id||':'||v_user)
        RETURNING id INTO v_event;
      INSERT INTO notifications.deliveries(event_id,channel,status,sent_at,finished_at) VALUES(v_event,'in_app','sent',now(),now());
    END LOOP;
  END LOOP;
  DELETE FROM monitoring.samples WHERE bucket<now()-interval '30 days';
  DELETE FROM monitoring.alerts WHERE resolved_at<now()-interval '180 days';
  RETURN n;
END $$;

ALTER FUNCTION monitoring.record_samples(jsonb) OWNER TO orbe_identity_owner;
ALTER FUNCTION monitoring.record_component(text,text,text,integer) OWNER TO orbe_identity_owner;
ALTER FUNCTION monitoring.snapshot() OWNER TO orbe_identity_owner;
ALTER FUNCTION monitoring.sync_alerts(jsonb) OWNER TO orbe_identity_owner;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA monitoring FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA monitoring TO orbe_app;
COMMIT;
