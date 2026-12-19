-- Private media bucket limits and per-account storage quotas. Supabase Storage
-- enforces the bucket size and MIME allowlist on direct uploads; the
-- storage.objects trigger keeps cumulative usage and rejects a write that
-- would exceed the account's combined byte quota. Existing objects are
-- counted once during migration.
BEGIN;

UPDATE storage.buckets
SET public = false,
    file_size_limit = 524288000,
    allowed_mime_types = ARRAY[
      'application/octet-stream',
      'application/pdf',
      'image/avif',
      'image/bmp',
      'image/gif',
      'image/heic',
      'image/heif',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/svg+xml',
      'image/tiff',
      'image/webp',
      'video/mp4',
      'video/quicktime',
      'video/webm',
      'audio/aac',
      'audio/aiff',
      'audio/flac',
      'audio/mp3',
      'audio/mp4',
      'audio/mpeg',
      'audio/ogg',
      'audio/vnd.wave',
      'audio/wav',
      'audio/wave',
      'audio/x-aiff',
      'audio/x-flac',
      'audio/x-m4a',
      'audio/x-wav'
    ]::text[]
WHERE id = 'media';

CREATE TABLE public.storage_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  default_quota_bytes bigint CHECK (default_quota_bytes IS NULL OR (default_quota_bytes >= 0 AND default_quota_bytes <= 1099511627776)),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.storage_policy(default_quota_bytes) VALUES (21474836480);

-- No row: the account follows the workspace default. A row with a NULL quota
-- exempts the account from the workspace default.
CREATE TABLE public.user_storage_quotas (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  quota_bytes bigint CHECK (quota_bytes IS NULL OR (quota_bytes >= 0 AND quota_bytes <= 1099511627776)),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.storage_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_storage_quotas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.storage_policy, public.user_storage_quotas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.storage_policy, public.user_storage_quotas TO service_role;

CREATE TABLE private.media_storage_usage (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  used_bytes bigint NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.media_storage_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.media_storage_usage FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.media_object_bytes(p_metadata jsonb)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT GREATEST(COALESCE(
    CASE WHEN coalesce(p_metadata->>'size', '') ~ '^[0-9]{1,18}$' THEN (p_metadata->>'size')::bigint END,
    CASE WHEN coalesce(p_metadata->>'contentLength', '') ~ '^[0-9]{1,18}$' THEN (p_metadata->>'contentLength')::bigint END,
    0), 0);
$$;

CREATE OR REPLACE FUNCTION private.media_owner_uuid(p_owner_id text, p_name text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE candidate text := nullif(btrim(coalesce(p_owner_id, '')), '');
BEGIN
  IF candidate IS NULL THEN
    IF p_name ~* '^openai/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' THEN
      candidate := split_part(p_name, '/', 2);
    ELSIF p_name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' THEN
      candidate := split_part(p_name, '/', 1);
    ELSE
      SELECT l.user_id::text INTO candidate FROM private.legacy_media_owners l WHERE l.name = p_name LIMIT 1;
    END IF;
  END IF;
  IF candidate ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = candidate::uuid) THEN
      RETURN candidate::uuid;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION private.effective_media_quota(p_user_id uuid)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  workspace_quota bigint;
  account public.user_storage_quotas%ROWTYPE;
BEGIN
  SELECT default_quota_bytes INTO workspace_quota FROM public.storage_policy WHERE singleton;
  SELECT * INTO account FROM public.user_storage_quotas WHERE user_id = p_user_id;
  IF FOUND THEN RETURN account.quota_bytes; END IF;
  RETURN workspace_quota;
END;
$$;

CREATE OR REPLACE FUNCTION private.reserve_media_storage(p_user_id uuid, p_delta bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  used bigint;
  quota bigint;
BEGIN
  IF p_user_id IS NULL OR p_delta IS NULL OR p_delta = 0 THEN RETURN; END IF;
  IF p_delta > 0 THEN
    INSERT INTO private.media_storage_usage(user_id, used_bytes) VALUES (p_user_id, 0)
      ON CONFLICT (user_id) DO NOTHING;
    SELECT used_bytes INTO used FROM private.media_storage_usage WHERE user_id = p_user_id FOR UPDATE;
    quota := private.effective_media_quota(p_user_id);
    IF quota IS NOT NULL AND used + p_delta > quota THEN
      RAISE EXCEPTION 'Storage quota exceeded: % of % bytes used; upload of % bytes would exceed the limit.', used, quota, p_delta
        USING ERRCODE = '54000';
    END IF;
    UPDATE private.media_storage_usage SET used_bytes = used + p_delta, updated_at = now() WHERE user_id = p_user_id;
  ELSE
    UPDATE private.media_storage_usage SET used_bytes = GREATEST(used_bytes + p_delta, 0), updated_at = now() WHERE user_id = p_user_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.enforce_media_object_limits()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  old_is_media boolean := false;
  new_is_media boolean := false;
  old_owner uuid;
  new_owner uuid;
  old_bytes bigint := 0;
  new_bytes bigint := 0;
  bucket_limit bigint;
  bucket_mimes text[];
  mime text;
  changed boolean := false;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_is_media := OLD.bucket_id = 'media';
    IF old_is_media THEN
      old_owner := private.media_owner_uuid(OLD.owner_id::text, OLD.name);
      old_bytes := private.media_object_bytes(OLD.metadata);
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_is_media := NEW.bucket_id = 'media';
    IF new_is_media THEN
      new_owner := private.media_owner_uuid(NEW.owner_id::text, NEW.name);
      new_bytes := private.media_object_bytes(NEW.metadata);
      IF TG_OP = 'UPDATE' THEN
        changed := NEW.bucket_id IS DISTINCT FROM OLD.bucket_id
          OR NEW.name IS DISTINCT FROM OLD.name
          OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
          OR NEW.metadata IS DISTINCT FROM OLD.metadata;
      ELSE
        changed := true;
      END IF;
      IF changed THEN
        SELECT file_size_limit, allowed_mime_types INTO bucket_limit, bucket_mimes
          FROM storage.buckets WHERE id = 'media';
        IF bucket_limit IS NOT NULL AND new_bytes > bucket_limit THEN
          RAISE EXCEPTION 'The media file exceeds the % byte storage limit.', bucket_limit USING ERRCODE = '54000';
        END IF;
        mime := lower(split_part(coalesce(NEW.metadata->>'mimetype', NEW.metadata->>'contentType', ''), ';', 1));
        IF mime <> '' AND bucket_mimes IS NOT NULL AND NOT (mime = ANY (bucket_mimes)) THEN
          RAISE EXCEPTION 'This media file type is not allowed: %', mime USING ERRCODE = '54000';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF new_is_media THEN
      PERFORM private.reserve_media_storage(new_owner, new_bytes);
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF old_is_media THEN
      PERFORM private.reserve_media_storage(old_owner, -old_bytes);
    END IF;
    RETURN OLD;
  ELSE
    IF old_is_media AND new_is_media AND old_owner IS NOT DISTINCT FROM new_owner THEN
      IF new_bytes <> old_bytes THEN
        PERFORM private.reserve_media_storage(new_owner, new_bytes - old_bytes);
      END IF;
    ELSE
      IF old_is_media THEN
        PERFORM private.reserve_media_storage(old_owner, -old_bytes);
      END IF;
      IF new_is_media THEN
        PERFORM private.reserve_media_storage(new_owner, new_bytes);
      END IF;
    END IF;
    RETURN NEW;
  END IF;
END;
$$;

INSERT INTO private.media_storage_usage(user_id, used_bytes)
SELECT owner_id, sum(object_bytes)::bigint
FROM (
  SELECT private.media_owner_uuid(o.owner_id::text, o.name) AS owner_id,
         private.media_object_bytes(o.metadata) AS object_bytes
  FROM storage.objects o
  WHERE o.bucket_id = 'media'
) media
WHERE owner_id IS NOT NULL AND object_bytes > 0
GROUP BY owner_id
ON CONFLICT (user_id) DO UPDATE SET used_bytes = EXCLUDED.used_bytes, updated_at = now();

DROP TRIGGER IF EXISTS enforce_media_object_limits ON storage.objects;
CREATE TRIGGER enforce_media_object_limits
BEFORE INSERT OR UPDATE OR DELETE ON storage.objects
FOR EACH ROW EXECUTE FUNCTION private.enforce_media_object_limits();

CREATE FUNCTION public.get_storage_quota_status(p_user_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target uuid := COALESCE(p_user_id, auth.uid());
  workspace_quota bigint;
  account public.user_storage_quotas%ROWTYPE;
  effective bigint;
  source text;
  used bigint := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_authorized() THEN
    RAISE EXCEPTION 'Application access required' USING ERRCODE = '42501';
  END IF;
  IF target IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  SELECT default_quota_bytes INTO workspace_quota FROM public.storage_policy WHERE singleton;
  SELECT * INTO account FROM public.user_storage_quotas WHERE user_id = target;
  IF FOUND THEN
    effective := account.quota_bytes;
    source := CASE WHEN account.quota_bytes IS NULL THEN 'exempt' ELSE 'account' END;
  ELSE
    effective := workspace_quota;
    source := CASE WHEN workspace_quota IS NULL THEN 'none' ELSE 'workspace' END;
  END IF;
  SELECT used_bytes INTO used FROM private.media_storage_usage WHERE user_id = target;
  IF used IS NULL THEN used := 0; END IF;
  RETURN jsonb_build_object(
    'userId', target,
    'usedBytes', used,
    'limitBytes', effective,
    'workspaceLimitBytes', workspace_quota,
    'source', source,
    'remainingBytes', CASE WHEN effective IS NULL THEN NULL ELSE GREATEST(effective - used, 0) END,
    'blocked', effective IS NOT NULL AND used >= effective
  );
END;
$$;

CREATE FUNCTION public.set_storage_quota(p_scope text, p_user_id uuid, p_mode text, p_limit_bytes bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_limit_bytes IS NOT NULL AND (p_limit_bytes < 0 OR p_limit_bytes > 1099511627776) THEN
    RAISE EXCEPTION 'Invalid storage quota' USING ERRCODE = '22023';
  END IF;
  IF p_scope = 'workspace' THEN
    IF p_mode IS NULL OR p_mode NOT IN ('limit', 'none') OR (p_mode = 'limit' AND p_limit_bytes IS NULL) THEN
      RAISE EXCEPTION 'Invalid storage quota' USING ERRCODE = '22023';
    END IF;
    UPDATE public.storage_policy
    SET default_quota_bytes = CASE WHEN p_mode = 'limit' THEN p_limit_bytes END,
        updated_by = auth.uid(), updated_at = now()
    WHERE singleton;
    RETURN public.get_storage_quota_status(auth.uid());
  END IF;
  IF p_scope IS DISTINCT FROM 'account' OR p_user_id IS NULL OR NOT EXISTS (SELECT FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Invalid storage quota' USING ERRCODE = '22023';
  END IF;
  IF p_mode = 'inherit' THEN
    DELETE FROM public.user_storage_quotas WHERE user_id = p_user_id;
  ELSIF p_mode = 'exempt' OR (p_mode = 'limit' AND p_limit_bytes IS NOT NULL) THEN
    INSERT INTO public.user_storage_quotas(user_id, quota_bytes, updated_by)
    VALUES (p_user_id, CASE WHEN p_mode = 'limit' THEN p_limit_bytes END, auth.uid())
    ON CONFLICT (user_id) DO UPDATE SET quota_bytes = EXCLUDED.quota_bytes, updated_by = auth.uid(), updated_at = now();
  ELSE
    RAISE EXCEPTION 'Invalid storage quota' USING ERRCODE = '22023';
  END IF;
  RETURN public.get_storage_quota_status(p_user_id);
END;
$$;

CREATE FUNCTION public.get_workspace_storage_quota()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(public.get_storage_quota_status(p.id) || jsonb_build_object('email', p.email, 'displayName', p.display_name, 'role', p.role)
      ORDER BY lower(COALESCE(p.display_name, p.email, '')))
    FROM public.profiles p
    WHERE EXISTS (SELECT FROM public.authorized_emails a WHERE lower(a.email) = lower(p.email) AND a.is_active)
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION private.media_object_bytes(jsonb), private.media_owner_uuid(text,text),
  private.effective_media_quota(uuid), private.reserve_media_storage(uuid,bigint),
  private.enforce_media_object_limits() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_storage_quota_status(uuid), public.set_storage_quota(text,uuid,text,bigint),
  public.get_workspace_storage_quota() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_storage_quota_status(uuid), public.set_storage_quota(text,uuid,text,bigint),
  public.get_workspace_storage_quota() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
