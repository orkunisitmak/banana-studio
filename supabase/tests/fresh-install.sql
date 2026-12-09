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
DO $$ DECLARE prefs jsonb; BEGIN
 IF NOT public.is_authorized() THEN RAISE EXCEPTION 'Invited user denied';END IF;
 IF public.is_admin() THEN RAISE EXCEPTION 'Member has admin rights';END IF;
 IF (SELECT count(*) FROM public.generations)<>1 THEN RAISE EXCEPTION 'Cross-owner gallery access';END IF;
 prefs:=public.get_text_model_preferences();IF prefs->>'model'<>'claude-opus-5.5' OR prefs->>'reasoningEffort'<>'medium' OR prefs->'featureModels'<>'{}'::jsonb THEN RAISE EXCEPTION 'Default preferences are incorrect';END IF;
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
 IF snapshot->'preferences' IS DISTINCT FROM '{"minimax-h3":"fal","seedance-2.5":"off","magi-2":"off","happy-wan":"off","gemini-nano-banana-3":"off"}'::jsonb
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
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ BEGIN
 IF public.get_provider_preferences() IS DISTINCT FROM '{"minimax-h3":"evolink","magi-2":"evolink","seedance-2.5":"off","happy-wan":"off","gemini-nano-banana-3":"off"}'::jsonb THEN RAISE EXCEPTION 'Clearing workspace policy did not restore personal choices'; END IF;
END $$;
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
  INSERT INTO public.folders(id,user_id,name,created_at) VALUES('test-share',member,'Shared outputs',1);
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

-- Spending limits: a workspace default limits members, not admins; account
-- limits and exemptions override it; only admins change or read other accounts.
INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost,created_at) VALUES
 ('00000000-0000-4000-8000-000000000002','generate','synthetic',1,4,now()),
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
DO $$ DECLARE s jsonb; member uuid:='00000000-0000-4000-8000-000000000002'; BEGIN
  PERFORM public.enqueue_image_job(member, NULL, 'nb3-queue-test', '{"model":"gemini-nano-banana-3","prompt":"Train"}'::jsonb, '{"imageModel":"gemini-nano-banana-3"}'::jsonb);
  BEGIN
    PERFORM public.enqueue_image_job(member, NULL, 'bad-queue-test', '{"model":"unknown-model"}'::jsonb, '{}'::jsonb);
    RAISE EXCEPTION 'Invalid model queued into private.image_jobs';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.usage_logs(user_id,action,model,image_count,estimated_cost,created_at)
    VALUES(member,'generate','gemini-nano-banana-3',1,NULL,now());
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
  PERFORM set_config('request.jwt.claims','{"email":"owner@example.invalid"}',true);
  s := public.get_spending_status(member);
  IF (s->>'spentUsd')::numeric <> 8.14 THEN
    RAISE EXCEPTION 'Nano Banana 3 conservative reserve ($0.50) did not apply: %', s;
  END IF;
END $$;
