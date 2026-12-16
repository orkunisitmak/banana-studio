BEGIN;

-- Speed up duplicate checks under the admission lock without preventing retries.
DO $$
DECLARE
  named_index regclass := to_regclass('private.openai_requests_image_user_generation');
BEGIN
  -- Both conditions are equalities. Either order of leading B-tree keys works,
  -- but INCLUDE columns and predicates that omit image requests do not.
  IF EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_am am ON am.oid = c.relam
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    JOIN pg_attribute b ON b.attrelid = i.indrelid AND b.attnum = i.indkey[1]
    WHERE i.indrelid = 'private.openai_requests'::regclass
      AND (named_index IS NULL OR i.indexrelid = named_index)
      AND i.indisvalid AND i.indisready AND i.indislive AND NOT i.indisunique
      AND am.amname = 'btree' AND i.indnkeyatts >= 2
      AND (a.attname, b.attname) IN (('user_id', 'generation_id'), ('generation_id', 'user_id'))
      AND a.attcollation = i.indcollation[0] AND b.attcollation = i.indcollation[1]
      AND (i.indpred IS NULL OR pg_get_expr(i.indpred, i.indrelid) IN
        ('(kind = ''image''::text)', '(''image''::text = kind)'))
  ) THEN
    RETURN;
  END IF;

  IF named_index IS NOT NULL THEN
    RAISE EXCEPTION 'private.openai_requests_image_user_generation exists but is not a valid nonunique image lookup index'
      USING ERRCODE = '42P07';
  END IF;

  CREATE INDEX openai_requests_image_user_generation
    ON private.openai_requests (user_id, generation_id)
    WHERE kind = 'image';
END $$;

COMMIT;
