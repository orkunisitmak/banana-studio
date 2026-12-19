BEGIN;

-- Provider-neutral request admission. Every paid provider route records the
-- provider it is about to call before dispatch; historical rows stay valid.
ALTER TABLE private.openai_requests ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'unknown';
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'openai_requests_provider_check' AND conrelid = 'private.openai_requests'::regclass
  ) THEN
    ALTER TABLE private.openai_requests ADD CONSTRAINT openai_requests_provider_check
      CHECK (provider ~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$');
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.start_openai_request(uuid,uuid,uuid,text,text);

-- One transaction admits a request only when the session is authorized, the
-- generation is not already spent, the user and workspace are under their
-- concurrency, rolling and monthly request ceilings, and this month's spend
-- is below the effective spending limit.
CREATE FUNCTION public.start_openai_request(
  p_id uuid, p_user_id uuid, p_session_id uuid, p_kind text,
  p_generation_id text DEFAULT NULL, p_provider text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_month_start timestamptz := date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_next_month timestamptz := (date_trunc('month', clock_timestamp() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC';
  v_provider text := coalesce(nullif(btrim(p_provider), ''), 'unknown');
  v_user_minute integer; v_user_day integer; v_user_month integer; v_user_active integer;
  v_global_minute integer; v_global_day integer; v_global_month integer; v_global_active integer;
  override public.user_spending_limits%ROWTYPE;
  workspace_limit numeric;
  effective_limit numeric;
  spent numeric;
BEGIN
  IF NOT private.image_job_authorized(p_user_id, p_session_id) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'session');
  END IF;
  IF p_kind NOT IN ('image', 'text') OR p_kind IS NULL THEN
    RAISE EXCEPTION 'Invalid request kind' USING ERRCODE = '22023';
  END IF;
  IF v_provider !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid provider' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(711902, 1);
  IF p_kind = 'image' AND p_generation_id IS NOT NULL AND (EXISTS (
    SELECT 1 FROM private.openai_requests WHERE user_id = p_user_id AND generation_id = p_generation_id
      AND kind = 'image' AND outcome <> 'rejected'
  ) OR EXISTS (SELECT 1 FROM private.image_jobs WHERE id = p_generation_id AND user_id = p_user_id AND dispatched_at IS NOT NULL)) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'duplicate');
  END IF;
  SELECT count(*) FILTER (WHERE started_at > v_now - interval '1 minute'),
         count(*) FILTER (WHERE started_at > v_now - interval '24 hours'),
         count(*) FILTER (WHERE started_at >= v_month_start),
         count(*) FILTER (WHERE outcome = 'accepted' AND started_at > v_now - interval '5 minutes')
    INTO v_global_minute, v_global_day, v_global_month, v_global_active
    FROM private.openai_requests
    WHERE started_at >= least(v_month_start, v_now - interval '24 hours');
  SELECT count(*) FILTER (WHERE started_at > v_now - interval '1 minute'),
         count(*) FILTER (WHERE started_at > v_now - interval '24 hours'),
         count(*) FILTER (WHERE started_at >= v_month_start),
         count(*) FILTER (WHERE outcome = 'accepted' AND started_at > v_now - interval '5 minutes')
    INTO v_user_minute, v_user_day, v_user_month, v_user_active
    FROM private.openai_requests
    WHERE user_id = p_user_id AND started_at >= least(v_month_start, v_now - interval '24 hours');

  -- The monthly budget is enforced here as well as by the pre-flight status
  -- read, so a concurrent request cannot slip past the ceiling between them.
  SELECT default_monthly_limit_usd INTO workspace_limit FROM public.spending_policy WHERE singleton;
  SELECT * INTO override FROM public.user_spending_limits WHERE user_id = p_user_id;
  IF FOUND THEN
    effective_limit := override.monthly_limit_usd;
  ELSIF EXISTS (SELECT FROM public.profiles WHERE id = p_user_id AND role = 'admin') THEN
    effective_limit := NULL;
  ELSE
    effective_limit := workspace_limit;
  END IF;
  IF effective_limit IS NOT NULL THEN
    SELECT COALESCE(sum(
             CASE
               WHEN estimated_cost IS NOT NULL
                    AND estimated_cost NOT IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
                 THEN GREATEST(estimated_cost, 0)
               ELSE (
                 CASE model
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
                 END
               ) * GREATEST(COALESCE(image_count, 1), 1)
             END
           ), 0)
      INTO spent
      FROM public.usage_logs WHERE user_id = p_user_id AND created_at >= v_month_start;
    IF spent >= effective_limit THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'spending',
        'retry_after', greatest(1, ceil(extract(epoch FROM v_next_month - v_now))::integer),
        'spentUsd', spent, 'limitUsd', effective_limit);
    END IF;
  END IF;

  IF v_user_month >= 8000 OR v_global_month >= 24000 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'monthly',
      'retry_after', greatest(1, ceil(extract(epoch FROM v_next_month - v_now))::integer));
  END IF;
  IF v_user_day >= 400 OR v_global_day >= 1200 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'daily', 'retry_after', 3600);
  END IF;
  IF v_user_minute >= 60 OR v_global_minute >= 150 OR v_user_active >= 24 OR v_global_active >= 48 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'rate', 'retry_after', 60);
  END IF;
  INSERT INTO private.openai_requests(id,user_id,session_id,kind,generation_id,provider,started_at)
    VALUES (p_id,p_user_id,p_session_id,p_kind,p_generation_id,v_provider,v_now);
  RETURN jsonb_build_object('allowed', true);
END;
$$;

DROP FUNCTION IF EXISTS public.finish_openai_request(uuid,text,text,integer);

CREATE FUNCTION public.finish_openai_request(
  p_id uuid, p_outcome text, p_provider_request_id text DEFAULT NULL,
  p_provider_status integer DEFAULT NULL, p_provider text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_provider text := nullif(btrim(p_provider), '');
BEGIN
  IF p_outcome NOT IN ('completed', 'failed', 'rejected') OR p_outcome IS NULL THEN
    RAISE EXCEPTION 'Invalid request outcome' USING ERRCODE = '22023';
  END IF;
  IF v_provider IS NOT NULL AND v_provider !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid provider' USING ERRCODE = '22023';
  END IF;
  UPDATE private.openai_requests SET outcome = p_outcome, finished_at = clock_timestamp(),
    provider_request_id = p_provider_request_id, provider_status = p_provider_status,
    provider = CASE WHEN provider = 'unknown' AND v_provider IS NOT NULL THEN v_provider ELSE provider END
  WHERE id = p_id AND outcome = 'accepted';
END;
$$;

-- Remaining request quota for the caller, or for any account when called by an
-- administrator. The workspace block is always the whole workspace's usage.
CREATE FUNCTION public.get_request_admission_status(p_user_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target uuid := COALESCE(p_user_id, auth.uid());
  v_now timestamptz := now();
  v_month_start timestamptz := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  u_minute integer; u_day integer; u_month integer; u_active integer;
  w_minute integer; w_day integer; w_month integer; w_active integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_authorized() THEN
    RAISE EXCEPTION 'Application access required' USING ERRCODE = '42501';
  END IF;
  IF target IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) FILTER (WHERE started_at > v_now - interval '1 minute'),
         count(*) FILTER (WHERE started_at > v_now - interval '24 hours'),
         count(*) FILTER (WHERE started_at >= v_month_start),
         count(*) FILTER (WHERE outcome = 'accepted' AND started_at > v_now - interval '5 minutes')
    INTO u_minute, u_day, u_month, u_active
    FROM private.openai_requests
    WHERE user_id = target AND started_at >= least(v_month_start, v_now - interval '24 hours');
  SELECT count(*) FILTER (WHERE started_at > v_now - interval '1 minute'),
         count(*) FILTER (WHERE started_at > v_now - interval '24 hours'),
         count(*) FILTER (WHERE started_at >= v_month_start),
         count(*) FILTER (WHERE outcome = 'accepted' AND started_at > v_now - interval '5 minutes')
    INTO w_minute, w_day, w_month, w_active
    FROM private.openai_requests
    WHERE started_at >= least(v_month_start, v_now - interval '24 hours');
  RETURN jsonb_build_object(
    'userId', target,
    'minute', jsonb_build_object('used', u_minute, 'limit', 60, 'remaining', greatest(0, 60 - u_minute)),
    'day', jsonb_build_object('used', u_day, 'limit', 400, 'remaining', greatest(0, 400 - u_day)),
    'month', jsonb_build_object('used', u_month, 'limit', 8000, 'remaining', greatest(0, 8000 - u_month)),
    'active', jsonb_build_object('used', u_active, 'limit', 24, 'remaining', greatest(0, 24 - u_active)),
    'workspace', jsonb_build_object(
      'minute', jsonb_build_object('used', w_minute, 'limit', 150, 'remaining', greatest(0, 150 - w_minute)),
      'day', jsonb_build_object('used', w_day, 'limit', 1200, 'remaining', greatest(0, 1200 - w_day)),
      'month', jsonb_build_object('used', w_month, 'limit', 24000, 'remaining', greatest(0, 24000 - w_month)),
      'active', jsonb_build_object('used', w_active, 'limit', 48, 'remaining', greatest(0, 48 - w_active))
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_openai_request(uuid,uuid,uuid,text,text,text),
  public.finish_openai_request(uuid,text,text,integer,text),
  public.get_request_admission_status(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_openai_request(uuid,uuid,uuid,text,text,text),
  public.finish_openai_request(uuid,text,text,integer,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_request_admission_status(uuid) TO authenticated;

-- Queue admission records the requested provider and enforces the same limits.
CREATE OR REPLACE FUNCTION public.claim_image_job(p_id text, p_user_id uuid, p_claim uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j private.image_jobs; admission jsonb; audit uuid; busy integer; ahead integer;
  checked_at timestamptz; cooldown timestamptz; wait_reason text; retry_at timestamptz;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(711902,1);
  SELECT * INTO j FROM private.image_jobs WHERE id=p_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('action','stop'); END IF;
  IF j.state IN ('completed','failed') THEN RETURN jsonb_build_object('action','stop'); END IF;
  IF j.state='dispatched' THEN
    IF j.audit_id IS NOT NULL AND EXISTS(SELECT 1 FROM private.openai_requests WHERE id=j.audit_id AND user_id=j.user_id
        AND generation_id=j.id AND kind='image' AND outcome='rejected' AND provider_status=429)
      AND NOT EXISTS(SELECT 1 FROM public.generations WHERE id=p_id AND user_id=j.user_id AND status='completed') THEN
      retry_at := clock_timestamp()+interval '60 seconds';
      UPDATE private.image_jobs SET state='queued',not_before=retry_at,dispatched_at=NULL,lease_until=NULL,claim_token=NULL,audit_id=NULL WHERE id=p_id;
      UPDATE public.generations SET status='pending',metadata=(coalesce(metadata,'{}'::jsonb)-'error')||
        jsonb_build_object('imageStage','queued','imageQueueWaitReason','rate','imageRateLimitRetryAt',floor(extract(epoch FROM retry_at)*1000)::bigint)
        WHERE id=p_id AND user_id=j.user_id AND status IS DISTINCT FROM 'completed';
      RETURN jsonb_build_object('action','wait','retryAfter',60);
    END IF;
    RETURN jsonb_build_object('action','observe','claim',j.claim_token,'audit',j.audit_id,'dispatchedAt',j.dispatched_at);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.generations WHERE id=p_id AND user_id=j.user_id) THEN
    UPDATE private.image_jobs SET state='failed',finished_at=clock_timestamp() WHERE id=p_id;
    RETURN jsonb_build_object('action','stop');
  END IF;
  IF NOT private.image_job_authorized(j.user_id,j.session_id) THEN
    UPDATE private.image_jobs SET state='failed',finished_at=clock_timestamp() WHERE id=p_id;
    UPDATE public.generations SET status='failed',metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('error','Queued generation cancelled because access was revoked.')
      WHERE id=p_id AND user_id=j.user_id AND status IS DISTINCT FROM 'completed';
    RETURN jsonb_build_object('action','stop');
  END IF;
  checked_at := clock_timestamp();
  IF j.state='preparing' AND j.lease_until>checked_at THEN RETURN jsonb_build_object('action','wait','retryAfter',30); END IF;
  SELECT not_before,reason INTO cooldown,wait_reason FROM private.image_provider_cooldown WHERE singleton AND not_before>checked_at;
  retry_at := j.not_before;
  IF cooldown IS NOT NULL AND j.payload->>'provider'='openai' THEN
    retry_at := greatest(retry_at,cooldown);
    UPDATE public.generations SET status='pending',metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('imageQueueWaitReason',wait_reason)
      WHERE id=p_id AND user_id=j.user_id AND (status IS NULL OR (status='pending' AND metadata->>'imageQueueWaitReason' IS DISTINCT FROM wait_reason));
  END IF;
  IF retry_at>checked_at THEN RETURN jsonb_build_object('action','wait','retryAfter',ceil(extract(epoch FROM retry_at-checked_at))); END IF;
  IF j.state='preparing' AND j.audit_id IS NOT NULL THEN PERFORM public.finish_openai_request(j.audit_id,'rejected'); END IF;
  IF j.prepare_attempts>=5 THEN
    UPDATE private.image_jobs SET state='failed',lease_until=NULL,finished_at=clock_timestamp() WHERE id=p_id;
    UPDATE public.generations SET status='failed',metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('error',
      'Preparing this image did not finish after several attempts. No generation was submitted. Try again, or use fewer or smaller references.')
      WHERE id=p_id AND user_id=j.user_id AND status IS DISTINCT FROM 'completed';
    RETURN jsonb_build_object('action','stop');
  END IF;
  SELECT count(*) INTO busy FROM private.image_jobs WHERE user_id=j.user_id AND id<>p_id
    AND ((state='preparing' AND lease_until>checked_at) OR (state='dispatched' AND dispatched_at>checked_at-interval '330 seconds'));
  IF busy>=24 THEN RETURN jsonb_build_object('action','wait','retryAfter',30); END IF;
  SELECT count(*) INTO ahead FROM private.image_jobs WHERE user_id=j.user_id AND state='queued'
    AND not_before<=checked_at AND sequence<j.sequence
    AND (cooldown IS NULL OR payload->>'provider' IS DISTINCT FROM 'openai');
  IF ahead>=24-busy THEN RETURN jsonb_build_object('action','wait','retryAfter',30); END IF;
  audit := gen_random_uuid();
  admission := public.start_openai_request(audit,j.user_id,j.session_id,'image',p_id,
    coalesce(nullif(j.payload->>'provider','auto'),'unknown'));
  IF NOT (admission->>'allowed')::boolean THEN
    IF admission->>'reason'='duplicate' THEN
      UPDATE private.image_jobs SET state='dispatched',dispatched_at=clock_timestamp(),claim_token=p_claim WHERE id=p_id;
      RETURN jsonb_build_object('action','observe','claim',p_claim,'dispatchedAt',clock_timestamp());
    END IF;
    UPDATE private.image_jobs SET state='queued',not_before=clock_timestamp()+make_interval(secs=>coalesce((admission->>'retry_after')::integer,60)),lease_until=NULL WHERE id=p_id;
    RETURN jsonb_build_object('action','wait','retryAfter',coalesce((admission->>'retry_after')::integer,60));
  END IF;
  UPDATE private.image_jobs SET state='preparing',claim_token=p_claim,audit_id=audit,lease_until=clock_timestamp()+interval '120 seconds',
    prepare_attempts=j.prepare_attempts+1 WHERE id=p_id;
  RETURN jsonb_build_object('action','prepare','claim',p_claim,'audit',audit,'payload',j.payload);
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
