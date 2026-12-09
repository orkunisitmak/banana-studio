BEGIN;

-- 1. Allow 'gemini-nano-banana-3' routed only to fal / auto / off.
DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'private.model_provider_preferences'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%seedream-5.5%'
  LOOP
    EXECUTE format('ALTER TABLE private.model_provider_preferences DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE private.model_provider_preferences
  ADD CONSTRAINT model_provider_preferences_route_check CHECK (CASE
    WHEN model IN ('gemini-3-pro-image-preview','gemini-nano-banana-2.1') THEN provider IN ('auto','off','fal','gemini','openrouter')
    WHEN model = 'gpt-image-2.5-sunburst' THEN provider IN ('auto','off','fal','openai','openrouter')
    WHEN model = 'gpt-image-2.6-sunburst' THEN provider IN ('auto','off','fal','openai')
    WHEN model IN ('seedream-5.5','gemini-nano-banana-3','gemini-omni-1.2-flash','happy-wan') THEN provider IN ('auto','off','fal')
    WHEN model IN ('seedance-2.0','seedance-2.5') THEN provider IN ('auto','off','fal','evolink','openrouter')
    WHEN model = 'minimax-h3' THEN provider IN ('auto','off','fal','evolink')
    WHEN model = 'magi-2' THEN provider IN ('auto','off','evolink')
    WHEN model = 'claude-opus-5.5' THEN provider IN ('auto','off','fal','evolink','anthropic','openrouter')
    WHEN model IN ('gemini-4-hydrogen','gemini-4-neon') THEN provider IN ('auto','off','fal','evolink','gemini','openrouter')
    WHEN model = 'gpt-6.2-sol' THEN provider IN ('auto','off','fal','evolink','openai','openrouter')
    ELSE false END);

-- 2. Authorize private access to deterministic Nano Banana 3 worker archives alongside Seedream and OpenAI.
CREATE OR REPLACE FUNCTION private.can_access_media(object_name text, object_owner text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.is_authorized() AND (
    public.is_admin() OR coalesce(object_owner = (SELECT auth.uid())::text, false)
    OR EXISTS (SELECT 1 FROM private.legacy_media_owners l WHERE l.name = object_name AND l.user_id = (SELECT auth.uid()))
    OR (object_owner IS NULL AND (
      EXISTS (SELECT 1 FROM private.openai_requests r WHERE r.user_id = (SELECT auth.uid()) AND r.kind = 'image' AND r.outcome = 'completed'
        AND r.generation_id = split_part(split_part(object_name, '/', 3), '.', 1)
        AND object_name = ANY (ARRAY(SELECT 'openai/' || r.user_id::text || '/' || r.generation_id || ext FROM unnest(ARRAY['.png','.jpg','.webp','.gif','.svg']) ext)))
      OR (split_part(object_name,'/',1) = (SELECT auth.uid())::text AND object_name ~ '^[0-9a-f-]+/seedream/[0-9a-f]{64}/[0-9]{1,2}\.(png|jpg)$'
        AND EXISTS (SELECT 1 FROM public.provider_tasks p WHERE p.provider = 'fal' AND p.user_id = (SELECT auth.uid()) AND
          encode(sha256(convert_to(p.task_id,'UTF8')),'hex') = split_part(object_name,'/',3)))
      OR (split_part(object_name,'/',1) = (SELECT auth.uid())::text AND object_name ~ '^[0-9a-f-]+/nano-banana-3/[0-9a-f]{64}/(?:[0-9]{1,2}\.(png|jpg|webp)|vector\.svg)$'
        AND EXISTS (SELECT 1 FROM public.provider_tasks p WHERE p.provider = 'fal' AND p.user_id = (SELECT auth.uid()) AND
          encode(sha256(convert_to(p.task_id,'UTF8')),'hex') = split_part(object_name,'/',3)))
    ))
  );
$$;
REVOKE ALL ON FUNCTION private.can_access_media(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_access_media(text,text) TO anon, authenticated;

-- 3. Resolve Nano Banana 3 primary archived rasters (or passive SVGs) in folder share links.
CREATE OR REPLACE FUNCTION public.resolve_folder_share(p_token_hash text, p_offset integer DEFAULT 0, p_media_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH shared AS (
    SELECT f.id, f.name, f.user_id, s.expires_at
    FROM public.folder_shares s
    JOIN public.folders f ON f.id = s.folder_id AND f.user_id = s.user_id
    JOIN auth.users u ON u.id = s.user_id
    WHERE (s.token_hash = p_token_hash OR s.legacy_token_hash = p_token_hash) AND s.expires_at > now()
      AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous, false)
      AND EXISTS (SELECT 1 FROM public.authorized_emails a
        WHERE lower(btrim(a.email)) = lower(btrim(u.email)) AND a.is_active)
      AND p_offset BETWEEN 0 AND 1000000
  ), media AS (
    SELECT g.id, g.created_at, original.name AS storage_path, thumbnail.name AS thumbnail_path
    FROM shared s
    JOIN public.generations g ON g.folder_id = s.id AND g.user_id = s.user_id
    JOIN storage.objects original ON original.bucket_id = 'media'
      AND original.name = coalesce(nullif(g.storage_path, ''), g.id || '.png')
      AND CASE
        WHEN g.image_model = 'seedream-5.5' AND g.task_id IS NOT NULL THEN
          g.status = 'completed' AND original.owner_id IS NULL
          AND EXISTS (SELECT 1 FROM public.provider_tasks p
            WHERE p.provider = 'fal' AND p.user_id = s.user_id AND p.task_id = g.task_id
              AND original.name = s.user_id::text || '/seedream/' || encode(sha256(convert_to(p.task_id, 'UTF8')), 'hex')
                || CASE original.metadata->>'mimetype' WHEN 'image/png' THEN '/0.png' WHEN 'image/jpeg' THEN '/0.jpg' END)
          AND original.metadata->>'mimetype' IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')
        WHEN g.image_model = 'gemini-nano-banana-3' AND g.task_id IS NOT NULL THEN
          g.status = 'completed' AND original.owner_id IS NULL
          AND EXISTS (SELECT 1 FROM public.provider_tasks p
            WHERE p.provider = 'fal' AND p.user_id = s.user_id AND p.task_id = g.task_id
              AND original.name = s.user_id::text || '/nano-banana-3/' || encode(sha256(convert_to(p.task_id, 'UTF8')), 'hex')
                || CASE original.metadata->>'mimetype'
                  WHEN 'image/png' THEN '/0.png'
                  WHEN 'image/jpeg' THEN '/0.jpg'
                  WHEN 'image/webp' THEN '/0.webp'
                  WHEN 'image/svg+xml' THEN '/vector.svg'
                END)
          AND original.metadata->>'mimetype' IN ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml')
        ELSE
          (original.owner_id = s.user_id::text OR EXISTS (
            SELECT 1 FROM private.legacy_media_owners l WHERE l.name = original.name AND l.user_id = s.user_id)
          OR (original.owner_id IS NULL AND original.name IN (
            'openai/' || s.user_id::text || '/' || g.id || '.png',
            'openai/' || s.user_id::text || '/' || g.id || '.jpg',
            'openai/' || s.user_id::text || '/' || g.id || '.webp')
            AND EXISTS (SELECT 1 FROM private.openai_requests r
              WHERE r.user_id = s.user_id AND r.generation_id = g.id
                AND r.kind = 'image' AND r.outcome = 'completed')))
          AND original.metadata->>'mimetype' IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')
      END
    LEFT JOIN storage.objects thumbnail ON thumbnail.bucket_id = 'media'
      -- Worker-archived outputs do not create a separate thumbnail object.
      AND (g.image_model NOT IN ('seedream-5.5', 'gemini-nano-banana-3') OR g.task_id IS NULL)
      AND thumbnail.name = coalesce(nullif(g.thumbnail_path, ''), g.id || '_thumb.png')
      AND (thumbnail.owner_id = s.user_id::text OR EXISTS (
        SELECT 1 FROM private.legacy_media_owners l WHERE l.name = thumbnail.name AND l.user_id = s.user_id))
      AND thumbnail.metadata->>'mimetype' IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')
    WHERE g.type = 'image' AND (g.status IS NULL OR g.status = 'completed')
      AND (p_media_id IS NULL OR g.id = p_media_id)
    ORDER BY g.created_at DESC, g.id DESC
    LIMIT 49 OFFSET p_offset
  )
  SELECT jsonb_build_object('name', s.name, 'expiresAt', s.expires_at, 'images', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', m.id, 'storagePath', m.storage_path,
      'thumbnailPath', m.thumbnail_path) ORDER BY m.created_at DESC, m.id DESC) FROM media m
  ), '[]'::jsonb)) FROM shared s;
$$;
REVOKE ALL ON FUNCTION public.resolve_folder_share(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_folder_share(text, integer, text) TO service_role;

-- 4. Conservative unknown-cost reserve for gemini-nano-banana-3 (up to 8K + thinking).
CREATE OR REPLACE FUNCTION public.get_spending_status(p_user_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target uuid := COALESCE(p_user_id, auth.uid());
  period_start timestamptz := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  override public.user_spending_limits%ROWTYPE;
  workspace_limit numeric;
  effective numeric;
  source text;
  spent numeric;
  unknown_cost integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_authorized() THEN
    RAISE EXCEPTION 'Application access required' USING ERRCODE = '42501';
  END IF;
  IF target IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT default_monthly_limit_usd INTO workspace_limit FROM public.spending_policy WHERE singleton;
  SELECT * INTO override FROM public.user_spending_limits WHERE user_id = target;
  IF FOUND THEN
    effective := override.monthly_limit_usd;
    source := CASE WHEN override.monthly_limit_usd IS NULL THEN 'exempt' ELSE 'account' END;
  ELSIF EXISTS (SELECT FROM public.profiles WHERE id = target AND role = 'admin') THEN
    effective := NULL; source := 'admin';
  ELSE
    effective := workspace_limit;
    source := CASE WHEN workspace_limit IS NULL THEN 'none' ELSE 'workspace' END;
  END IF;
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
         ), 0),
         count(*) FILTER (
           WHERE estimated_cost IS NULL
              OR estimated_cost IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
         )
  INTO spent, unknown_cost
  FROM public.usage_logs WHERE user_id = target AND created_at >= period_start;
  RETURN jsonb_build_object(
    'userId', target, 'limitUsd', effective, 'spentUsd', spent, 'source', source,
    'workspaceLimitUsd', workspace_limit, 'periodStart', period_start,
    'unknownCostRequests', unknown_cost,
    'blocked', effective IS NOT NULL AND spent >= effective
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_spending_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_spending_status(uuid) TO authenticated;

-- 5. Allow 'gemini-nano-banana-3' on durable private.image_jobs queue inserts.
CREATE OR REPLACE FUNCTION private.validate_image_job_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF coalesce(NEW.payload->>'model','') NOT IN (
    'gpt-image-2.6-sunburst',
    'gemini-3-pro-image-preview',
    'gemini-nano-banana-2.1',
    'gemini-nano-banana-3',
    'seedream-5.5'
  ) THEN
    RAISE EXCEPTION 'Unsupported image model' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.validate_image_job_insert() FROM PUBLIC;

COMMIT;
