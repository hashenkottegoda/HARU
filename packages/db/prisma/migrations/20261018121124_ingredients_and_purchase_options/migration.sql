-- CreateEnum
CREATE TYPE "BaseUnit" AS ENUM ('G', 'ML', 'PIECE');

-- CreateEnum
CREATE TYPE "IngredientCategory" AS ENUM ('FLOUR_GRAIN', 'DAIRY_FAT', 'SUGAR_SWEETENER', 'CHOCOLATE', 'EGG', 'FLAVOURING', 'LEAVENING', 'NUT_FRUIT', 'OTHER');

-- CreateTable
CREATE TABLE "ingredients" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "category" "IngredientCategory" NOT NULL,
    "base_unit" "BaseUnit" NOT NULL,
    "grams_per_unit" DECIMAL(10,4) NOT NULL,
    "stock_qty" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "avg_unit_cost" DECIMAL(18,8),
    "low_stock_threshold" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "supplier" TEXT,
    "notes" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_options" (
    "id" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "pack_size" DECIMAL(14,4) NOT NULL,
    "latest_price" DECIMAL(14,4),
    "latest_price_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingredients_name_key_key" ON "ingredients"("name_key");

-- CreateIndex
CREATE INDEX "ingredients_archived_at_name_idx" ON "ingredients"("archived_at", "name");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_options_ingredient_id_pack_size_label_key" ON "purchase_options"("ingredient_id", "pack_size", "label");

-- AddForeignKey
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_options" ADD CONSTRAINT "purchase_options_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_options" ADD CONSTRAINT "purchase_options_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (ARCH §5.2, §5.4). Names are unique case-insensitively through name_key.
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_name_check" CHECK ("name" = btrim("name") AND char_length("name") BETWEEN 1 AND 100);
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_name_key_check" CHECK ("name_key" = lower("name"));
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_stock_qty_check" CHECK ("stock_qty" >= 0);
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_avg_unit_cost_check" CHECK ("avg_unit_cost" IS NULL OR "avg_unit_cost" >= 0);
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_low_stock_threshold_check" CHECK ("low_stock_threshold" >= 0);
-- D-02: g is always 1 g per unit; ml and pieces need a positive weight.
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_grams_per_unit_check" CHECK ("grams_per_unit" > 0 AND ("base_unit" <> 'G' OR "grams_per_unit" = 1));
ALTER TABLE "purchase_options" ADD CONSTRAINT "purchase_options_pack_size_check" CHECK ("pack_size" > 0);
ALTER TABLE "purchase_options" ADD CONSTRAINT "purchase_options_label_check" CHECK ("label" = btrim("label") AND char_length("label") <= 60);
ALTER TABLE "purchase_options" ADD CONSTRAINT "purchase_options_latest_price_check" CHECK (("latest_price" IS NULL) = ("latest_price_at" IS NULL) AND ("latest_price" IS NULL OR "latest_price" >= 0));
