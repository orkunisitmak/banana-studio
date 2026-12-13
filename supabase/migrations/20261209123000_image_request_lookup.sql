BEGIN;

-- Speed up duplicate checks under the admission lock without preventing retries.
CREATE INDEX openai_requests_image_user_generation
  ON private.openai_requests (user_id, generation_id)
  WHERE kind = 'image';

COMMIT;
