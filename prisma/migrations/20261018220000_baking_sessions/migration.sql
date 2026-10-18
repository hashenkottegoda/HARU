-- CreateEnum
CREATE TYPE "BakingStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED', 'REVERSED');

-- AlterTable
ALTER TABLE "cost_snapshots" ADD COLUMN     "baking_session_id" TEXT,
ADD COLUMN     "baking_session_item_id" TEXT;

-- CreateTable
CREATE TABLE "baking_sessions" (
    "id" TEXT NOT NULL,
    "baked_on" DATE NOT NULL,
    "status" "BakingStatus" NOT NULL DEFAULT 'DRAFT',
    "oven_minutes" INTEGER NOT NULL,
    "oven_rate_snapshot" DECIMAL(14,4) NOT NULL,
    "oven_temperature_c" INTEGER,
    "preheat_minutes" INTEGER,
    "notes" TEXT,
    "oven_cost" DECIMAL(14,4),
    "ingredient_cost" DECIMAL(14,4),
    "total_cost" DECIMAL(14,4),
    "total_cookies" INTEGER,
    "cost_per_cookie" DECIMAL(14,4),
    "confirmed_at" TIMESTAMPTZ(3),
    "confirmed_by_id" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_id" TEXT,
    "reversed_at" TIMESTAMPTZ(3),
    "reversed_by_id" TEXT,
    "reversal_reason" TEXT,
    "corrected_by_session_id" TEXT,
    "lock_version" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "baking_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "baking_session_items" (
    "id" TEXT NOT NULL,
    "baking_session_id" TEXT NOT NULL,
    "recipe_version_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "cookie_weight_g" DECIMAL(14,4) NOT NULL,
    "cookies_produced" INTEGER NOT NULL,
    "waste_count" INTEGER NOT NULL DEFAULT 0,
    "dough_g" DECIMAL(14,4) NOT NULL,
    "factor" DECIMAL(18,10) NOT NULL,
    "ingredient_cost" DECIMAL(14,4),
    "oven_cost" DECIMAL(14,4),
    "total_cost" DECIMAL(14,4),
    "cost_per_cookie" DECIMAL(14,4),
    "cost_per_saleable" DECIMAL(14,4),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "baking_session_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "baking_consumption" (
    "id" TEXT NOT NULL,
    "baking_session_item_id" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "scaled_qty" DECIMAL(14,4) NOT NULL,
    "deducted_qty" DECIMAL(14,4) NOT NULL,
    "unit_cost" DECIMAL(18,8) NOT NULL,
    "cost" DECIMAL(14,4) NOT NULL,
    "stock_movement_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "baking_consumption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "baking_sessions_corrected_by_session_id_key" ON "baking_sessions"("corrected_by_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "baking_sessions_idempotency_key_key" ON "baking_sessions"("idempotency_key");

-- CreateIndex
CREATE INDEX "baking_sessions_status_baked_on_idx" ON "baking_sessions"("status", "baked_on" DESC);

-- CreateIndex
CREATE INDEX "baking_sessions_baked_on_idx" ON "baking_sessions"("baked_on" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "baking_session_items_baking_session_id_recipe_version_id_key" ON "baking_session_items"("baking_session_id", "recipe_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "baking_session_items_baking_session_id_sort_order_key" ON "baking_session_items"("baking_session_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "baking_consumption_stock_movement_id_key" ON "baking_consumption"("stock_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "baking_consumption_baking_session_item_id_ingredient_id_key" ON "baking_consumption"("baking_session_item_id", "ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "cost_snapshots_baking_session_id_kind_component_key" ON "cost_snapshots"("baking_session_id", "kind", "component");

-- CreateIndex
CREATE UNIQUE INDEX "cost_snapshots_baking_session_item_id_kind_component_key" ON "cost_snapshots"("baking_session_item_id", "kind", "component");

-- AddForeignKey
ALTER TABLE "cost_snapshots" ADD CONSTRAINT "cost_snapshots_baking_session_id_fkey" FOREIGN KEY ("baking_session_id") REFERENCES "baking_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_snapshots" ADD CONSTRAINT "cost_snapshots_baking_session_item_id_fkey" FOREIGN KEY ("baking_session_item_id") REFERENCES "baking_session_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_reversed_by_id_fkey" FOREIGN KEY ("reversed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_corrected_by_session_id_fkey" FOREIGN KEY ("corrected_by_session_id") REFERENCES "baking_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_session_items" ADD CONSTRAINT "baking_session_items_baking_session_id_fkey" FOREIGN KEY ("baking_session_id") REFERENCES "baking_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_session_items" ADD CONSTRAINT "baking_session_items_recipe_version_id_fkey" FOREIGN KEY ("recipe_version_id") REFERENCES "recipe_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_consumption" ADD CONSTRAINT "baking_consumption_baking_session_item_id_fkey" FOREIGN KEY ("baking_session_item_id") REFERENCES "baking_session_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_consumption" ADD CONSTRAINT "baking_consumption_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "baking_consumption" ADD CONSTRAINT "baking_consumption_stock_movement_id_fkey" FOREIGN KEY ("stock_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Hand-written (ARCH §4.9, §5.2, §5.4, §6.2, §6.3; D-44).
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_inputs_check" CHECK (
  "oven_minutes" BETWEEN 0 AND 1440 AND "oven_rate_snapshot" > 0
  AND ("oven_temperature_c" IS NULL OR "oven_temperature_c" BETWEEN 1 AND 400)
  AND ("preheat_minutes" IS NULL OR "preheat_minutes" BETWEEN 0 AND 1440)
  AND ("notes" IS NULL OR char_length("notes") BETWEEN 1 AND 1000)
  AND "lock_version" >= 0
  AND ("corrected_by_session_id" IS NULL OR "corrected_by_session_id" <> "id"));
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_costs_check" CHECK (
  ("oven_cost" IS NULL OR "oven_cost" >= 0) AND ("ingredient_cost" IS NULL OR "ingredient_cost" >= 0)
  AND ("total_cost" IS NULL OR "total_cost" >= 0) AND ("total_cookies" IS NULL OR "total_cookies" >= 1)
  AND ("cost_per_cookie" IS NULL OR "cost_per_cookie" >= 0));
-- Each status carries exactly its own fields: confirmation (and its costs) for confirmed and
-- reversed sessions, cancellation for cancelled ones, a reason for reversed ones.
ALTER TABLE "baking_sessions" ADD CONSTRAINT "baking_sessions_status_check" CHECK (
  num_nonnulls("confirmed_at", "confirmed_by_id", "oven_cost", "ingredient_cost", "total_cost",
               "total_cookies", "cost_per_cookie")
    = CASE WHEN "status" IN ('CONFIRMED', 'REVERSED') THEN 7 ELSE 0 END
  AND num_nonnulls("cancelled_at", "cancelled_by_id") = CASE WHEN "status" = 'CANCELLED' THEN 2 ELSE 0 END
  AND num_nonnulls("reversed_at", "reversed_by_id", "reversal_reason")
    = CASE WHEN "status" = 'REVERSED' THEN 3 ELSE 0 END
  AND ("reversal_reason" IS NULL
       OR ("reversal_reason" = btrim("reversal_reason") AND char_length("reversal_reason") BETWEEN 1 AND 500)));

-- dough = cookies produced × weight exactly (an integer times a 4 dp weight stays 4 dp).
ALTER TABLE "baking_session_items" ADD CONSTRAINT "baking_session_items_inputs_check" CHECK (
  "cookies_produced" BETWEEN 1 AND 100000 AND "waste_count" BETWEEN 0 AND "cookies_produced"
  AND "cookie_weight_g" > 0 AND "dough_g" = "cookies_produced" * "cookie_weight_g"
  AND "factor" > 0 AND "sort_order" >= 0);
ALTER TABLE "baking_session_items" ADD CONSTRAINT "baking_session_items_costs_check" CHECK (
  num_nonnulls("ingredient_cost", "oven_cost", "total_cost", "cost_per_cookie") IN (0, 4)
  AND ("cost_per_saleable" IS NULL OR "cost_per_cookie" IS NOT NULL)
  AND ("ingredient_cost" IS NULL OR "ingredient_cost" >= 0) AND ("oven_cost" IS NULL OR "oven_cost" >= 0)
  AND ("total_cost" IS NULL OR "total_cost" >= 0) AND ("cost_per_cookie" IS NULL OR "cost_per_cookie" >= 0)
  AND ("cost_per_saleable" IS NULL OR "cost_per_saleable" >= 0));

ALTER TABLE "baking_consumption" ADD CONSTRAINT "baking_consumption_amounts_check" CHECK (
  "scaled_qty" > 0 AND "deducted_qty" > 0 AND "unit_cost" >= 0 AND "cost" >= 0);

-- Exactly one parent: a saved calculation, a baking session or a session item.
ALTER TABLE "cost_snapshots" DROP CONSTRAINT "cost_snapshots_one_parent_check";
ALTER TABLE "cost_snapshots" ADD CONSTRAINT "cost_snapshots_one_parent_check" CHECK (
  num_nonnulls("recipe_calculation_id", "baking_session_id", "baking_session_item_id") = 1);

-- Sessions are never deleted, start as drafts, and only drafts can be edited. Allowed moves:
-- DRAFT → CONFIRMED or CANCELLED, CONFIRMED → REVERSED. Once a session isn't a draft, only the
-- reversal fields can be filled in, and the correcting draft can be linked once.
-- (TRUNCATE is still allowed, so the integration tests can empty haru_test.)
CREATE FUNCTION "baking_sessions_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NOT ((OLD."status" = 'DRAFT')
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
CREATE TRIGGER "baking_sessions_guard" BEFORE INSERT OR UPDATE OR DELETE ON "baking_sessions"
  FOR EACH ROW EXECUTE FUNCTION "baking_sessions_guard"();

-- Returns the status of a session, waiting for (and then seeing) any concurrent change to it.
CREATE FUNCTION "baking_session_status"(session_id text) RETURNS "BakingStatus"
  LANGUAGE plpgsql AS $$
DECLARE
  result "BakingStatus";
BEGIN
  SELECT "status" INTO result FROM "baking_sessions" WHERE "id" = session_id FOR SHARE;
  RETURN result;
END;
$$;

-- A session's items change only while it is a draft, and never move to another session.
-- (M8 lets the confirming transaction write the item costs.)
CREATE FUNCTION "baking_session_items_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."baking_session_id" <> OLD."baking_session_id" THEN
    RAISE EXCEPTION 'A session item can''t move to another session' USING ERRCODE = 'restrict_violation';
  END IF;
  IF "baking_session_status"(CASE WHEN TG_OP = 'DELETE' THEN OLD."baking_session_id"
                                  ELSE NEW."baking_session_id" END) IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'Only a draft session''s items can change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "baking_session_items_guard" BEFORE INSERT OR UPDATE OR DELETE ON "baking_session_items"
  FOR EACH ROW EXECUTE FUNCTION "baking_session_items_guard"();

-- Consumption is recorded only for a confirmed session, and is append-only.
-- (M8 narrows this to the confirming transaction.)
CREATE TRIGGER "baking_consumption_append_only" BEFORE UPDATE OR DELETE ON "baking_consumption"
  FOR EACH ROW EXECUTE FUNCTION "reject_append_only_change"();
CREATE FUNCTION "baking_consumption_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF "baking_session_status"((SELECT "baking_session_id" FROM "baking_session_items"
                               WHERE "id" = NEW."baking_session_item_id")) IS DISTINCT FROM 'CONFIRMED' THEN
    RAISE EXCEPTION 'Consumption is recorded only for a confirmed session'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "baking_consumption_check_insert" BEFORE INSERT ON "baking_consumption"
  FOR EACH ROW EXECUTE FUNCTION "baking_consumption_check_insert"();

-- The session a snapshot belongs to (directly or through its item), or null for a calculation.
CREATE FUNCTION "cost_snapshot_session_id"(s "cost_snapshots") RETURNS text
  LANGUAGE sql STABLE AS $$
  SELECT COALESCE(s."baking_session_id",
                  (SELECT "baking_session_id" FROM "baking_session_items" WHERE "id" = s."baking_session_item_id"));
$$;

-- Session snapshots: ESTIMATED ones are written while the session is a draft (and replaced on
-- each draft save), ACTUAL ones only once it is confirmed (M8 narrows this to the confirming
-- transaction). Calculation snapshots keep the D-40/D-42 rule.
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
    session_status := "baking_session_status"(session_id);
    IF session_status IS DISTINCT FROM (CASE NEW."kind" WHEN 'ESTIMATED' THEN 'DRAFT'::"BakingStatus"
                                                        ELSE 'CONFIRMED'::"BakingStatus" END) THEN
      RAISE EXCEPTION 'A % session can''t take % costs', lower(session_status::text), lower(NEW."kind"::text)
        USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Snapshots never change. The only deletion is a draft session's ESTIMATED rows, which each
-- draft save replaces.
DROP TRIGGER "cost_snapshots_append_only" ON "cost_snapshots";
CREATE FUNCTION "cost_snapshots_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD."kind" = 'ESTIMATED'
     AND "baking_session_status"("cost_snapshot_session_id"(OLD)) = 'DRAFT' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'cost_snapshots is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER "cost_snapshots_guard" BEFORE UPDATE OR DELETE ON "cost_snapshots"
  FOR EACH ROW EXECUTE FUNCTION "cost_snapshots_guard"();
