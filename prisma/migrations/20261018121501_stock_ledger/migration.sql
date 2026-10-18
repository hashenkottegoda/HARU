-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE', 'BAKING_CONSUMPTION', 'WASTE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'OPENING', 'REVERSAL');

-- CreateEnum
CREATE TYPE "StockSourceType" AS ENUM ('PURCHASE', 'BAKING_SESSION', 'MANUAL');

-- CreateTable
CREATE TABLE "ingredient_purchases" (
    "id" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "purchase_option_id" TEXT,
    "purchased_on" DATE NOT NULL,
    "pack_size" DECIMAL(14,4) NOT NULL,
    "packs" INTEGER NOT NULL,
    "price_per_pack" DECIMAL(14,4) NOT NULL,
    "total_cost" DECIMAL(14,4) NOT NULL,
    "base_qty" DECIMAL(14,4) NOT NULL,
    "price_changed" BOOLEAN NOT NULL DEFAULT false,
    "supplier" TEXT,
    "notes" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingredient_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "qty_delta" DECIMAL(14,4) NOT NULL,
    "unit_cost" DECIMAL(18,8) NOT NULL,
    "value_delta" DECIMAL(14,4) NOT NULL,
    "stock_after" DECIMAL(14,4) NOT NULL,
    "avg_unit_cost_after" DECIMAL(18,8) NOT NULL,
    "source_type" "StockSourceType" NOT NULL,
    "source_id" TEXT,
    "reverses_movement_id" TEXT,
    "reason" TEXT,
    "created_by_id" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingredient_purchases_idempotency_key_key" ON "ingredient_purchases"("idempotency_key");

-- CreateIndex
CREATE INDEX "ingredient_purchases_ingredient_id_purchased_on_idx" ON "ingredient_purchases"("ingredient_id", "purchased_on" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_reverses_movement_id_key" ON "stock_movements"("reverses_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_idempotency_key_key" ON "stock_movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "stock_movements_ingredient_id_occurred_at_idx" ON "stock_movements"("ingredient_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_source_type_source_id_idx" ON "stock_movements"("source_type", "source_id");

-- AddForeignKey
ALTER TABLE "ingredient_purchases" ADD CONSTRAINT "ingredient_purchases_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_purchases" ADD CONSTRAINT "ingredient_purchases_purchase_option_id_fkey" FOREIGN KEY ("purchase_option_id") REFERENCES "purchase_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_purchases" ADD CONSTRAINT "ingredient_purchases_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_movement_id_fkey" FOREIGN KEY ("reverses_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (ARCH §5.2, §5.4, §6). Purchases keep their own pack size and price paid.
ALTER TABLE "ingredient_purchases" ADD CONSTRAINT "ingredient_purchases_amounts_check" CHECK (
  "packs" >= 1 AND "pack_size" > 0 AND "price_per_pack" >= 0
  AND "base_qty" = "pack_size" * "packs" AND "total_cost" = "price_per_pack" * "packs");

-- Movements: signs follow the type, and every manual or corrective movement has a reason.
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_amounts_check" CHECK (
  "qty_delta" <> 0 AND "unit_cost" >= 0 AND "stock_after" >= 0 AND "avg_unit_cost_after" >= 0);
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sign_check" CHECK (
  ("type" IN ('PURCHASE', 'ADJUSTMENT_IN', 'OPENING') AND "qty_delta" > 0)
  OR ("type" IN ('BAKING_CONSUMPTION', 'WASTE', 'ADJUSTMENT_OUT') AND "qty_delta" < 0)
  OR "type" = 'REVERSAL');
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reversal_check" CHECK (
  ("type" = 'REVERSAL') = ("reverses_movement_id" IS NOT NULL));
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reason_check" CHECK (
  "type" NOT IN ('WASTE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'REVERSAL')
  OR ("reason" IS NOT NULL AND btrim("reason") <> ''));

-- The ledger and the purchase history are append-only: no UPDATE or DELETE, ever.
-- (TRUNCATE is still allowed, so the integration tests can empty haru_test.)
CREATE FUNCTION "reject_append_only_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER "stock_movements_append_only" BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "reject_append_only_change"();
CREATE TRIGGER "ingredient_purchases_append_only" BEFORE UPDATE OR DELETE ON "ingredient_purchases"
  FOR EACH ROW EXECUTE FUNCTION "reject_append_only_change"();

-- The base unit can't change once stock has moved (backs up the check in inventory/service.ts).
CREATE FUNCTION "ingredients_lock_base_unit"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."base_unit" <> OLD."base_unit"
     AND EXISTS (SELECT 1 FROM "stock_movements" WHERE "ingredient_id" = OLD."id") THEN
    RAISE EXCEPTION 'The base unit of ingredient % is locked: it has stock movements', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ingredients_lock_base_unit" BEFORE UPDATE OF "base_unit" ON "ingredients"
  FOR EACH ROW EXECUTE FUNCTION "ingredients_lock_base_unit"();
