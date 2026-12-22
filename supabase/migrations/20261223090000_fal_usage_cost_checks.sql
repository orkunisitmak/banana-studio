BEGIN;

-- fal publishes a request's charge some time after its result. A usage record
-- saved without a cost waits here until the server reads the actual charge.
-- Only the server links a record to a provider request; members cannot.
CREATE TABLE public.usage_cost_checks (
  usage_log_id uuid PRIMARY KEY REFERENCES public.usage_logs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id text NOT NULL UNIQUE CHECK (length(request_id) BETWEEN 1 AND 200 AND request_id !~ '[\s,]'),
  generation_id text,
  attempts smallint NOT NULL DEFAULT 0,
  -- NULL: finished, see outcome.
  next_check_at timestamptz,
  outcome text CHECK (outcome IN ('recorded','unavailable')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_cost_checks_due ON public.usage_cost_checks(next_check_at) WHERE next_check_at IS NOT NULL;
CREATE INDEX usage_cost_checks_user ON public.usage_cost_checks(user_id);
ALTER TABLE public.usage_cost_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.usage_cost_checks FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.usage_cost_checks TO service_role;

-- Save one billing lookup. Requests missing from p_costs keep an unknown cost
-- and are retried at growing intervals, then left as unavailable.
CREATE FUNCTION public.record_usage_costs(p_request_ids text[], p_costs jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  retry_after constant interval[] := ARRAY['10 minutes','1 hour','6 hours','1 day','3 days']::interval[];
  c public.usage_cost_checks;
  usd numeric;
  recorded integer := 0;
BEGIN
  FOR c IN SELECT * FROM public.usage_cost_checks
    WHERE request_id = ANY(p_request_ids) AND next_check_at IS NOT NULL ORDER BY usage_log_id FOR UPDATE
  LOOP
    usd := CASE WHEN jsonb_typeof(p_costs->c.request_id) = 'number' THEN (p_costs->>c.request_id)::numeric END;
    IF usd >= 0 THEN
      UPDATE public.usage_logs SET estimated_cost = usd WHERE id = c.usage_log_id AND user_id = c.user_id;
      UPDATE public.generations SET metadata = coalesce(metadata,'{}'::jsonb)
          || jsonb_build_object('generationCost',jsonb_build_object('usd',usd,'source','provider_actual'))
        WHERE id = c.generation_id AND user_id = c.user_id;
      UPDATE public.usage_cost_checks SET attempts = c.attempts+1, next_check_at = NULL, outcome = 'recorded'
        WHERE usage_log_id = c.usage_log_id;
      recorded := recorded+1;
    ELSE
      UPDATE public.usage_cost_checks SET attempts = c.attempts+1, next_check_at = now()+retry_after[c.attempts+1],
          outcome = CASE WHEN retry_after[c.attempts+1] IS NULL THEN 'unavailable' END
        WHERE usage_log_id = c.usage_log_id;
    END IF;
  END LOOP;
  RETURN recorded;
END;
$$;
REVOKE ALL ON FUNCTION public.record_usage_costs(text[],jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_usage_costs(text[],jsonb) TO service_role;

COMMIT;
