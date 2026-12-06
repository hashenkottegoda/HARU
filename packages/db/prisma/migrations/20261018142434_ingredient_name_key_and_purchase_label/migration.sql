-- AlterTable
ALTER TABLE "ingredient_purchases" ADD COLUMN     "pack_label" TEXT NOT NULL DEFAULT '';

-- Hand-written (QA review of M3/M4, D-31). Purchases keep the label their pack size had, so
-- renaming an option never rewrites history. Existing rows take the option's current label;
-- the append-only trigger is paused only for this backfill.
ALTER TABLE "ingredient_purchases" ADD CONSTRAINT "ingredient_purchases_pack_label_check" CHECK ("pack_label" = btrim("pack_label") AND char_length("pack_label") <= 60);
ALTER TABLE "ingredient_purchases" DISABLE TRIGGER "ingredient_purchases_append_only";
UPDATE "ingredient_purchases" p SET "pack_label" = o."label"
  FROM "purchase_options" o WHERE o."id" = p."purchase_option_id";
ALTER TABLE "ingredient_purchases" ENABLE TRIGGER "ingredient_purchases_append_only";

-- name_key is lower(name) as Postgres computes it. JavaScript's toLowerCase() differs for some
-- letters (final sigma, dotted İ), which made the old CHECK reject valid names. A trigger sets
-- the key instead, so whatever the application sends, the unique index uses Postgres' lower().
ALTER TABLE "ingredients" DROP CONSTRAINT "ingredients_name_key_check";
CREATE FUNCTION "ingredients_set_name_key"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."name_key" := lower(NEW."name");
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ingredients_set_name_key" BEFORE INSERT OR UPDATE OF "name", "name_key" ON "ingredients"
  FOR EACH ROW EXECUTE FUNCTION "ingredients_set_name_key"();
