-- CreateTable
CREATE TABLE "recipes" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "description" TEXT,
    "image_path" TEXT,
    "current_version_id" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_versions" (
    "id" TEXT NOT NULL,
    "recipe_id" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "standard_cookie_weight_g" DECIMAL(14,4) NOT NULL,
    "expected_yield" INTEGER NOT NULL,
    "estimated_dough_g" DECIMAL(14,4) NOT NULL,
    "measured_dough_g" DECIMAL(14,4),
    "notes" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_ingredients" (
    "id" TEXT NOT NULL,
    "recipe_version_id" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "qty" DECIMAL(14,4) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recipes_name_key_key" ON "recipes"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "recipes_current_version_id_key" ON "recipes"("current_version_id");

-- CreateIndex
CREATE INDEX "recipes_archived_at_name_idx" ON "recipes"("archived_at", "name");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_versions_recipe_id_version_number_key" ON "recipe_versions"("recipe_id", "version_number");

-- CreateIndex
CREATE INDEX "recipe_ingredients_ingredient_id_idx" ON "recipe_ingredients"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_ingredients_recipe_version_id_ingredient_id_key" ON "recipe_ingredients"("recipe_version_id", "ingredient_id");

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_current_version_id_fkey" FOREIGN KEY ("current_version_id") REFERENCES "recipe_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_versions" ADD CONSTRAINT "recipe_versions_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_versions" ADD CONSTRAINT "recipe_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_version_id_fkey" FOREIGN KEY ("recipe_version_id") REFERENCES "recipe_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (ARCH §4.7, §5.2, §5.4, D-05, D-31).
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_name_check" CHECK ("name" = btrim("name") AND char_length("name") BETWEEN 1 AND 100);
ALTER TABLE "recipe_versions" ADD CONSTRAINT "recipe_versions_amounts_check" CHECK (
  "version_number" >= 1 AND "standard_cookie_weight_g" > 0 AND "expected_yield" >= 1
  AND "estimated_dough_g" >= 0 AND ("measured_dough_g" IS NULL OR "measured_dough_g" > 0));
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_qty_check" CHECK ("qty" > 0);

-- Cookie type names are unique regardless of case, using Postgres' lower() (as ingredients, D-31).
CREATE FUNCTION "set_name_key"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."name_key" := lower(NEW."name");
  RETURN NEW;
END;
$$;
CREATE TRIGGER "recipes_set_name_key" BEFORE INSERT OR UPDATE OF "name", "name_key" ON "recipes"
  FOR EACH ROW EXECUTE FUNCTION "set_name_key"();

-- Saved versions never change: only archived_at may be set or cleared, and nothing is deleted.
-- Lines are append-only. (TRUNCATE is still allowed, so the integration tests can empty haru_test.)
CREATE FUNCTION "recipe_versions_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (to_jsonb(NEW) - 'archived_at') IS DISTINCT FROM (to_jsonb(OLD) - 'archived_at') THEN
    RAISE EXCEPTION 'recipe_versions is immutable: % is not allowed', TG_OP
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."archived_at" IS NOT NULL
     AND EXISTS (SELECT 1 FROM "recipes" WHERE "current_version_id" = NEW."id") THEN
    RAISE EXCEPTION 'Recipe version % is current and can''t be archived', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "recipe_versions_immutable" BEFORE UPDATE OR DELETE ON "recipe_versions"
  FOR EACH ROW EXECUTE FUNCTION "recipe_versions_immutable"();
CREATE TRIGGER "recipe_ingredients_append_only" BEFORE UPDATE OR DELETE ON "recipe_ingredients"
  FOR EACH ROW EXECUTE FUNCTION "reject_append_only_change"();

-- The current version must be an unarchived version of the same cookie type.
CREATE FUNCTION "recipes_check_current_version"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."current_version_id" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "recipe_versions"
       WHERE "id" = NEW."current_version_id" AND "recipe_id" = NEW."id" AND "archived_at" IS NULL) THEN
    RAISE EXCEPTION 'Recipe % can''t use version % as its current version', NEW."id", NEW."current_version_id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "recipes_check_current_version" BEFORE INSERT OR UPDATE OF "current_version_id" ON "recipes"
  FOR EACH ROW EXECUTE FUNCTION "recipes_check_current_version"();

-- Standard recipes record countable ingredients (eggs) as whole pieces (plan §5).
CREATE FUNCTION "recipe_ingredients_whole_pieces"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."qty" <> trunc(NEW."qty")
     AND EXISTS (SELECT 1 FROM "ingredients" WHERE "id" = NEW."ingredient_id" AND "base_unit" = 'PIECE') THEN
    RAISE EXCEPTION 'Recipe quantities of piece ingredients must be whole numbers'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "recipe_ingredients_whole_pieces" BEFORE INSERT ON "recipe_ingredients"
  FOR EACH ROW EXECUTE FUNCTION "recipe_ingredients_whole_pieces"();

-- Recipe quantities are in the ingredient's base unit, so the unit is also locked once any
-- recipe uses the ingredient (extends the M4 lock, D-34).
CREATE OR REPLACE FUNCTION "ingredients_lock_base_unit"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."base_unit" <> OLD."base_unit" THEN
    IF EXISTS (SELECT 1 FROM "stock_movements" WHERE "ingredient_id" = OLD."id") THEN
      RAISE EXCEPTION 'The base unit of ingredient % is locked: it has stock movements', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM "recipe_ingredients" WHERE "ingredient_id" = OLD."id") THEN
      RAISE EXCEPTION 'The base unit of ingredient % is locked: recipes use it', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
