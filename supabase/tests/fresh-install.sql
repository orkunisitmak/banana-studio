DO $$ BEGIN
 IF EXISTS(SELECT FROM public.profiles) OR EXISTS(SELECT FROM public.authorized_emails) OR EXISTS(SELECT FROM public.generations) THEN RAISE EXCEPTION 'Fresh install contains account or media data';END IF;
 IF EXISTS(SELECT FROM storage.buckets WHERE id='media' AND public) THEN RAISE EXCEPTION 'Media bucket is public';END IF;
 IF EXISTS(SELECT FROM pg_tables WHERE schemaname='public' AND NOT rowsecurity) THEN RAISE EXCEPTION 'An application table is missing row security';END IF;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('00000000-0000-4000-8000-000000000001','owner@example.invalid',now()),
 ('00000000-0000-4000-8000-000000000002','member@example.invalid',now()),
 ('00000000-0000-4000-8000-000000000003','outsider@example.invalid',now());
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.profiles WHERE role<>'user') THEN RAISE EXCEPTION 'OAuth registration granted admin';END IF;
 IF EXISTS(SELECT FROM public.authorized_emails) THEN RAISE EXCEPTION 'OAuth registration granted membership';END IF;
END $$;
INSERT INTO public.authorized_emails(email) VALUES('owner@example.invalid'),('member@example.invalid');
UPDATE public.profiles SET role='admin' WHERE email='owner@example.invalid';
INSERT INTO public.generations(id,user_id,prompt,created_at) VALUES ('owner-image','00000000-0000-4000-8000-000000000001','Synthetic owner image',1),('member-image','00000000-0000-4000-8000-000000000002','Synthetic member image',2);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SELECT set_config('request.jwt.claims','{"email":"member@example.invalid"}',false);
DO $$ DECLARE prefs jsonb; route text; BEGIN
 IF NOT public.is_authorized() THEN RAISE EXCEPTION 'Invited user denied';END IF;
 IF public.is_admin() THEN RAISE EXCEPTION 'Member has admin rights';END IF;
 IF (SELECT count(*) FROM public.generations)<>1 THEN RAISE EXCEPTION 'Cross-owner gallery access';END IF;
 prefs:=public.get_text_model_preferences();IF prefs->>'model' IS DISTINCT FROM 'claude-opus-5.5' OR prefs->>'reasoningEffort' IS DISTINCT FROM 'medium' OR prefs->'featureModels' IS DISTINCT FROM '{}'::jsonb THEN RAISE EXCEPTION 'Default preferences are incorrect';END IF;
 prefs:=public.save_text_model_preferences('me','gemini-4-hydrogen','HIGH','high',auth.uid(),'{"variation":"gpt-6.2-sol"}'::jsonb);
 IF prefs->'featureModels'->>'variation' IS DISTINCT FROM 'gpt-6.2-sol' OR prefs->>'source' IS DISTINCT FROM 'personal' THEN RAISE EXCEPTION 'Feature override not saved';END IF;
 prefs:=public.save_text_model_preferences('me','gemini-4-neon','MEDIUM','high',auth.uid(),'{"enhance":"gemini-4-neon"}'::jsonb);
 IF prefs->>'model' IS DISTINCT FROM 'gemini-4-neon' OR prefs->'featureModels'->>'enhance' IS DISTINCT FROM 'gemini-4-neon' THEN RAISE EXCEPTION 'Neon preference not saved';END IF;
 BEGIN
  PERFORM public.save_text_model_preferences('me','gemini-4-hydrogen','HIGH','high',auth.uid(),'{"bad":"gpt-6.2-sol"}'::jsonb); RAISE EXCEPTION 'Invalid feature saved';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.get_provider_preferences(auth.uid()) <> '{}'::jsonb THEN RAISE EXCEPTION 'Fresh model routing must use catalog defaults'; END IF;
 PERFORM public.save_provider_preference(auth.uid(),'seedance-2.5','off');
 PERFORM public.save_provider_preference(auth.uid(),'seedance-2.5','fal',true);
 PERFORM public.save_provider_preference(auth.uid(),'minimax-h3','evolink');
 IF public.get_provider_preferences() <> '{"seedance-2.5":"off","minimax-h3":"evolink"}'::jsonb THEN RAISE EXCEPTION 'Route migration overwrote a newer preference'; END IF;
 IF (public.get_provider_preferences(auth.uid(),true)->>'canManage')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'Member offered admin policy controls'; END IF;
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'minimax-h3','off'); RAISE EXCEPTION 'Member edited workspace routing';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE private.model_provider_preferences SET provider = 'off' WHERE user_id IS NULL; RAISE EXCEPTION 'Member had direct workspace policy write access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.save_provider_preference(auth.uid(),'magi-2','fal'); RAISE EXCEPTION 'Foreign provider saved';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.save_provider_preference(auth.uid(),'happy-wan','fal');
 PERFORM public.save_provider_preference(auth.uid(),'happy-wan','auto');
 PERFORM public.save_provider_preference(auth.uid(),'happy-wan','off');
 BEGIN
  PERFORM public.save_provider_preference(auth.uid(),'happy-wan','evolink'); RAISE EXCEPTION 'Foreign provider saved for Happy Wan';
 EXCEPTION WHEN check_violation THEN NULL; END;
 FOREACH route IN ARRAY ARRAY['fal','off','auto'] LOOP
  PERFORM public.save_provider_preference(auth.uid(),'muse-video-2',route);
  IF public.get_provider_preferences()->>'muse-video-2' IS DISTINCT FROM route THEN RAISE EXCEPTION 'Muse Video 2 route % not saved',route; END IF;
 END LOOP;
 BEGIN
  PERFORM public.save_provider_preference(auth.uid(),'muse-video-2','evolink'); RAISE EXCEPTION 'Foreign provider saved for Muse Video 2';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'muse-video-2','off'); RAISE EXCEPTION 'Member edited Muse Video 2 workspace policy';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.save_provider_preference(auth.uid(),'gemini-nano-banana-3','fal');
 PERFORM public.save_provider_preference(auth.uid(),'gemini-nano-banana-3','auto');
 PERFORM public.save_provider_preference(auth.uid(),'gemini-nano-banana-3','off');
 BEGIN
  PERFORM public.save_provider_preference(auth.uid(),'gemini-nano-banana-3','gemini'); RAISE EXCEPTION 'Foreign provider saved for Nano Banana 3';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_provider_preference(auth.uid(),'gpt-image-2.5-sunburst','openai'); RAISE EXCEPTION 'Retired model route saved';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_provider_preference(auth.uid(),'seedance-2.0','fal'); RAISE EXCEPTION 'Retired video model route saved';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_provider_preference('00000000-0000-4000-8000-000000000001','seedance-2.5','fal'); RAISE EXCEPTION 'Cross-account route changed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.profiles SET role='admin' WHERE id=auth.uid();RAISE EXCEPTION 'Member could alter roles';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  INSERT INTO public.generations(id,user_id,created_at) VALUES('foreign','00000000-0000-4000-8000-000000000001',3);RAISE EXCEPTION 'Cross-owner write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN
 IF public.get_provider_preferences() <> '{}'::jsonb THEN RAISE EXCEPTION 'Model settings leaked across accounts'; END IF;
 IF (public.get_provider_preferences(auth.uid(),true)->>'canManage')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Missing admin policy controls'; END IF;
 PERFORM public.save_workspace_provider_policy(auth.uid(),'minimax-h3','fal');
 PERFORM public.save_workspace_provider_policy(auth.uid(),'seedance-2.5','fal');
 PERFORM public.save_workspace_provider_policy(auth.uid(),'magi-2','off');
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'magi-2','fal'); RAISE EXCEPTION 'Workspace pinned an unsupported provider';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.save_workspace_provider_policy(auth.uid(),'happy-wan','fal');
 PERFORM public.save_workspace_provider_policy(auth.uid(),'happy-wan','off');
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'happy-wan','evolink'); RAISE EXCEPTION 'Workspace pinned unsupported provider for Happy Wan';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'happy-wan','auto'); RAISE EXCEPTION 'Auto accepted as Happy Wan workspace policy';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.save_workspace_provider_policy(auth.uid(),'happy-wan',NULL);
 PERFORM public.save_workspace_provider_policy(auth.uid(),'muse-video-2','fal');
 IF public.get_provider_preferences()->>'muse-video-2' IS DISTINCT FROM 'fal' THEN RAISE EXCEPTION 'Muse Video 2 workspace pin not applied'; END IF;
 PERFORM public.save_workspace_provider_policy(auth.uid(),'muse-video-2','off');
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'muse-video-2','openrouter'); RAISE EXCEPTION 'Workspace pinned unsupported provider for Muse Video 2';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'muse-video-2','auto'); RAISE EXCEPTION 'Auto accepted as Muse Video 2 workspace policy';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'minimax-h3','auto'); RAISE EXCEPTION 'Auto accepted as a pinned workspace policy';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_workspace_provider_policy('00000000-0000-4000-8000-000000000002','minimax-h3',NULL); RAISE EXCEPTION 'Stale admin session cleared policy';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ DECLARE snapshot jsonb; BEGIN
 PERFORM public.save_provider_preference(auth.uid(),'magi-2','evolink');
 snapshot := public.get_provider_preferences(auth.uid(),true);
 IF snapshot->'preferences' IS DISTINCT FROM '{"minimax-h3":"fal","seedance-2.5":"off","magi-2":"off","happy-wan":"off","muse-video-2":"off","gemini-nano-banana-3":"off"}'::jsonb
    OR snapshot->'personal'->>'muse-video-2' IS DISTINCT FROM 'auto'
    OR snapshot->'policy'->>'muse-video-2' IS DISTINCT FROM 'off'
    OR snapshot->'personal'->>'minimax-h3' IS DISTINCT FROM 'evolink'
    OR snapshot->'policy'->>'seedance-2.5' IS DISTINCT FROM 'fal'
    OR public.get_provider_preferences() IS DISTINCT FROM snapshot->'preferences' THEN RAISE EXCEPTION 'Effective workspace policy is inconsistent'; END IF;
 BEGIN
  PERFORM public.save_workspace_provider_policy(auth.uid(),'magi-2',NULL); RAISE EXCEPTION 'Member cleared workspace policy';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT public.save_workspace_provider_policy(auth.uid(),'minimax-h3',NULL);
SELECT public.save_workspace_provider_policy(auth.uid(),'magi-2',NULL);
SELECT public.save_workspace_provider_policy(auth.uid(),'muse-video-2',NULL);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ BEGIN
 IF public.get_provider_preferences() IS DISTINCT FROM '{"minimax-h3":"evolink","magi-2":"evolink","seedance-2.5":"off","happy-wan":"off","muse-video-2":"auto","gemini-nano-banana-3":"off"}'::jsonb THEN RAISE EXCEPTION 'Clearing workspace policy did not restore personal choices'; END IF;
END $$;

-- Exercise explicit Astra choices without changing the rest of the fresh-install fixtures.
BEGIN;
SAVEPOINT astra_preferences;
DO $$
DECLARE
  features jsonb := '{"enhance":"gpt-6.3-astra","brainstorm":"gpt-6.3-astra","video_enhance":"gemini-4-neon","variation":"gpt-6.2-sol"}';
  prefs jsonb;
  routes jsonb;
  route text;
BEGIN
  PERFORM public.save_text_model_preferences('me','claude-opus-5.5','MEDIUM','medium',auth.uid(),features);
  PERFORM public.save_text_model_preferences('me','gpt-6.3-astra','MEDIUM','high',auth.uid());
  BEGIN
    PERFORM public.save_text_model_preferences('me','openai/gpt-6.3-astra','MEDIUM','high',auth.uid());
    RAISE EXCEPTION 'Provider-qualified text model saved';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.save_text_model_preferences('me','gpt-6.3-astra','MEDIUM','high',auth.uid(),'{"enhance":"openai/gpt-6.3-astra"}');
    RAISE EXCEPTION 'Provider-qualified feature model saved';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.save_text_model_preferences('all','gpt-6.3-astra','MEDIUM','high',auth.uid(),features);
    RAISE EXCEPTION 'Member edited workspace text defaults';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  prefs := public.get_text_model_preferences();
  IF prefs->>'source' IS DISTINCT FROM 'personal' OR prefs->>'model' IS DISTINCT FROM 'gpt-6.3-astra'
    OR prefs->>'reasoningEffort' IS DISTINCT FROM 'high' OR prefs->'featureModels' IS DISTINCT FROM features THEN
    RAISE EXCEPTION 'Saving Astra did not preserve personal feature choices';
  END IF;

  PERFORM public.save_provider_preference(auth.uid(),'gpt-6.2-sol','evolink');
  routes := public.get_provider_preferences();
  FOREACH route IN ARRAY ARRAY['auto','off','fal','evolink','openrouter','openai'] LOOP
    PERFORM public.save_provider_preference(auth.uid(),'gpt-6.3-astra',route);
    IF public.get_provider_preferences() IS DISTINCT FROM (routes || jsonb_build_object('gpt-6.3-astra',route)) THEN
      RAISE EXCEPTION 'Astra route % not saved independently',route;
    END IF;
  END LOOP;
  BEGIN
    PERFORM public.save_provider_preference(auth.uid(),'gpt-6.3-astra','gemini');
    RAISE EXCEPTION 'Unsupported Astra provider saved';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
  PERFORM public.save_text_model_preferences('all','gpt-6.3-astra','MEDIUM','medium',auth.uid(),'{"brainstorm":"gpt-6.3-astra","variation":"gpt-6.2-sol"}');
  PERFORM public.save_workspace_provider_policy(auth.uid(),'gpt-6.3-astra','fal');
  BEGIN
    PERFORM public.save_workspace_provider_policy(auth.uid(),'gpt-6.3-astra','anthropic');
    RAISE EXCEPTION 'Workspace pinned an unsupported Astra provider';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.save_workspace_provider_policy(auth.uid(),'gpt-6.3-astra','auto');
    RAISE EXCEPTION 'Workspace pinned Astra to auto';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
DO $$ DECLARE prefs jsonb; snapshot jsonb; BEGIN
  prefs := public.get_text_model_preferences();
  IF prefs->>'source' IS DISTINCT FROM 'all' OR prefs->>'model' IS DISTINCT FROM 'gpt-6.3-astra'
    OR prefs->>'reasoningEffort' IS DISTINCT FROM 'medium'
    OR prefs->'featureModels' IS DISTINCT FROM '{"brainstorm":"gpt-6.3-astra","variation":"gpt-6.2-sol"}'::jsonb THEN
    RAISE EXCEPTION 'Workspace Astra settings did not supersede the previous personal revision';
  END IF;
  snapshot := public.get_provider_preferences(auth.uid(),true);
  IF snapshot->'policy'->>'gpt-6.3-astra' IS DISTINCT FROM 'fal'
    OR snapshot->'preferences'->>'gpt-6.3-astra' IS DISTINCT FROM 'fal'
    OR snapshot->'personal'->>'gpt-6.3-astra' IS DISTINCT FROM 'openai'
    OR snapshot->'preferences'->>'gpt-6.2-sol' IS DISTINCT FROM 'evolink' THEN
    RAISE EXCEPTION 'Workspace Astra routing changed personal or Sol routes';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT astra_preferences;
COMMIT;

SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
SELECT set_config('request.jwt.claims','{"email":"outsider@example.invalid"}',false);
DO $$ BEGIN
 IF public.is_authorized() OR public.is_admin() THEN RAISE EXCEPTION 'Uninvited user authorized';END IF;
 IF EXISTS(SELECT FROM public.generations) THEN RAISE EXCEPTION 'Uninvited gallery access';END IF;
 BEGIN
  PERFORM public.get_provider_preferences(); RAISE EXCEPTION 'Uninvited preference access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Unbilled image jobs: a lost lease is retried with a bound, and a 429 whose
-- deferral was lost is requeued. Any other dispatched job is only observed.
INSERT INTO auth.sessions(id,user_id) VALUES('00000000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-000000000002');
DO $$ DECLARE member uuid:='00000000-0000-4000-8000-000000000002'; session uuid:='00000000-0000-4000-8000-0000000000a2';
 payload jsonb:='{"displayPrompt":"Synthetic","aspectRatio":"1:1","resolution":"1K","model":"gpt-image-2.6-sunburst"}'; c jsonb; token uuid; attempt integer; j private.image_jobs;
BEGIN
 BEGIN
  PERFORM public.enqueue_image_job(member,session,'retired-job',payload||'{"model":"gpt-image-2.5-sunburst"}','{}');
  RAISE EXCEPTION 'Retired image model accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.enqueue_image_job(member,session,'slow-job',payload,'{}');
 FOR attempt IN 1..5 LOOP
  token:=gen_random_uuid();c:=public.claim_image_job('slow-job',member,token);
  IF c->>'action'<>'prepare' THEN RAISE EXCEPTION 'Lost lease was not reclaimed: %',c;END IF;
  UPDATE private.image_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id='slow-job';
  IF public.dispatch_image_job('slow-job',token,'{}') THEN RAISE EXCEPTION 'Expired lease dispatched';END IF;
 END LOOP;
 IF (SELECT prepare_attempts FROM private.image_jobs WHERE id='slow-job')<>5 THEN RAISE EXCEPTION 'Preparation attempts were not counted';END IF;
 IF public.claim_image_job('slow-job',member,gen_random_uuid())->>'action'<>'stop' THEN RAISE EXCEPTION 'Preparation retries are unbounded';END IF;
 IF (SELECT state FROM private.image_jobs WHERE id='slow-job')<>'failed' OR (SELECT status FROM public.generations WHERE id='slow-job')<>'failed'
  THEN RAISE EXCEPTION 'Bounded preparation did not fail the job';END IF;
 IF EXISTS(SELECT FROM private.openai_requests WHERE generation_id='slow-job' AND outcome<>'rejected') THEN RAISE EXCEPTION 'Unsent preparation kept an open audit';END IF;

 PERFORM public.enqueue_image_job(member,session,'refused-job',payload,'{}');
 token:=gen_random_uuid();c:=public.claim_image_job('refused-job',member,token);
 UPDATE private.image_jobs SET prepare_attempts=4 WHERE id='refused-job';
 IF NOT public.dispatch_image_job('refused-job',token,'{}') THEN RAISE EXCEPTION 'Valid lease was refused';END IF;
 IF (SELECT prepare_attempts FROM private.image_jobs WHERE id='refused-job')<>0 THEN RAISE EXCEPTION 'Dispatch did not reset preparation attempts';END IF;
 PERFORM public.finish_openai_request((c->>'audit')::uuid,'rejected',NULL,429);
 c:=public.claim_image_job('refused-job',member,gen_random_uuid());
 SELECT * INTO j FROM private.image_jobs WHERE id='refused-job';
 IF c->>'action'<>'wait' OR j.state<>'queued' OR j.dispatched_at IS NOT NULL OR j.claim_token IS NOT NULL OR j.audit_id IS NOT NULL
  OR (SELECT status FROM public.generations WHERE id='refused-job')<>'pending' THEN RAISE EXCEPTION 'Refused dispatch was not requeued: %',c;END IF;
 UPDATE private.image_jobs SET not_before=clock_timestamp() WHERE id='refused-job';
 IF public.claim_image_job('refused-job',member,gen_random_uuid())->>'action'<>'prepare' THEN RAISE EXCEPTION 'Requeued job could not be prepared';END IF;

 PERFORM public.enqueue_image_job(member,session,'billed-job',payload,'{}');
 token:=gen_random_uuid();c:=public.claim_image_job('billed-job',member,token);
 PERFORM public.dispatch_image_job('billed-job',token,'{}');
 PERFORM public.finish_openai_request((c->>'audit')::uuid,'failed',NULL,429);
 IF public.claim_image_job('billed-job',member,gen_random_uuid())->>'action'<>'observe' THEN RAISE EXCEPTION 'A possibly billed dispatch was requeued';END IF;
 PERFORM public.enqueue_image_job(member,session,'sent-job',payload,'{}');
 token:=gen_random_uuid();PERFORM public.claim_image_job('sent-job',member,token);
 PERFORM public.dispatch_image_job('sent-job',token,'{}');
 IF public.claim_image_job('sent-job',member,gen_random_uuid())->>'action'<>'observe' THEN RAISE EXCEPTION 'An accepted dispatch was requeued';END IF;
END $$;
-- Public share capabilities may sign the primary Seedream raster and nothing else in its archive.
INSERT INTO public.folders(id,user_id,name,created_at)
  VALUES('test-share','00000000-0000-4000-8000-000000000002','Shared outputs',1);
SET ROLE service_role;
DO $$
DECLARE
  member uuid := '00000000-0000-4000-8000-000000000002';
  other_user uuid := '00000000-0000-4000-8000-000000000001';
  token_hash text := repeat('a', 64);
  legacy_hash text := repeat('b', 64);
  task text;
  prefix text;
  primary_path text;
  ext text;
  result jsonb;
BEGIN
  IF has_function_privilege('anon','public.resolve_folder_share(text,integer,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.resolve_folder_share(text,integer,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.resolve_folder_share(text,integer,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Only the service route may resolve share capabilities';
  END IF;
  IF NOT EXISTS(SELECT id FROM public.folders WHERE id='test-share' AND user_id=member) THEN
    RAISE EXCEPTION 'Sharing could not verify folder ownership';
  END IF;
  INSERT INTO public.folder_shares(folder_id,user_id,token_hash,legacy_token_hash,expires_at)
    VALUES('test-share',member,token_hash,legacy_hash,now()+interval '1 day');
  INSERT INTO storage.objects(bucket_id,name,owner_id,metadata) VALUES
    ('media','test-reference.png',member::text,'{"mimetype":"image/png"}'),
    ('media','old-output.png',member::text,'{"mimetype":"image/png"}');
  INSERT INTO public.generations(id,user_id,folder_id,storage_path,created_at)
    VALUES('legacy-share-output',member,'test-share','old-output.png',1);
  FOREACH ext IN ARRAY ARRAY['png','jpg'] LOOP
    task := 'synthetic-fal-task/' || ext;
    prefix := member::text || '/seedream/' || encode(sha256(convert_to(task,'UTF8')),'hex') || '/';
    primary_path := prefix || '0.' || ext;
    INSERT INTO public.provider_tasks(provider,task_id,user_id) VALUES('fal',task,member);
    INSERT INTO storage.objects(bucket_id,name,metadata) VALUES
      ('media',primary_path,jsonb_build_object('mimetype',CASE ext WHEN 'png' THEN 'image/png' ELSE 'image/jpeg' END)),
      ('media',prefix || '1.png','{"mimetype":"image/png"}');
    INSERT INTO public.generations(id,user_id,task_id,image_model,folder_id,created_at,storage_path,thumbnail_path,metadata,reference_images)
      VALUES('share-' || ext,member,task,'seedream-5.5','test-share',2,primary_path,'test-reference.png',
        '{"seedreamResult":{"layers":[{"description":"private-layer"}]}}','[{"url":"test-reference.png"}]');
    result := public.resolve_folder_share(legacy_hash,0,'share-' || ext);
    IF result->'images' IS DISTINCT FROM jsonb_build_array(jsonb_build_object(
      'id','share-' || ext,'storagePath',primary_path,'thumbnailPath',NULL)) THEN
      RAISE EXCEPTION 'Share must project only the archived primary (including for legacy tokens): %', result;
    END IF;
    UPDATE public.generations SET storage_path = prefix || '1.png' WHERE id = 'share-' || ext;
    IF public.resolve_folder_share(token_hash,0,'share-' || ext)->'images' IS DISTINCT FROM '[]'::jsonb THEN
      RAISE EXCEPTION 'Non-primary archive output was shareable';
    END IF;
    UPDATE public.generations SET storage_path = primary_path WHERE id = 'share-' || ext;
  END LOOP;
  result := public.resolve_folder_share(token_hash);
  IF jsonb_array_length(result->'images') IS DISTINCT FROM 3 OR result::text LIKE '%test-reference%' OR result::text LIKE '%private-layer%' THEN
    RAISE EXCEPTION 'Folder listing lost a legacy output or exposed private details';
  END IF;
  -- Using another registered task, even one owned by the same member, cannot authorize this path.
  UPDATE public.generations SET task_id = 'synthetic-fal-task/png' WHERE id = 'share-jpg';
  IF public.resolve_folder_share(token_hash,0,'share-jpg')->'images' IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Folder share did not bind the exact task';
  END IF;
  UPDATE public.provider_tasks SET user_id = other_user WHERE provider = 'fal' AND task_id = 'synthetic-fal-task/png';
  IF public.resolve_folder_share(token_hash,0,'share-png')->'images' IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Folder share did not bind the task owner';
  END IF;
  -- Nano Banana 3 primary raster resolves while extra outputs/descriptions stay private.
  task := 'synthetic-nb3-task/webp';
  prefix := member::text || '/nano-banana-3/' || encode(sha256(convert_to(task,'UTF8')),'hex') || '/';
  primary_path := prefix || '0.webp';
  INSERT INTO public.provider_tasks(provider,task_id,user_id) VALUES('fal',task,member);
  INSERT INTO storage.objects(bucket_id,name,metadata) VALUES
    ('media',primary_path,'{"mimetype":"image/webp"}'),
    ('media',prefix || 'vector.svg','{"mimetype":"image/svg+xml"}');
  INSERT INTO public.generations(id,user_id,task_id,image_model,folder_id,created_at,storage_path,thumbnail_path,metadata)
    VALUES('share-nb3',member,task,'gemini-nano-banana-3','test-share',3,primary_path,'test-reference.png',
      '{"nanoBanana3Result":{"mode":"generate","description":"private-desc"}}');
  IF public.resolve_folder_share(token_hash,0,'share-nb3')->'images' IS DISTINCT FROM jsonb_build_array(jsonb_build_object(
    'id','share-nb3','storagePath',primary_path,'thumbnailPath',NULL)) THEN
    RAISE EXCEPTION 'Nano Banana 3 share did not resolve primary webp';
  END IF;
  UPDATE public.folder_shares SET expires_at = now() - interval '1 second' WHERE folder_id = 'test-share';
  IF public.resolve_folder_share(token_hash) IS NOT NULL OR public.resolve_folder_share(legacy_hash) IS NOT NULL THEN
    RAISE EXCEPTION 'Expired share resolved';
  END IF;
END $$;

-- The worker can record usage and reconcile its cost, without opening the
-- gallery, folder lookup, usage records or queue RPCs to anonymous callers.
DO $$ DECLARE member uuid:='00000000-0000-4000-8000-000000000002'; receipt uuid; BEGIN
 IF has_any_column_privilege('anon','public.generations','SELECT,INSERT,UPDATE')
    OR has_any_column_privilege('anon','public.folders','SELECT,INSERT,UPDATE')
    OR has_any_column_privilege('anon','public.usage_logs','SELECT,INSERT,UPDATE')
    OR has_function_privilege('anon','public.claim_image_job(text,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.claim_image_job(text,uuid,uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Worker privileges leaked to clients';
 END IF;
 INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost)
   VALUES(member,'generate','synthetic',1,NULL) RETURNING id INTO receipt;
 UPDATE public.usage_logs SET estimated_cost=4 WHERE id=receipt AND user_id=member AND action='generate';
 IF NOT FOUND THEN RAISE EXCEPTION 'Worker could not reconcile usage'; END IF;
END $$;
RESET ROLE;

-- Spending limits: a workspace default limits members, not admins; account
-- limits and exemptions override it; only admins change or read other accounts.
INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost,created_at) VALUES
 ('00000000-0000-4000-8000-000000000002','generate','synthetic',1,-100,now()),
 ('00000000-0000-4000-8000-000000000002','generate','synthetic',1,50,date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'-interval '1 second');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SELECT set_config('request.jwt.claims','{"email":"member@example.invalid"}',false);
DO $$ DECLARE s jsonb; BEGIN
 s:=public.get_spending_status();
 IF (s->>'spentUsd')::numeric<>4 OR s->>'limitUsd' IS NOT NULL OR (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Unlimited member status is incorrect: %',s;END IF;
 BEGIN PERFORM public.set_spending_limit('workspace',NULL,'limit',1);RAISE EXCEPTION 'Member changed the workspace limit';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.get_spending_status('00000000-0000-4000-8000-000000000001');RAISE EXCEPTION 'Member read another account';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.get_workspace_spending();RAISE EXCEPTION 'Member listed workspace spending';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM * FROM public.user_spending_limits;RAISE EXCEPTION 'Member read limit rows';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('request.jwt.claims','{"email":"owner@example.invalid"}',false);
DO $$ DECLARE member uuid:='00000000-0000-4000-8000-000000000002'; s jsonb; BEGIN
 s:=public.set_spending_limit('workspace',NULL,'limit',4);
 IF s->>'source'<>'admin' OR s->>'limitUsd' IS NOT NULL THEN RAISE EXCEPTION 'Workspace default limited an admin: %',s;END IF;
 s:=public.get_spending_status(member);
 IF s->>'source'<>'workspace' OR (s->>'limitUsd')::numeric<>4 OR NOT (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Workspace default not applied: %',s;END IF;
 s:=public.set_spending_limit('account',member,'limit',10);
 IF s->>'source'<>'account' OR (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Account limit not applied: %',s;END IF;
 s:=public.set_spending_limit('account',member,'exempt',NULL);
 IF s->>'source'<>'exempt' OR s->>'limitUsd' IS NOT NULL THEN RAISE EXCEPTION 'Exemption not applied: %',s;END IF;
 s:=public.set_spending_limit('account',member,'inherit',NULL);
 IF s->>'source'<>'workspace' THEN RAISE EXCEPTION 'Inherit did not restore the default: %',s;END IF;
 BEGIN PERFORM public.set_spending_limit('account',member,'limit',-1);RAISE EXCEPTION 'Negative limit accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.set_spending_limit('workspace',NULL,'limit',NULL);RAISE EXCEPTION 'Empty workspace limit accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF jsonb_array_length(public.get_workspace_spending())<>2 OR NOT EXISTS(SELECT FROM jsonb_array_elements(public.get_workspace_spending()) e WHERE e->>'email'='member@example.invalid' AND (e->>'spentUsd')::numeric=4)
  THEN RAISE EXCEPTION 'Workspace spending list is incorrect: %',public.get_workspace_spending();END IF;
 PERFORM public.set_spending_limit('workspace',NULL,'none',NULL);
 IF (public.get_spending_status(member)->>'limitUsd') IS NOT NULL THEN RAISE EXCEPTION 'Workspace limit was not removed';END IF;
END $$;
RESET ROLE;
-- A generation whose provider returned no cost is counted toward the monthly
-- total at a conservative per-model reserve (or $1.00 fallback) while keeping
-- estimated_cost NULL in usage_logs. Last month's unknown costs do not count.
INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost,created_at) VALUES
 ('00000000-0000-4000-8000-000000000002','generate','gemini-nano-banana-2.1',1,NULL,date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'-interval '1 second');
SET ROLE authenticated;
DO $$ DECLARE member uuid:='00000000-0000-4000-8000-000000000002'; s jsonb; BEGIN
 s:=public.set_spending_limit('account',member,'limit',10);
 IF (s->>'unknownCostRequests')::int<>0 OR (s->>'spentUsd')::numeric<>4 OR (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Last month''s unknown cost counted: %',s;END IF;
END $$;
RESET ROLE;
INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost,created_at) VALUES
 ('00000000-0000-4000-8000-000000000002','generate','gemini-nano-banana-2.1',1,NULL,now()),
 ('00000000-0000-4000-8000-000000000002','generate','gpt-image-2.5-sunburst',1,NULL,now()),
 ('00000000-0000-4000-8000-000000000002','generate','seedream-5.5',2,NULL,now()),
 ('00000000-0000-4000-8000-000000000002','generate','synthetic-nan',1,'NaN',now()),
 ('00000000-0000-4000-8000-000000000002','generate','synthetic-inf',0,'Infinity',now());
SET ROLE authenticated;
DO $$ DECLARE member uuid:='00000000-0000-4000-8000-000000000002'; s jsonb; BEGIN
 -- 4.00 recorded + 0.30 (Nano Banana 2.1) + 1.00 (GPT Image 2.5) + 2*0.17 (Seedream) + 1.00 (NaN fallback) + 1.00 (Infinity fallback) = 7.64.
 s:=public.get_spending_status(member);
 IF (s->>'unknownCostRequests')::int<>5 OR (s->>'spentUsd')::numeric<>7.64 OR (s->>'blocked')::boolean
  THEN RAISE EXCEPTION 'Unknown-cost conservative reserve status is incorrect under $10 limit: %',s;END IF;
 s:=public.set_spending_limit('account',member,'limit',7.64);
 IF NOT (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Reserve total did not block at the limit: %',s;END IF;
 s:=public.set_spending_limit('account',member,'limit',8);
 IF (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Raising limit above reserve total did not unblock: %',s;END IF;
 s:=public.set_spending_limit('account',member,'exempt',NULL);
 IF (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Unknown cost blocked an exempt account: %',s;END IF;
 s:=public.set_spending_limit('account',member,'inherit',NULL);
 IF s->>'limitUsd' IS NOT NULL OR (s->>'blocked')::boolean THEN RAISE EXCEPTION 'Unknown cost blocked an account without a limit: %',s;END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.usage_logs WHERE user_id='00000000-0000-4000-8000-000000000002' AND estimated_cost IS NULL)<>4
  THEN RAISE EXCEPTION 'usage_logs.estimated_cost did not stay NULL';END IF;
END $$;

-- Durable image queue trigger and spending reserve both cover gemini-nano-banana-3.
SET ROLE service_role;
DO $$
DECLARE
  member uuid := '00000000-0000-4000-8000-000000000002';
  session uuid := '00000000-0000-4000-8000-0000000000a2';
  payload jsonb := '{"model":"gemini-nano-banana-3","provider":"fal","prompt":"Train","displayPrompt":"Train","aspectRatio":"1:1","resolution":"1K"}';
  result jsonb;
BEGIN
  result := public.enqueue_image_job(member,session,'nb3-queue-test',payload,'{"generationProvider":"fal"}');
  IF result->'created' IS DISTINCT FROM 'true'::jsonb OR NOT EXISTS(
    SELECT FROM public.generations WHERE id='nb3-queue-test' AND user_id=member AND prompt='Train'
      AND image_model='gemini-nano-banana-3' AND status='pending'
  ) THEN RAISE EXCEPTION 'Nano Banana 3 job was not created: %',result; END IF;
  BEGIN
    PERFORM public.enqueue_image_job(member,session,'bad-queue-test',payload||'{"model":"unknown-model"}','{}');
    RAISE EXCEPTION 'Invalid model queued into private.image_jobs';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM<>'Unsupported image model' THEN RAISE; END IF;
  END;
  INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost,created_at)
    VALUES(member,'generate','gemini-nano-banana-3',1,NULL,now());
END $$;
RESET ROLE;
SET ROLE authenticated;
DO $$ DECLARE s jsonb; BEGIN
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  PERFORM set_config('request.jwt.claims','{"email":"owner@example.invalid"}',true);
  s := public.get_spending_status('00000000-0000-4000-8000-000000000002');
  IF (s->>'spentUsd')::numeric IS DISTINCT FROM 8.14 OR (s->>'unknownCostRequests')::integer IS DISTINCT FROM 6 THEN
    RAISE EXCEPTION 'Nano Banana 3 conservative reserve ($0.50) did not apply: %', s;
  END IF;
END $$;
RESET ROLE;

-- Exercise the actual worker boundary with a clean per-owner slot count.
INSERT INTO auth.sessions(id,user_id) VALUES('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000001');

-- Reproduce a legacy gallery only inside this savepoint. Roll back both the
-- nullable columns and every job, audit and cooldown before the fresh tests.
BEGIN;
SAVEPOINT legacy_gallery;
ALTER TABLE public.generations ALTER COLUMN metadata DROP NOT NULL, ALTER COLUMN status DROP NOT NULL;
DO $$
DECLARE
  actor uuid := '00000000-0000-4000-8000-000000000001';
  session uuid := '00000000-0000-4000-8000-0000000000a1';
  payload jsonb := '{"model":"gpt-image-2.6-sunburst","provider":"openai","prompt":"Cloud","displayPrompt":"Cloud","aspectRatio":"1:1","resolution":"1K"}';
  token uuid := gen_random_uuid();
  preparing_token uuid := gen_random_uuid();
  job_id text;
  result jsonb;
BEGIN
  FOREACH job_id IN ARRAY ARRAY['legacy-recovery','legacy-refusal','legacy-wait','legacy-preparing','legacy-ended','legacy-exhausted'] LOOP
    PERFORM public.enqueue_image_job(actor,session,job_id,payload,'{}');
    UPDATE public.generations SET status=NULL,metadata=NULL WHERE id=job_id AND user_id=actor;
  END LOOP;

  result := public.claim_image_job('legacy-recovery',actor,token);
  IF public.dispatch_image_job('legacy-recovery',token,'{"generationProvider":"openai"}') IS NOT TRUE THEN
    RAISE EXCEPTION 'Legacy job could not dispatch: %',result;
  END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-recovery' AND status='processing'
      AND metadata @> '{"generationProvider":"openai","imageStage":"generating"}') THEN
    RAISE EXCEPTION 'NULL gallery metadata swallowed dispatch details';
  END IF;
  PERFORM public.finish_openai_request((result->>'audit')::uuid,'rejected',NULL,429);
  UPDATE public.generations SET status=NULL,metadata='{"keep":true,"error":"stale"}' WHERE id='legacy-recovery';
  result := public.claim_image_job('legacy-recovery',actor,gen_random_uuid());
  IF result->>'action' IS DISTINCT FROM 'wait' OR NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-recovery'
      AND status='pending' AND metadata @> '{"keep":true,"imageStage":"queued","imageQueueWaitReason":"rate"}'
      AND metadata ? 'imageRateLimitRetryAt' AND NOT metadata ? 'error') THEN
    RAISE EXCEPTION 'Lost refusal did not restore the legacy queued row: %',result;
  END IF;

  token := gen_random_uuid();
  PERFORM public.claim_image_job('legacy-ended',actor,token);
  UPDATE public.generations SET status='completed',metadata='{"keep":true}' WHERE id='legacy-ended';
  IF public.dispatch_image_job('legacy-ended',token,NULL) IS NOT FALSE THEN RAISE EXCEPTION 'Completed image dispatched'; END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-ended' AND status='completed' AND metadata='{"keep":true}'::jsonb) THEN
    RAISE EXCEPTION 'Dispatch changed a completed image';
  END IF;
  DELETE FROM public.generations WHERE id='legacy-ended';
  IF public.dispatch_image_job('legacy-ended',token,NULL) IS NOT FALSE THEN RAISE EXCEPTION 'Deleted image dispatched'; END IF;
  IF NOT EXISTS(SELECT FROM private.image_jobs WHERE id='legacy-ended' AND state='preparing' AND dispatched_at IS NULL) THEN
    RAISE EXCEPTION 'A missing processing update committed a dispatch';
  END IF;
  UPDATE private.image_jobs SET prepare_attempts=5 WHERE id='legacy-exhausted';
  result := public.claim_image_job('legacy-exhausted',actor,gen_random_uuid());
  IF result->>'action' IS DISTINCT FROM 'stop' OR NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-exhausted'
      AND status='failed' AND metadata ? 'error') THEN RAISE EXCEPTION 'Legacy preparation failure was not saved'; END IF;

  PERFORM public.claim_image_job('legacy-preparing',actor,preparing_token);
  token := gen_random_uuid();
  PERFORM public.claim_image_job('legacy-refusal',actor,token);
  UPDATE public.generations SET metadata='{"keep":true,"imageQueueWaitReason":"rate","imageRateLimitRetryAt":1}' WHERE id='legacy-refusal';
  IF public.dispatch_image_job('legacy-refusal',token,NULL) IS NOT TRUE THEN RAISE EXCEPTION 'NULL dispatch argument refused'; END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-refusal' AND status='processing'
      AND metadata='{"keep":true,"imageStage":"generating"}'::jsonb) THEN
    RAISE EXCEPTION 'NULL dispatch argument lost metadata or kept stale wait details';
  END IF;
  UPDATE public.generations SET status=NULL,metadata=NULL WHERE id='legacy-refusal';
  IF public.defer_refused_image_job('legacy-refusal',token,3600,NULL,'quota') IS NOT TRUE THEN RAISE EXCEPTION 'Legacy refusal failed'; END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-refusal' AND status='pending'
      AND metadata @> '{"imageStage":"queued","imageQueueWaitReason":"quota"}' AND metadata ? 'imageRateLimitRetryAt')
    OR NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-wait' AND status='pending' AND metadata->>'imageQueueWaitReason'='quota') THEN
    RAISE EXCEPTION 'Refusal did not reach legacy gallery rows';
  END IF;

  UPDATE public.generations SET status=NULL,metadata=NULL WHERE id='legacy-wait';
  result := public.claim_image_job('legacy-wait',actor,gen_random_uuid());
  IF result->>'action' IS DISTINCT FROM 'wait' OR NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-wait'
      AND status='pending' AND metadata->>'imageQueueWaitReason'='quota') THEN
    RAISE EXCEPTION 'Claim did not restore the legacy cooldown: %',result;
  END IF;
  IF public.dispatch_image_job('legacy-preparing',preparing_token,NULL) IS NOT FALSE THEN
    RAISE EXCEPTION 'NULL dispatch argument bypassed the pinned route cooldown';
  END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='legacy-preparing' AND status='pending'
      AND metadata->>'imageQueueWaitReason'='quota' AND metadata ? 'imageRateLimitRetryAt')
    OR NOT EXISTS(SELECT FROM private.image_jobs WHERE id='legacy-preparing' AND state='queued' AND claim_token IS NULL) THEN
    RAISE EXCEPTION 'Mid-preparation cooldown lost the legacy retry';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT legacy_gallery;
COMMIT;

SET ROLE service_role;
DO $$
DECLARE
  actor uuid := '00000000-0000-4000-8000-000000000001';
  session uuid := '00000000-0000-4000-8000-0000000000a1';
  payload jsonb := '{"model":"gpt-image-2.6-sunburst","provider":"openai","prompt":"Cloud","displayPrompt":"Cloud","aspectRatio":"1:1","resolution":"1K"}';
  token uuid := gen_random_uuid();
  fal_token uuid := gen_random_uuid();
  result jsonb;
  sweep jsonb;
BEGIN
  PERFORM public.enqueue_image_job(actor,session,'quota-source',payload,'{}');
  result := public.claim_image_job('quota-source',actor,token);
  IF result->>'action' IS DISTINCT FROM 'prepare' OR NOT public.dispatch_image_job('quota-source',token,'{"generationProvider":"openai"}') THEN
    RAISE EXCEPTION 'Could not dispatch quota fixture: %',result;
  END IF;
  FOR i IN 1..24 LOOP
    PERFORM public.enqueue_image_job(actor,session,'paused-'||i,payload,'{}');
  END LOOP;
  -- The same model can use another account. Gallery metadata is editable;
  -- routing comes from the server-owned payload, not the gallery row.
  PERFORM public.enqueue_image_job(actor,session,'fal-ready',payload||'{"provider":"fal"}','{"generationProvider":"openai","keep":true}');
  PERFORM public.enqueue_image_job(actor,session,'auto-fal',payload-'provider','{}');
  PERFORM public.enqueue_image_job(actor,session,'auto-openai',payload-'provider','{}');
  IF public.claim_image_job('fal-ready',actor,fal_token)->>'action' IS DISTINCT FROM 'wait' THEN
    RAISE EXCEPTION 'Eligible jobs ahead did not reserve their slots';
  END IF;
  IF NOT public.defer_refused_image_job('quota-source',token,3600,'quota-request','quota') THEN
    RAISE EXCEPTION 'Actual quota deferral failed';
  END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='quota-source' AND status='pending'
      AND metadata->>'imageQueueWaitReason'='quota' AND metadata ? 'imageRateLimitRetryAt')
    OR (SELECT metadata->>'imageQueueWaitReason' FROM public.generations WHERE id='paused-1') IS DISTINCT FROM 'quota'
    OR EXISTS(SELECT FROM public.generations WHERE id IN ('fal-ready','auto-fal','auto-openai')
      AND (metadata ? 'imageQueueWaitReason' OR metadata ? 'imageRateLimitRetryAt')) THEN
    RAISE EXCEPTION 'Quota metadata missing or applied to another route';
  END IF;
  result := public.claim_image_job('paused-1',actor,gen_random_uuid());
  IF result->>'action' IS DISTINCT FROM 'wait' OR coalesce((result->>'retryAfter')::integer,0)<=30 THEN
    RAISE EXCEPTION 'Direct OpenAI job bypassed its cooldown: %',result;
  END IF;
  sweep := public.image_job_outbox(5);
  IF NOT sweep @> '[{"id":"fal-ready"}]' OR sweep @> '[{"id":"paused-1"}]' THEN
    RAISE EXCEPTION 'Paused jobs consumed the outbox page: %',sweep;
  END IF;
  result := public.claim_image_job('fal-ready',actor,fal_token);
  IF result->>'action' IS DISTINCT FROM 'prepare' OR result->'payload'->>'provider' IS DISTINCT FROM 'fal'
    OR public.claim_image_job('fal-ready',actor,gen_random_uuid())->>'action' IS DISTINCT FROM 'wait' THEN
    RAISE EXCEPTION 'Paused jobs blocked fal or a live lease was replaced: %',result;
  END IF;
  token := gen_random_uuid();
  result := public.claim_image_job('auto-fal',actor,token);
  IF result->>'action' IS DISTINCT FROM 'prepare' OR NOT public.dispatch_image_job('auto-fal',token,'{"generationProvider":"fal"}') THEN
    RAISE EXCEPTION 'An unpinned legacy job could not use fal: %',result;
  END IF;
  token := gen_random_uuid();
  result := public.claim_image_job('auto-openai',actor,token);
  IF result->>'action' IS DISTINCT FROM 'prepare' OR public.dispatch_image_job('auto-openai',token,'{"generationProvider":"openai"}') THEN
    RAISE EXCEPTION 'Legacy Auto did not check the resolved provider before dispatch: %',result;
  END IF;
  result := public.claim_image_job('auto-openai',actor,gen_random_uuid());
  IF result->>'action' IS DISTINCT FROM 'wait' OR coalesce((result->>'retryAfter')::integer,0)<=30 THEN
    RAISE EXCEPTION 'Per-job retry date was lost: %',result;
  END IF;

  -- One live preparation and one dispatch leave 22 positions. Neither the
  -- paused OpenAI prefix nor the delayed Auto job should take one of them.
  FOR i IN 1..23 LOOP
    PERFORM public.enqueue_image_job(actor,session,'eligible-'||i,payload||'{"model":"gemini-3-pro-image-preview","provider":"gemini"}','{}');
  END LOOP;
  IF public.claim_image_job('eligible-23',actor,gen_random_uuid())->>'action' IS DISTINCT FROM 'wait' THEN
    RAISE EXCEPTION 'FIFO admitted a 25th job';
  END IF;
  IF public.claim_image_job('eligible-22',actor,gen_random_uuid())->>'action' IS DISTINCT FROM 'prepare' THEN
    RAISE EXCEPTION 'Delayed jobs held the last available slot';
  END IF;
  IF NOT public.dispatch_image_job('fal-ready',fal_token,'{"generationProvider":"fal"}') THEN
    RAISE EXCEPTION 'The original fal lease was lost';
  END IF;
  IF NOT EXISTS(SELECT FROM public.generations WHERE id='fal-ready' AND status='processing' AND metadata @> '{"keep":true,"generationProvider":"fal"}') THEN
    RAISE EXCEPTION 'The dispatch lost unrelated metadata';
  END IF;
END $$;
RESET ROLE;

-- Provider-neutral admission records the provider, checks the monthly budget in
-- the same transaction and exposes remaining request quota to administrators.
SET ROLE service_role;
DO $$
DECLARE
  member uuid := '00000000-0000-4000-8000-000000000002';
  session uuid := '00000000-0000-4000-8000-0000000000a2';
  admitted jsonb;
  request_id uuid := gen_random_uuid();
BEGIN
  admitted := public.start_openai_request(request_id,member,session,'image',NULL,'fal.ai');
  IF NOT (admitted->>'allowed')::boolean THEN RAISE EXCEPTION 'Provider admission failed: %',admitted; END IF;
  IF NOT EXISTS(SELECT FROM private.openai_requests WHERE id=request_id AND user_id=member AND provider='fal.ai' AND outcome='accepted') THEN
    RAISE EXCEPTION 'Admission provider was not recorded';
  END IF;
  PERFORM public.finish_openai_request(request_id,'completed',NULL,200,'OpenAI');
  IF NOT EXISTS(SELECT FROM private.openai_requests WHERE id=request_id AND outcome='completed' AND provider='fal.ai') THEN
    RAISE EXCEPTION 'Terminal result changed the recorded provider';
  END IF;
  BEGIN
    PERFORM public.start_openai_request(gen_random_uuid(),member,session,'image',NULL,'bad"provider');
    RAISE EXCEPTION 'Invalid provider accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"email":"owner@example.invalid"}',true);
DO $$
DECLARE
  s jsonb;
  member uuid := '00000000-0000-4000-8000-000000000002';
BEGIN
  s := public.get_request_admission_status(member);
  IF s->>'userId' IS DISTINCT FROM member::text OR (s->'minute'->>'limit')::int <> 60
    OR (s->'day'->>'limit')::int <> 400 OR (s->'month'->>'limit')::int <> 8000
    OR (s->'active'->>'limit')::int <> 24 OR (s->'workspace'->'month'->>'limit')::int <> 24000
    OR (s->'workspace'->'minute'->>'limit')::int <> 150 OR (s->'workspace'->'day'->>'limit')::int <> 1200
    OR (s->'workspace'->'active'->>'limit')::int <> 48 THEN
    RAISE EXCEPTION 'Admission status is incorrect: %',s;
  END IF;
  PERFORM public.set_spending_limit('account',member,'limit',0);
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$
DECLARE
  admitted jsonb;
  member uuid := '00000000-0000-4000-8000-000000000002';
  session uuid := '00000000-0000-4000-8000-0000000000a2';
BEGIN
  admitted := public.start_openai_request(gen_random_uuid(),member,session,'image',NULL,'fal.ai');
  IF (admitted->>'allowed')::boolean OR admitted->>'reason' IS DISTINCT FROM 'spending' THEN
    RAISE EXCEPTION 'Monthly spend ceiling was not enforced atomically: %',admitted;
  END IF;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
SELECT public.set_spending_limit('account','00000000-0000-4000-8000-000000000002','inherit',NULL);
RESET ROLE;
