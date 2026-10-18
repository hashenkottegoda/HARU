-- Hand-written fix to baking_sessions_guard (D-44): a draft may only stay a draft, be confirmed
-- or be cancelled. The first version let a draft jump straight to REVERSED.
CREATE OR REPLACE FUNCTION "baking_sessions_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Baking sessions are never deleted: cancel or reverse them'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'A baking session starts as a draft' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT ((OLD."status" = 'DRAFT' AND NEW."status" IN ('DRAFT', 'CONFIRMED', 'CANCELLED'))
          OR (OLD."status" = 'CONFIRMED' AND NEW."status" IN ('CONFIRMED', 'REVERSED'))
          OR (OLD."status" = 'REVERSED' AND NEW."status" = 'REVERSED')) THEN
    RAISE EXCEPTION 'A % baking session can''t become %', lower(OLD."status"::text), lower(NEW."status"::text)
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."status" <> 'DRAFT' AND (
       (to_jsonb(NEW) - ARRAY['status', 'reversed_at', 'reversed_by_id', 'reversal_reason',
                              'corrected_by_session_id', 'updated_at'])
         IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status', 'reversed_at', 'reversed_by_id', 'reversal_reason',
                              'corrected_by_session_id', 'updated_at'])
       OR (OLD."status" = 'REVERSED' AND (NEW."reversed_at", NEW."reversed_by_id", NEW."reversal_reason")
             IS DISTINCT FROM (OLD."reversed_at", OLD."reversed_by_id", OLD."reversal_reason"))
       OR (OLD."corrected_by_session_id" IS NOT NULL
           AND NEW."corrected_by_session_id" IS DISTINCT FROM OLD."corrected_by_session_id")) THEN
    RAISE EXCEPTION 'A % baking session can''t be edited', lower(OLD."status"::text)
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
