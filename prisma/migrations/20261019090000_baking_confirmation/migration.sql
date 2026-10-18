-- AlterTable
ALTER TABLE "baking_sessions" ADD COLUMN     "confirmed_xact" xid8;



-- Hand-written (M8, ARCH §6.2, D-46). Confirmation writes in this order, in one transaction:
-- stock movements (inventory), item costs (still a draft), the session flip to CONFIRMED with its
-- costs and confirmed_xact, then consumption rows and ACTUAL snapshots. These guards narrow the
-- M7 rules (D-44) so the last two can only come from that transaction.
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_confirmed_xact_check" CHECK (
  ("confirmed_xact" IS NOT NULL) = ("status" IN ('CONFIRMED', 'REVERSED')));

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
  -- Only the confirming transaction records itself (D-46).
  IF NEW."confirmed_xact" IS DISTINCT FROM OLD."confirmed_xact"
     AND NOT (OLD."status" = 'DRAFT' AND NEW."status" = 'CONFIRMED'
              AND NEW."confirmed_xact" = pg_current_xact_id()) THEN
    RAISE EXCEPTION 'confirmed_xact is set only by the confirming transaction'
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

-- True while the current transaction is the one confirming this session (it waits for, then sees,
-- any concurrent change to the session row).
CREATE FUNCTION "baking_session_confirming"(session_id text) RETURNS boolean
  LANGUAGE plpgsql AS $$
DECLARE
  result boolean;
BEGIN
  SELECT "status" = 'CONFIRMED' AND "confirmed_xact" = pg_current_xact_id() INTO result
    FROM "baking_sessions" WHERE "id" = session_id FOR SHARE;
  RETURN COALESCE(result, false);
END;
$$;

CREATE OR REPLACE FUNCTION "baking_consumption_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT "baking_session_confirming"((SELECT "baking_session_id" FROM "baking_session_items"
                                       WHERE "id" = NEW."baking_session_item_id")) THEN
    RAISE EXCEPTION 'Consumption is recorded only by the transaction that confirms the session'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "cost_snapshots_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  session_id text := "cost_snapshot_session_id"(NEW);
  session_status "BakingStatus";
BEGIN
  IF NEW."recipe_calculation_id" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "recipe_calculations"
        WHERE "id" = NEW."recipe_calculation_id" AND "inserted_xact" = pg_current_xact_id()) THEN
    RAISE EXCEPTION 'Calculation % is already saved: its costs can''t change', NEW."recipe_calculation_id"
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF session_id IS NOT NULL THEN
    IF NEW."kind" = 'ESTIMATED' THEN
      session_status := "baking_session_status"(session_id);
      IF session_status IS DISTINCT FROM 'DRAFT' THEN
        RAISE EXCEPTION 'A % session can''t take estimated costs', lower(session_status::text)
          USING ERRCODE = 'restrict_violation';
      END IF;
    ELSIF NOT "baking_session_confirming"(session_id) THEN
      RAISE EXCEPTION 'Actual costs are recorded only by the transaction that confirms the session'
        USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
