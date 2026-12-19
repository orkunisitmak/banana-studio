BEGIN;

-- ImagineArt is an image route for the existing catalog and the only route for
-- ImagineArt's own image models. The separate workspace check still forbids Auto.
ALTER TABLE private.model_provider_preferences DROP CONSTRAINT model_provider_preferences_route_check;
ALTER TABLE private.model_provider_preferences
  ADD CONSTRAINT model_provider_preferences_route_check CHECK (CASE
    WHEN model IN ('gemini-3-pro-image-preview','gemini-nano-banana-2.1') THEN provider IN ('auto','off','fal','gemini','openrouter','imagineart')
    WHEN model = 'gpt-image-2.6-sunburst' THEN provider IN ('auto','off','fal','openai','imagineart')
    WHEN model IN ('seedream-5.5','gemini-nano-banana-3') THEN provider IN ('auto','off','fal','imagineart')
    WHEN model IN ('imagineart-2.0','imagineart-2.0-edit','imagineart-1.5','imagineart-1.5-pro','z-image-turbo') THEN provider IN ('auto','off','imagineart')
    WHEN model IN ('gemini-omni-1.2-flash','happy-wan','muse-video-2') THEN provider IN ('auto','off','fal')
    WHEN model = 'seedance-2.5' THEN provider IN ('auto','off','fal','evolink','openrouter')
    WHEN model = 'minimax-h3' THEN provider IN ('auto','off','fal','evolink')
    WHEN model = 'magi-2' THEN provider IN ('auto','off','evolink')
    WHEN model = 'claude-opus-5.5' THEN provider IN ('auto','off','fal','evolink','anthropic','openrouter')
    WHEN model IN ('gemini-4-hydrogen','gemini-4-neon') THEN provider IN ('auto','off','fal','evolink','gemini','openrouter')
    WHEN model IN ('gpt-6.2-sol','gpt-6.3-astra') THEN provider IN ('auto','off','fal','evolink','openai','openrouter')
    ELSE false END);

-- Accepted ImagineArt tasks remain pollable only through the owner's registry row.
ALTER TABLE public.provider_tasks DROP CONSTRAINT provider_tasks_provider_check;
ALTER TABLE public.provider_tasks ADD CONSTRAINT provider_tasks_provider_check
  CHECK (provider IN ('fal', 'evolink', 'openrouter', 'imagineart'));

COMMIT;
