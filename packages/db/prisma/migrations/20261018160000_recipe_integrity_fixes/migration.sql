-- Hand-written (QA review of T5.1/T5.2, D-37). No Prisma schema change.

-- A version needs a dough weight to divide by: without a measured weight, the estimate must be
-- above 0 (cost per gram and the scale factor divide by it, ARCH §4.7, §4.8).
ALTER TABLE "recipe_versions" ADD CONSTRAINT "recipe_versions_base_dough_check" CHECK (
  "measured_dough_g" IS NOT NULL OR "estimated_dough_g" > 0);

-- Lines are written only together with their version: in the transaction that inserted the
-- version row. Adding a line to a saved version later would change it after the fact.
-- The ingredient row is share-locked, so a concurrent base-unit change waits for this line to
-- commit and then sees it (ingredients_lock_base_unit), instead of both slipping through.
DROP TRIGGER "recipe_ingredients_whole_pieces" ON "recipe_ingredients";
DROP FUNCTION "recipe_ingredients_whole_pieces"();
CREATE FUNCTION "recipe_ingredients_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  unit "BaseUnit";
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "recipe_versions"
        WHERE "id" = NEW."recipe_version_id"
          AND "xmin"::text = (pg_current_xact_id()::text::bigint % 4294967296)::text) THEN
    RAISE EXCEPTION 'Recipe version % is already saved: its lines can''t change', NEW."recipe_version_id"
      USING ERRCODE = 'restrict_violation';
  END IF;
  SELECT "base_unit" INTO unit FROM "ingredients" WHERE "id" = NEW."ingredient_id" FOR SHARE;
  IF unit = 'PIECE' AND NEW."qty" <> trunc(NEW."qty") THEN
    RAISE EXCEPTION 'Recipe quantities of piece ingredients must be whole numbers'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "recipe_ingredients_check_insert" BEFORE INSERT ON "recipe_ingredients"
  FOR EACH ROW EXECUTE FUNCTION "recipe_ingredients_check_insert"();
