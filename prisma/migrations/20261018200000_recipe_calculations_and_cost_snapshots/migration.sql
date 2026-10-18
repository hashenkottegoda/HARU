-- CreateEnum
CREATE TYPE "CostKind" AS ENUM ('ESTIMATED', 'ACTUAL');

-- CreateEnum
CREATE TYPE "CostComponent" AS ENUM ('INGREDIENT', 'OVEN', 'PACKAGING', 'LABEL', 'SEALING', 'DELIVERY', 'PAYMENT_FEE', 'OTHER');

-- CreateTable
CREATE TABLE "recipe_calculations" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "recipe_version_id" TEXT NOT NULL,
    "cookies" INTEGER NOT NULL,
    "cookie_weight_g" DECIMAL(14,4) NOT NULL,
    "total_dough_g" DECIMAL(14,4) NOT NULL,
    "factor" DECIMAL(18,10) NOT NULL,
    "expected_oven_minutes" INTEGER,
    "lines" JSONB NOT NULL,
    "ingredient_cost" DECIMAL(14,4) NOT NULL,
    "cost_per_cookie" DECIMAL(14,4) NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_calculations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_snapshots" (
    "id" TEXT NOT NULL,
    "kind" "CostKind" NOT NULL,
    "component" "CostComponent" NOT NULL,
    "amount" DECIMAL(14,4) NOT NULL,
    "per_cookie" DECIMAL(14,4),
    "recipe_calculation_id" TEXT,
    "meta" JSONB,
    "captured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cost_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recipe_calculations_idempotency_key_key" ON "recipe_calculations"("idempotency_key");

-- CreateIndex
CREATE INDEX "recipe_calculations_archived_at_created_at_idx" ON "recipe_calculations"("archived_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "cost_snapshots_recipe_calculation_id_kind_component_key" ON "cost_snapshots"("recipe_calculation_id", "kind", "component");

-- AddForeignKey
ALTER TABLE "recipe_calculations" ADD CONSTRAINT "recipe_calculations_recipe_version_id_fkey" FOREIGN KEY ("recipe_version_id") REFERENCES "recipe_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_calculations" ADD CONSTRAINT "recipe_calculations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_snapshots" ADD CONSTRAINT "cost_snapshots_recipe_calculation_id_fkey" FOREIGN KEY ("recipe_calculation_id") REFERENCES "recipe_calculations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written (ARCH §4.8, §4.10, §4.11, §5.2, §5.4).
ALTER TABLE "recipe_calculations" ADD CONSTRAINT "recipe_calculations_name_check" CHECK (
  "name" IS NULL OR ("name" = btrim("name") AND char_length("name") BETWEEN 1 AND 100));
-- total dough = cookies × weight exactly (an integer times a 4 dp weight stays 4 dp).
ALTER TABLE "recipe_calculations" ADD CONSTRAINT "recipe_calculations_amounts_check" CHECK (
  "cookies" BETWEEN 1 AND 100000 AND "cookie_weight_g" > 0
  AND "total_dough_g" = "cookies" * "cookie_weight_g" AND "factor" > 0
  AND ("expected_oven_minutes" IS NULL OR "expected_oven_minutes" >= 0)
  AND "ingredient_cost" >= 0 AND "cost_per_cookie" >= 0
  AND jsonb_typeof("lines") = 'array');

ALTER TABLE "cost_snapshots" ADD CONSTRAINT "cost_snapshots_amounts_check" CHECK (
  "amount" >= 0 AND ("per_cookie" IS NULL OR "per_cookie" >= 0));
-- Exactly one parent. M7 adds the baking session and item parents to this list.
ALTER TABLE "cost_snapshots" ADD CONSTRAINT "cost_snapshots_one_parent_check" CHECK (
  num_nonnulls("recipe_calculation_id") = 1);

-- A saved calculation keeps its numbers (M6): only archived_at may be set or cleared, and
-- nothing is deleted. (TRUNCATE is still allowed, so the integration tests can empty haru_test.)
CREATE FUNCTION "recipe_calculations_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (to_jsonb(NEW) - 'archived_at') IS DISTINCT FROM (to_jsonb(OLD) - 'archived_at') THEN
    RAISE EXCEPTION 'recipe_calculations is immutable: % is not allowed', TG_OP
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "recipe_calculations_immutable" BEFORE UPDATE OR DELETE ON "recipe_calculations"
  FOR EACH ROW EXECUTE FUNCTION "recipe_calculations_immutable"();

-- Cost snapshots are append-only, and a calculation's snapshots are written only together with
-- it: in the transaction that inserted the calculation (as recipe lines, D-37).
CREATE TRIGGER "cost_snapshots_append_only" BEFORE UPDATE OR DELETE ON "cost_snapshots"
  FOR EACH ROW EXECUTE FUNCTION "reject_append_only_change"();
CREATE FUNCTION "cost_snapshots_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."recipe_calculation_id" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "recipe_calculations"
        WHERE "id" = NEW."recipe_calculation_id"
          AND "xmin"::text = (pg_current_xact_id()::text::bigint % 4294967296)::text) THEN
    RAISE EXCEPTION 'Calculation % is already saved: its costs can''t change', NEW."recipe_calculation_id"
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "cost_snapshots_check_insert" BEFORE INSERT ON "cost_snapshots"
  FOR EACH ROW EXECUTE FUNCTION "cost_snapshots_check_insert"();
