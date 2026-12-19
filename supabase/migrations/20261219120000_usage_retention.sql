BEGIN;

-- Prompt excerpts are kept only for a short window; billing totals and model
-- counts never depend on prompt text.
ALTER TABLE public.usage_logs
  ADD COLUMN IF NOT EXISTS prompt_digest text,
  ADD COLUMN IF NOT EXISTS prompt_redacted_at timestamptz;

UPDATE public.usage_logs SET prompt = left(prompt, 500) WHERE char_length(prompt) > 500;
UPDATE public.usage_logs
SET prompt_digest = encode(sha256(convert_to(prompt, 'UTF8')), 'hex')
WHERE prompt IS NOT NULL AND prompt_digest IS NULL;

ALTER TABLE public.usage_logs DROP CONSTRAINT IF EXISTS usage_logs_prompt_length_check;
ALTER TABLE public.usage_logs ADD CONSTRAINT usage_logs_prompt_length_check
  CHECK (prompt IS NULL OR char_length(prompt) <= 500);
ALTER TABLE public.usage_logs DROP CONSTRAINT IF EXISTS usage_logs_prompt_digest_check;
ALTER TABLE public.usage_logs ADD CONSTRAINT usage_logs_prompt_digest_check
  CHECK (prompt_digest IS NULL OR prompt_digest ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION private.set_usage_prompt_digest()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.prompt IS NOT NULL THEN
    NEW.prompt := left(NEW.prompt, 500);
    NEW.prompt_digest := encode(sha256(convert_to(NEW.prompt, 'UTF8')), 'hex');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.set_usage_prompt_digest() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS usage_logs_prompt_digest ON public.usage_logs;
CREATE TRIGGER usage_logs_prompt_digest
  BEFORE INSERT OR UPDATE OF prompt ON public.usage_logs
  FOR EACH ROW EXECUTE FUNCTION private.set_usage_prompt_digest();

-- Daily billing aggregates survive raw usage-row deletion without retaining
-- prompts, task IDs or per-request rows.
CREATE TABLE IF NOT EXISTS private.usage_daily_aggregates (
  day date NOT NULL,
  action text NOT NULL,
  model text NOT NULL,
  request_count bigint NOT NULL DEFAULT 0,
  image_count bigint NOT NULL DEFAULT 0,
  known_cost_usd numeric NOT NULL DEFAULT 0,
  unknown_cost_requests bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, action, model)
);
REVOKE ALL ON TABLE private.usage_daily_aggregates FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.usage_retention_runs (
  id bigserial PRIMARY KEY,
  run_at timestamptz NOT NULL DEFAULT now(),
  usage_days integer NOT NULL,
  task_days integer NOT NULL,
  redacted_prompts bigint NOT NULL DEFAULT 0,
  aggregated_groups bigint NOT NULL DEFAULT 0,
  deleted_usage bigint NOT NULL DEFAULT 0,
  deleted_tasks bigint NOT NULL DEFAULT 0
);
REVOKE ALL ON TABLE private.usage_retention_runs FROM PUBLIC, anon, authenticated;

-- Account owners may remove prompt text from their own usage records without
-- touching billing totals or other accounts.
CREATE OR REPLACE FUNCTION public.anonymize_my_usage_prompt()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE affected integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_authorized() THEN
    RAISE EXCEPTION 'Application access required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.usage_logs
  SET prompt = NULL,
      prompt_digest = coalesce(prompt_digest, encode(sha256(convert_to(prompt, 'UTF8')), 'hex')),
      prompt_redacted_at = coalesce(prompt_redacted_at, now())
  WHERE user_id = auth.uid() AND prompt IS NOT NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;
REVOKE ALL ON FUNCTION public.anonymize_my_usage_prompt() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anonymize_my_usage_prompt() TO authenticated;

CREATE OR REPLACE FUNCTION public.purge_usage_retention(
  p_prompt_days integer DEFAULT 30,
  p_raw_days integer DEFAULT 400,
  p_task_days integer DEFAULT 365,
  p_batch integer DEFAULT 5000
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  redacted bigint := 0;
  aggregated bigint := 0;
  deleted_usage bigint := 0;
  deleted_tasks bigint := 0;
  cutoff_prompt timestamptz;
  cutoff_raw timestamptz;
  cutoff_task timestamptz;
BEGIN
  IF p_prompt_days IS NULL OR p_raw_days IS NULL OR p_task_days IS NULL OR p_batch IS NULL
    OR p_prompt_days NOT BETWEEN 1 AND 3650
    OR p_raw_days NOT BETWEEN p_prompt_days AND 3650
    OR p_task_days NOT BETWEEN 1 AND 3650
    OR p_batch NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Invalid retention settings' USING ERRCODE = '22023';
  END IF;
  cutoff_prompt := now() - make_interval(days => p_prompt_days);
  cutoff_raw := now() - make_interval(days => p_raw_days);
  cutoff_task := now() - make_interval(days => p_task_days);

  WITH candidates AS (
    SELECT id FROM public.usage_logs
    WHERE prompt IS NOT NULL AND created_at < cutoff_prompt
    ORDER BY created_at, id
    LIMIT p_batch
    FOR UPDATE SKIP LOCKED
  ), redacted_rows AS (
    UPDATE public.usage_logs u
    SET prompt = NULL,
        prompt_digest = coalesce(u.prompt_digest, encode(sha256(convert_to(u.prompt, 'UTF8')), 'hex')),
        prompt_redacted_at = coalesce(u.prompt_redacted_at, now())
    FROM candidates c
    WHERE u.id = c.id
    RETURNING u.id
  )
  SELECT count(*) INTO redacted FROM redacted_rows;

  WITH candidates AS (
    SELECT id FROM public.usage_logs
    WHERE created_at < cutoff_raw
    ORDER BY created_at, id
    LIMIT p_batch
    FOR UPDATE SKIP LOCKED
  ), daily AS (
    SELECT (u.created_at AT TIME ZONE 'UTC')::date AS day,
           u.action,
           u.model,
           count(*)::bigint AS request_count,
           sum(greatest(coalesce(u.image_count, 0), 0))::bigint AS image_count,
           sum(CASE WHEN u.estimated_cost IS NOT NULL
                      AND u.estimated_cost NOT IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
                    THEN greatest(u.estimated_cost, 0) ELSE 0 END) AS known_cost_usd,
           count(*) FILTER (
             WHERE u.estimated_cost IS NULL
                OR u.estimated_cost IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
           )::bigint AS unknown_cost_requests
    FROM public.usage_logs u
    JOIN candidates c ON c.id = u.id
    GROUP BY 1, 2, 3
  ), upserted AS (
    INSERT INTO private.usage_daily_aggregates(
      day, action, model, request_count, image_count, known_cost_usd, unknown_cost_requests
    )
    SELECT day, action, model, request_count, image_count, known_cost_usd, unknown_cost_requests
    FROM daily
    ON CONFLICT (day, action, model) DO UPDATE SET
      request_count = private.usage_daily_aggregates.request_count + EXCLUDED.request_count,
      image_count = private.usage_daily_aggregates.image_count + EXCLUDED.image_count,
      known_cost_usd = private.usage_daily_aggregates.known_cost_usd + EXCLUDED.known_cost_usd,
      unknown_cost_requests = private.usage_daily_aggregates.unknown_cost_requests + EXCLUDED.unknown_cost_requests,
      updated_at = now()
    RETURNING 1
  ), deleted AS (
    DELETE FROM public.usage_logs u
    USING candidates c
    WHERE u.id = c.id
    RETURNING u.id
  )
  SELECT (SELECT count(*) FROM upserted), (SELECT count(*) FROM deleted)
  INTO aggregated, deleted_usage;

  WITH candidates AS (
    SELECT p.provider, p.task_id FROM public.provider_tasks p
    WHERE p.created_at < cutoff_task
      AND NOT EXISTS (
        SELECT 1 FROM public.generations g
        WHERE (g.type = 'video' AND g.task_id = p.task_id)
           OR (p.provider = 'fal' AND g.metadata->>'falRequestId' = p.task_id)
      )
    ORDER BY p.created_at
    LIMIT p_batch
    FOR UPDATE OF p SKIP LOCKED
  ), deleted AS (
    DELETE FROM public.provider_tasks p
    USING candidates c
    WHERE p.provider = c.provider AND p.task_id = c.task_id
    RETURNING 1
  )
  SELECT count(*) INTO deleted_tasks FROM deleted;

  INSERT INTO private.usage_retention_runs(
    usage_days, task_days, redacted_prompts, aggregated_groups, deleted_usage, deleted_tasks
  ) VALUES (p_prompt_days, p_task_days, redacted, aggregated, deleted_usage, deleted_tasks);

  RETURN jsonb_build_object(
    'redactedPrompts', redacted,
    'aggregatedGroups', aggregated,
    'deletedUsage', deleted_usage,
    'deletedTasks', deleted_tasks,
    'remaining', redacted = p_batch OR deleted_usage = p_batch OR deleted_tasks = p_batch
  );
END;
$$;
REVOKE ALL ON FUNCTION public.purge_usage_retention(integer, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_usage_retention(integer, integer, integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
