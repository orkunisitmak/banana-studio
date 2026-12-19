BEGIN;

-- Remove Background is fal.ai BiRefNet only. The separate workspace check still forbids Auto.
ALTER TABLE private.model_provider_preferences DROP CONSTRAINT model_provider_preferences_route_check;
ALTER TABLE private.model_provider_preferences
  ADD CONSTRAINT model_provider_preferences_route_check CHECK (CASE
    WHEN model IN ('gemini-3-pro-image-preview','gemini-nano-banana-2.1') THEN provider IN ('auto','off','fal','gemini','openrouter')
    WHEN model = 'gpt-image-2.6-sunburst' THEN provider IN ('auto','off','fal','openai')
    WHEN model IN ('seedream-5.5','gemini-nano-banana-3','gemini-omni-1.2-flash','happy-wan','muse-video-2','background-removal') THEN provider IN ('auto','off','fal')
    WHEN model = 'seedance-2.5' THEN provider IN ('auto','off','fal','evolink','openrouter')
    WHEN model = 'minimax-h3' THEN provider IN ('auto','off','fal','evolink')
    WHEN model = 'magi-2' THEN provider IN ('auto','off','evolink')
    WHEN model = 'claude-opus-5.5' THEN provider IN ('auto','off','fal','evolink','anthropic','openrouter')
    WHEN model IN ('gemini-4-hydrogen','gemini-4-neon') THEN provider IN ('auto','off','fal','evolink','gemini','openrouter')
    WHEN model IN ('gpt-6.2-sol','gpt-6.3-astra') THEN provider IN ('auto','off','fal','evolink','openai','openrouter')
    ELSE false END);

COMMIT;
