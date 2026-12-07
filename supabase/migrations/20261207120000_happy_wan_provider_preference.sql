BEGIN;

-- Add Happy Wan ('happy-wan', fal.ai only) to provider preference check constraints.
-- Drop the original anonymous model/provider CHECK constraint dynamically so this
-- migration is idempotent and safe to apply before the code deploys.
DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'private.model_provider_preferences'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%gemini-omni-1.2-flash%'
  LOOP
    EXECUTE format('ALTER TABLE private.model_provider_preferences DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE private.model_provider_preferences
  ADD CONSTRAINT model_provider_preferences_route_check CHECK (CASE
    WHEN model IN ('gemini-3-pro-image-preview','gemini-nano-banana-2.1') THEN provider IN ('auto','off','fal','gemini','openrouter')
    WHEN model = 'gpt-image-2.5-sunburst' THEN provider IN ('auto','off','fal','openai','openrouter')
    WHEN model = 'gpt-image-2.6-sunburst' THEN provider IN ('auto','off','fal','openai')
    WHEN model IN ('seedream-5.5','gemini-omni-1.2-flash','happy-wan') THEN provider IN ('auto','off','fal')
    WHEN model IN ('seedance-2.0','seedance-2.5') THEN provider IN ('auto','off','fal','evolink','openrouter')
    WHEN model = 'minimax-h3' THEN provider IN ('auto','off','fal','evolink')
    WHEN model = 'magi-2' THEN provider IN ('auto','off','evolink')
    WHEN model = 'claude-opus-5.5' THEN provider IN ('auto','off','fal','evolink','anthropic','openrouter')
    WHEN model = 'gemini-4-hydrogen' THEN provider IN ('auto','off','fal','evolink','gemini','openrouter')
    WHEN model = 'gpt-6.2-sol' THEN provider IN ('auto','off','fal','evolink','openai','openrouter')
    ELSE false END);

COMMIT;
