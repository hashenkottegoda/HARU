-- AlterTable
ALTER TABLE "recipe_calculations" ADD COLUMN     "inserted_xact" xid8 NOT NULL DEFAULT pg_current_xact_id();

-- AlterTable
ALTER TABLE "recipe_versions" ADD COLUMN     "inserted_xact" xid8 NOT NULL DEFAULT pg_current_xact_id();


-- Hand-written (M6 QA D1, D-42). The insert guards for recipe lines and calculation snapshots
-- used the parent row's xmin, but any UPDATE of the parent (even a no-op on archived_at, which is
-- allowed) gives it a new xmin, so a later transaction could add rows after all. They now compare
-- the transaction that inserted the parent, recorded in inserted_xact. The parents'
-- immutability triggers already refuse any change to that column.
CREATE OR REPLACE FUNCTION "recipe_ingredients_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  unit "BaseUnit";
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "recipe_versions"
        WHERE "id" = NEW."recipe_version_id" AND "inserted_xact" = pg_current_xact_id()) THEN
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

CREATE OR REPLACE FUNCTION "cost_snapshots_check_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."recipe_calculation_id" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "recipe_calculations"
        WHERE "id" = NEW."recipe_calculation_id" AND "inserted_xact" = pg_current_xact_id()) THEN
    RAISE EXCEPTION 'Calculation % is already saved: its costs can''t change', NEW."recipe_calculation_id"
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
