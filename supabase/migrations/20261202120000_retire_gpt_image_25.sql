BEGIN;

-- Keep every remaining personal and workspace route as chosen. In particular,
-- the removed model's OpenRouter pin must never become a route for Sunburst 2.6.
DELETE FROM private.model_provider_preferences WHERE model = 'gpt-image-2.5-sunburst';
ALTER TABLE private.model_provider_preferences ADD CONSTRAINT model_provider_preferences_no_gpt_image_25
  CHECK (model <> 'gpt-image-2.5-sunburst');

-- Validate new jobs only. In-flight observations and historical receipts can
-- still update their status, including on payloads naming a retired model.
CREATE FUNCTION private.validate_image_job_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF coalesce(NEW.payload->>'model','') NOT IN ('gpt-image-2.6-sunburst','gemini-3-pro-image-preview','gemini-nano-banana-2.1','seedream-5.5') THEN
    RAISE EXCEPTION 'Unsupported image model' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.validate_image_job_insert() FROM PUBLIC;
CREATE TRIGGER validate_image_job_insert BEFORE INSERT ON private.image_jobs
  FOR EACH ROW EXECUTE FUNCTION private.validate_image_job_insert();

COMMIT;
