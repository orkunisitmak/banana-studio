-- Queued and running work counts toward the monthly spending limit.
--
-- A reservation holds the expected cost of one accepted image or video. It is
-- never released by hand: it counts only while its own queue job or request is
-- open and its usage record does not exist yet, so a finished, failed or
-- cancelled generation frees it and no crash can leave it behind.
--
-- Existing functions other than get_spending_status are unchanged, so a server
-- that predates this migration keeps working.
--
-- Rollback (keeps all usage records and limits):
--   1. Re-run CREATE OR REPLACE FUNCTION public.get_spending_status from
--      20261208210000_nano_banana_3.sql.
--   2. DROP FUNCTION public.enqueue_image_job_within_limit(uuid,uuid,text,jsonb,jsonb,numeric,integer),
--        public.start_request_within_limit(uuid,uuid,uuid,text,text,text,numeric,integer),
--        public.link_spending_usage(uuid,uuid,text), private.spending_denial(uuid,numeric),
--        private.spending_totals(uuid), private.spending_limit_for(uuid), private.unknown_cost_reserve(text,integer);
--      DROP TABLE private.spending_reservations;
BEGIN;

CREATE TABLE private.spending_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid UNIQUE,
  job_id text UNIQUE,
  usage_log_id uuid UNIQUE,
  model text NOT NULL,
  units integer NOT NULL DEFAULT 1 CHECK (units BETWEEN 1 AND 1000),
  -- NULL: no published price; counted at the reserve unpriced usage already has.
  estimated_cost numeric CHECK (estimated_cost BETWEEN 0 AND 1000000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((request_id IS NULL) <> (job_id IS NULL))
);
CREATE INDEX spending_reservations_user ON private.spending_reservations(user_id);
ALTER TABLE private.spending_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.spending_reservations FROM PUBLIC, anon, authenticated, service_role;

-- The per-unit reserves for generations without a recorded cost, unchanged.
CREATE FUNCTION private.unknown_cost_reserve(model text, units integer)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT (CASE model
    WHEN 'gemini-3.1-flash-image-preview' THEN 0.162
    WHEN 'seedream-5.5' THEN 0.17
    WHEN 'gemini-3-pro-image-preview' THEN 0.30
    WHEN 'gemini-nano-banana-2.1' THEN 0.30
    WHEN 'gemini-nano-banana-3' THEN 0.50
    WHEN 'gpt-image-2-beta' THEN 0.84
    WHEN 'gpt-image-2.5-sunburst' THEN 1.00
    WHEN 'gpt-image-2.6-sunburst' THEN 1.00
    WHEN 'gpt-image-2.6-flare' THEN 1.00
    ELSE 1.00
  END) * GREATEST(COALESCE(units, 1), 1);
$$;

CREATE FUNCTION private.spending_limit_for(p_user_id uuid, OUT limit_usd numeric, OUT source text)
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  SELECT monthly_limit_usd INTO limit_usd FROM public.user_spending_limits WHERE user_id = p_user_id;
  IF FOUND THEN
    source := CASE WHEN limit_usd IS NULL THEN 'exempt' ELSE 'account' END;
  ELSIF EXISTS (SELECT FROM public.profiles WHERE id = p_user_id AND role = 'admin') THEN
    source := 'admin';
  ELSE
    SELECT default_monthly_limit_usd INTO limit_usd FROM public.spending_policy WHERE singleton;
    source := CASE WHEN limit_usd IS NULL THEN 'none' ELSE 'workspace' END;
  END IF;
END;
$$;

-- One statement, one snapshot: a reservation and the usage record that
-- replaces it are never both counted and never both missing.
CREATE FUNCTION private.spending_totals(p_user_id uuid, OUT spent numeric, OUT unknown_cost integer, OUT held numeric, OUT held_count integer)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH recorded AS (
    SELECT l.id, l.model, l.image_count, l.estimated_cost,
      l.estimated_cost IS NOT NULL AND l.estimated_cost NOT IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric) AS known
    FROM public.usage_logs l
    WHERE l.user_id = p_user_id AND l.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
  ), usage AS (
    SELECT COALESCE(sum(CASE WHEN r.known THEN GREATEST(r.estimated_cost, 0)
        -- Until the provider reports the charge, keep the estimate it was admitted at.
        ELSE COALESCE((SELECT h.estimated_cost FROM private.spending_reservations h WHERE h.usage_log_id = r.id AND h.user_id = p_user_id),
          private.unknown_cost_reserve(r.model, r.image_count)) END), 0) AS spent,
      count(*) FILTER (WHERE NOT r.known) AS unknown_cost
    FROM recorded r
  ), open_work AS (
    SELECT h.* FROM private.image_jobs j JOIN private.spending_reservations h ON h.job_id = j.id AND h.user_id = j.user_id
    WHERE j.user_id = p_user_id AND (j.state = 'dispatched' OR (j.state IN ('queued', 'preparing')
      -- Deleting a waiting card cancels its job.
      AND EXISTS (SELECT 1 FROM public.generations g WHERE g.id = j.id AND g.user_id = j.user_id)))
    UNION ALL
    -- A request outlives its function (300 seconds at most) only after a crash.
    SELECT h.* FROM private.openai_requests q JOIN private.spending_reservations h ON h.request_id = q.id AND h.user_id = q.user_id
    WHERE q.user_id = p_user_id AND q.outcome = 'accepted' AND q.started_at > now() - interval '10 minutes'
  ), pending AS (
    SELECT COALESCE(sum(COALESCE(w.estimated_cost, private.unknown_cost_reserve(w.model, w.units))), 0) AS held, count(*) AS held_count
    FROM open_work w
    WHERE w.usage_log_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.usage_logs l WHERE l.id = w.usage_log_id AND l.user_id = p_user_id)
  )
  SELECT usage.spent, usage.unknown_cost::integer, pending.held, pending.held_count::integer FROM usage, pending;
$$;

-- NULL admits the work. A known price must fit in what is left; work without
-- one follows the existing rule and starts while the total is below the limit.
CREATE FUNCTION private.spending_denial(p_user_id uuid, p_estimated_cost numeric)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE lim record; total record;
BEGIN
  SELECT * INTO lim FROM private.spending_limit_for(p_user_id);
  IF lim.limit_usd IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO total FROM private.spending_totals(p_user_id);
  IF total.spent + total.held < lim.limit_usd AND total.spent + total.held + COALESCE(p_estimated_cost, 0) <= lim.limit_usd THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('limitUsd', lim.limit_usd, 'spentUsd', total.spent, 'unknownCostRequests', total.unknown_cost,
    'reservedUsd', total.held, 'reservedRequests', total.held_count, 'requestUsd', p_estimated_cost);
END;
$$;
REVOKE ALL ON FUNCTION private.unknown_cost_reserve(text,integer), private.spending_limit_for(uuid),
  private.spending_totals(uuid), private.spending_denial(uuid,numeric) FROM PUBLIC, anon, authenticated, service_role;

-- Both admissions take the account's lock before reading its total, so
-- simultaneous submissions are checked one after another.
CREATE FUNCTION public.enqueue_image_job_within_limit(p_user_id uuid, p_session_id uuid, p_id text, p_payload jsonb, p_metadata jsonb,
  p_estimated_cost numeric DEFAULT NULL, p_units integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE denial jsonb; result jsonb;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('spending:' || p_user_id::text, 0));
  IF NOT EXISTS (SELECT 1 FROM private.image_jobs WHERE id = p_id) THEN
    denial := private.spending_denial(p_user_id, p_estimated_cost);
    IF denial IS NOT NULL THEN RETURN denial || jsonb_build_object('error', 'limit'); END IF;
  END IF;
  result := public.enqueue_image_job(p_user_id, p_session_id, p_id, p_payload, p_metadata);
  IF result->'created' = 'true'::jsonb THEN
    INSERT INTO private.spending_reservations(user_id, job_id, model, units, estimated_cost)
      VALUES (p_user_id, p_id, p_payload->>'model', COALESCE(p_units, 1), p_estimated_cost);
  END IF;
  RETURN result;
END;
$$;

CREATE FUNCTION public.start_request_within_limit(p_id uuid, p_user_id uuid, p_session_id uuid, p_kind text, p_generation_id text DEFAULT NULL,
  p_model text DEFAULT NULL, p_estimated_cost numeric DEFAULT NULL, p_units integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE denial jsonb; result jsonb;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('spending:' || p_user_id::text, 0));
  denial := private.spending_denial(p_user_id, p_estimated_cost);
  IF denial IS NOT NULL THEN RETURN denial || jsonb_build_object('allowed', false, 'reason', 'spending'); END IF;
  result := public.start_openai_request(p_id, p_user_id, p_session_id, p_kind, p_generation_id);
  -- Text requests have no price in advance; their charge is recorded when they finish.
  IF p_model IS NOT NULL AND (result->>'allowed')::boolean THEN
    INSERT INTO private.spending_reservations(user_id, request_id, model, units, estimated_cost)
      VALUES (p_user_id, p_id, p_model, COALESCE(p_units, 1), p_estimated_cost);
  END IF;
  RETURN result;
END;
$$;

-- Names the usage record about to be written for a request or queue job. That
-- insert then replaces the reservation in the same instant.
CREATE FUNCTION public.link_spending_usage(p_usage_log_id uuid, p_request_id uuid DEFAULT NULL, p_job_id text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE private.spending_reservations SET usage_log_id = p_usage_log_id
  WHERE (request_id = p_request_id OR job_id = p_job_id) AND usage_log_id IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.get_spending_status(p_user_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE target uuid := COALESCE(p_user_id, auth.uid()); lim record; total record;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_authorized() THEN
    RAISE EXCEPTION 'Application access required' USING ERRCODE = '42501';
  END IF;
  IF target IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO lim FROM private.spending_limit_for(target);
  SELECT * INTO total FROM private.spending_totals(target);
  RETURN jsonb_build_object(
    'userId', target, 'limitUsd', lim.limit_usd, 'spentUsd', total.spent, 'source', lim.source,
    'workspaceLimitUsd', (SELECT default_monthly_limit_usd FROM public.spending_policy WHERE singleton),
    'periodStart', date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
    'unknownCostRequests', total.unknown_cost,
    'reservedUsd', total.held, 'reservedRequests', total.held_count,
    'blocked', lim.limit_usd IS NOT NULL AND total.spent + total.held >= lim.limit_usd
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_image_job_within_limit(uuid,uuid,text,jsonb,jsonb,numeric,integer),
  public.start_request_within_limit(uuid,uuid,uuid,text,text,text,numeric,integer),
  public.link_spending_usage(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_image_job_within_limit(uuid,uuid,text,jsonb,jsonb,numeric,integer),
  public.start_request_within_limit(uuid,uuid,uuid,text,text,text,numeric,integer),
  public.link_spending_usage(uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.get_spending_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_spending_status(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
