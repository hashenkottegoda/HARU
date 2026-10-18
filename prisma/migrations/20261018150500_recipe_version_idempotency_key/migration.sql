-- Recipe saves send a form key, so a double-click returns the first version instead of saving a
-- second identical one (ARCH §6.4, D-38). The table is still empty everywhere, so NOT NULL is safe.

-- AlterTable
ALTER TABLE "recipe_versions" ADD COLUMN     "idempotency_key" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "recipe_versions_idempotency_key_key" ON "recipe_versions"("idempotency_key");

