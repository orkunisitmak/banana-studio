BEGIN;

-- BYPASSRLS does not confer table privileges. Workers persist manifests and
-- reconcile usage; sharing only needs to confirm ownership of the folder.
GRANT SELECT, INSERT, UPDATE (task_id, status, metadata, url, storage_path) ON public.generations TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.usage_logs TO service_role;
GRANT SELECT (id, user_id) ON public.folders TO service_role;

-- Only direct OpenAI refusals pause that route. A shorter refusal must not
-- replace the reason for an outstanding, longer wait.
CREATE OR REPLACE FUNCTION public.defer_refused_image_job(p_id text,p_claim uuid,p_retry_after integer,p_request_id text,p_wait_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j private.image_jobs; retry_at timestamptz; wait_reason text;
BEGIN
  IF p_retry_after IS NULL OR p_retry_after NOT BETWEEN 1 AND 86400
    OR p_wait_reason IS NULL OR p_wait_reason NOT IN ('rate','quota')
    OR (p_wait_reason='quota' AND p_retry_after<3600) THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(711902,1);
  SELECT * INTO j FROM private.image_jobs WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR j.state<>'dispatched' OR j.claim_token IS DISTINCT FROM p_claim OR j.audit_id IS NULL
    OR coalesce(j.payload->>'provider','auto') NOT IN ('openai','auto') THEN RETURN false; END IF;
  UPDATE private.openai_requests SET outcome='rejected',provider_status=429,provider_request_id=p_request_id,finished_at=clock_timestamp()
    WHERE id=j.audit_id AND user_id=j.user_id AND generation_id=j.id AND kind='image' AND outcome='accepted';
  IF NOT FOUND THEN RETURN false; END IF;
  retry_at := clock_timestamp()+make_interval(secs=>p_retry_after);
  UPDATE private.image_provider_cooldown SET not_before=greatest(not_before,retry_at),
    reason=CASE WHEN not_before<=retry_at THEN p_wait_reason ELSE reason END WHERE singleton RETURNING reason INTO wait_reason;
  UPDATE private.image_jobs SET state='queued',not_before=retry_at,dispatched_at=NULL,lease_until=NULL,claim_token=NULL,audit_id=NULL WHERE id=p_id;
  UPDATE public.generations SET status='pending',metadata=(coalesce(metadata,'{}'::jsonb)-'error')||jsonb_build_object(
    'imageStage','queued','imageQueueWaitReason',wait_reason,'imageRateLimitRetryAt',floor(extract(epoch FROM retry_at)*1000)::bigint)
    WHERE id=p_id AND user_id=j.user_id AND status IS DISTINCT FROM 'completed';
  -- Legacy galleries allow NULL status and metadata. Only a matching queued
  -- job on the paused route can restore a missing pending status.
  UPDATE public.generations g SET status='pending',metadata=coalesce(g.metadata,'{}'::jsonb)||jsonb_build_object('imageQueueWaitReason',wait_reason)
    FROM private.image_jobs q WHERE g.id=q.id AND g.user_id=q.user_id AND q.state='queued' AND q.payload->>'provider'='openai'
      AND (g.status IS NULL OR (g.status='pending' AND g.metadata->>'imageQueueWaitReason' IS DISTINCT FROM wait_reason));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.defer_rate_limited_image_job(p_id text,p_claim uuid,p_retry_after integer,p_request_id text DEFAULT NULL)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.defer_refused_image_job(p_id,p_claim,p_retry_after,p_request_id,'rate');
$$;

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
    -- Only an audited, unbilled refusal whose deferral was lost can be retried.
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
  -- Active work still occupies a slot regardless of provider. Reserve the
  -- remaining slots in sequence order only for jobs that could start now.
  SELECT count(*) INTO busy FROM private.image_jobs WHERE user_id=j.user_id AND id<>p_id
    AND ((state='preparing' AND lease_until>checked_at) OR (state='dispatched' AND dispatched_at>checked_at-interval '330 seconds'));
  IF busy>=24 THEN RETURN jsonb_build_object('action','wait','retryAfter',30); END IF;
  SELECT count(*) INTO ahead FROM private.image_jobs WHERE user_id=j.user_id AND state='queued'
    AND not_before<=checked_at AND sequence<j.sequence
    AND (cooldown IS NULL OR payload->>'provider' IS DISTINCT FROM 'openai');
  IF ahead>=24-busy THEN RETURN jsonb_build_object('action','wait','retryAfter',30); END IF;
  audit := gen_random_uuid();
  admission := public.start_openai_request(audit,j.user_id,j.session_id,'image',p_id);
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

-- Legacy native jobs without a pin use Auto (fal first). Only the worker
-- knows which provider is available. Check its resolved route before sending,
-- also covering cooldowns that began while a pinned job was being prepared.
CREATE OR REPLACE FUNCTION public.dispatch_image_job(p_id text,p_claim uuid,p_metadata jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j private.image_jobs; cooldown timestamptz; wait_reason text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(711902,1);
  SELECT * INTO j FROM private.image_jobs WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR j.state<>'preparing' OR j.claim_token IS DISTINCT FROM p_claim OR j.lease_until<=clock_timestamp()
    OR NOT private.image_job_authorized(j.user_id,j.session_id) THEN RETURN false; END IF;
  IF coalesce(nullif(j.payload->>'provider','auto'),p_metadata->>'generationProvider')='openai' THEN
    SELECT not_before,reason INTO cooldown,wait_reason FROM private.image_provider_cooldown WHERE singleton AND not_before>clock_timestamp();
    IF FOUND THEN
      UPDATE public.generations SET status='pending',metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('imageQueueWaitReason',wait_reason,
        'imageRateLimitRetryAt',floor(extract(epoch FROM cooldown)*1000)::bigint)
        WHERE id=p_id AND user_id=j.user_id AND (status='pending' OR status IS NULL);
      IF NOT FOUND THEN RETURN false; END IF;
      PERFORM public.finish_openai_request(j.audit_id,'rejected');
      UPDATE private.image_jobs SET state='queued',not_before=cooldown,lease_until=NULL,claim_token=NULL,audit_id=NULL,
        prepare_attempts=greatest(0,prepare_attempts-1) WHERE id=p_id;
      RETURN false;
    END IF;
  END IF;
  -- The gallery can be deleted or completed during preparation. Use the
  -- actual processing update, not an earlier existence check, to gate sending.
  UPDATE public.generations SET status='processing',
    metadata=(coalesce(metadata,'{}'::jsonb)-'imageQueueWaitReason'-'imageRateLimitRetryAt')
      ||coalesce(p_metadata,'{}'::jsonb)||jsonb_build_object('imageStage','generating')
    WHERE id=p_id AND user_id=j.user_id AND status IS DISTINCT FROM 'completed';
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE private.image_jobs SET state='dispatched',dispatched_at=clock_timestamp(),lease_until=NULL,prepare_attempts=0 WHERE id=p_id;
  RETURN true;
END;
$$;

-- Filter before the sweep limit so a paused prefix cannot starve another
-- route. Observing an existing dispatch never consumes provider quota.
CREATE OR REPLACE FUNCTION public.image_job_outbox(p_limit integer DEFAULT 40)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH checkpoint AS (
    SELECT clock_timestamp() AS checked_at,not_before AS cooldown FROM private.image_provider_cooldown WHERE singleton
  ), jobs AS (
    SELECT j.id,j.user_id,j.sequence FROM private.image_jobs j CROSS JOIN checkpoint c
    WHERE (j.published_at IS NULL OR j.published_at<c.checked_at-interval '5 minutes') AND (
      (j.state='dispatched' AND j.dispatched_at<c.checked_at-interval '330 seconds') OR
      ((j.state='queued' OR (j.state='preparing' AND j.lease_until<=c.checked_at)) AND j.not_before<=c.checked_at
        AND (c.cooldown<=c.checked_at OR j.payload->>'provider' IS DISTINCT FROM 'openai')))
    ORDER BY j.sequence LIMIT least(greatest(p_limit,1),100)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'userId',user_id) ORDER BY sequence),'[]'::jsonb) FROM jobs;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
