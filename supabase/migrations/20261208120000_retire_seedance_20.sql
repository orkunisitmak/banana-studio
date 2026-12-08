BEGIN;

-- Remove retired Seedance 2.0 preferences without altering remaining routes.
DELETE FROM private.model_provider_preferences WHERE model = 'seedance-2.0';
ALTER TABLE private.model_provider_preferences ADD CONSTRAINT model_provider_preferences_no_seedance_20
  CHECK (model <> 'seedance-2.0');

COMMIT;
