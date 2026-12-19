BEGIN;

CREATE TABLE IF NOT EXISTS public.projects (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS projects_owner_created ON public.projects(user_id, created_at DESC, id);

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.projects FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;

DROP POLICY IF EXISTS active_access_required ON public.projects;
DROP POLICY IF EXISTS owner_read ON public.projects;
DROP POLICY IF EXISTS owner_insert ON public.projects;
DROP POLICY IF EXISTS owner_update ON public.projects;
DROP POLICY IF EXISTS owner_delete ON public.projects;

CREATE POLICY active_access_required ON public.projects AS RESTRICTIVE FOR ALL TO public
  USING ((SELECT public.is_authorized()))
  WITH CHECK ((SELECT public.is_authorized()));
CREATE POLICY owner_read ON public.projects FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));
CREATE POLICY owner_insert ON public.projects FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY owner_update ON public.projects FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY owner_delete ON public.projects FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

COMMIT;
