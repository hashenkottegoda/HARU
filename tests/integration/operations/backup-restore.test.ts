// M11: scripts/backup.sh → scripts/restore.sh round trip into a scratch database (ARCH §9,
// docs/OPERATIONS.md). The restored copy has the same rows, its ledger replays to the stock and
// WAC (ARCH §8.3), its database guards still work, and the images come back byte for byte.
// Slow (pg_dump + pg_restore); needs the PostgreSQL client tools or the Compose `db` container.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createDraftSchema } from "@/features/baking/schemas";
import { confirmSession, createDraft } from "@/features/baking/service";
import { createCookieType } from "@/features/recipes/service";
import { createTestPrisma, testDatabaseUrl } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, expectLedgerReplays, makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const SCRIPTS = path.resolve(import.meta.dirname, "../../../scripts");
const prisma = createTestPrisma();
const scratchUrl = (() => {
  const url = new URL(testDatabaseUrl());
  url.pathname = "/haru_restore_test";
  return url.toString();
})();
const restored = new PrismaClient({ adapter: new PrismaPg({ connectionString: scratchUrl }) });
const work = mkdtempSync(path.join(tmpdir(), "haru-backup-"));
const images = path.join(work, "images");
const restoredImages = path.join(work, "restored-images");
let backupDir = "";

function run(script: string, args: string[], env: Record<string, string>) {
  return execFileSync("bash", [path.join(SCRIPTS, script), ...args], {
    env: { ...process.env, ...env },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const restore = (dir: string) =>
  run("restore.sh", [dir, "--yes"], {
    RESTORE_DATABASE_URL: scratchUrl,
    RESTORE_IMAGE_DIR: restoredImages,
    DATABASE_URL: "",
  });

const unwrap = <T>(result: { ok: true; data: T } | { ok: false; code: string }) => {
  if (!result.ok) throw new Error(result.code);
  return result.data;
};

/** Row counts of the tables that hold business data. */
async function counts(client: PrismaClient) {
  return {
    ingredients: await client.ingredient.count(),
    purchases: await client.ingredientPurchase.count(),
    movements: await client.stockMovement.count(),
    versions: await client.recipeVersion.count(),
    sessions: await client.bakingSession.count(),
    consumption: await client.bakingConsumption.count(),
    snapshots: await client.costSnapshot.count(),
    users: await client.user.count(),
  };
}

beforeAll(async () => {
  // Business data: purchases, a cookie type and a confirmed session (stock deducted).
  const admin = await newAdmin({ name: "Backup admin" });
  const flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "4000" });
  await buy(admin.id, { ingredientId: flour, newPackSize: "1000", pricePerPack: "1000" });
  const { versionId } = unwrap(
    await createCookieType(
      cookieTypeInput([{ ingredientId: flour, qty: "600", unit: "g" }], { name: "Plain" }),
      admin.id,
    ),
  );
  const { sessionId } = unwrap(
    await createDraft(
      createDraftSchema.parse({
        idempotencyKey: randomUUID(),
        bakedOn: "2026-10-18",
        ovenHours: "1",
        ovenMinutes: "0",
        items: [
          {
            recipeVersionId: versionId,
            cookieWeightG: "50",
            cookiesProduced: "12",
            wasteCount: "0",
          },
        ],
      }),
      admin.id,
    ),
  );
  unwrap(await confirmSession({ sessionId, lockVersion: 0 }, admin.id));

  mkdirSync(path.join(images, "cookie-types"), { recursive: true });
  writeFileSync(path.join(images, "cookie-types", "plain.webp"), Buffer.from([0, 1, 2, 254, 255]));

  await prisma.$executeRaw`DROP DATABASE IF EXISTS haru_restore_test WITH (FORCE)`;
  await prisma.$executeRaw`CREATE DATABASE haru_restore_test`;
}, 120_000);

afterAll(async () => {
  await restored.$disconnect();
  await prisma.$executeRaw`DROP DATABASE IF EXISTS haru_restore_test WITH (FORCE)`;
  await prisma.$disconnect();
  rmSync(work, { recursive: true, force: true });
});

describe("backup and restore", () => {
  it("backs up the database and the images, with checksums", () => {
    const output = run("backup.sh", [path.join(work, "backups")], {
      DATABASE_URL: testDatabaseUrl(),
      IMAGE_STORAGE_DIR: images,
    });
    expect(output).toContain("✔ Backup written to");
    const [name] = readdirSync(path.join(work, "backups"));
    backupDir = path.join(work, "backups", name ?? "");
    expect(readdirSync(backupDir).sort()).toEqual(["SHA256SUMS", "database.dump", "images.tar.gz"]);
    expect(readFileSync(path.join(backupDir, "database.dump")).subarray(0, 5).toString()).toBe(
      "PGDMP",
    );
    // The connection password never appears in what the script prints.
    expect(output).not.toContain(new URL(testDatabaseUrl()).password || "\u0000");
  }, 120_000);

  it("restores into an empty database: same rows, the ledger replays, images match", async () => {
    restore(backupDir);
    expect(await counts(restored)).toEqual(await counts(prisma));
    expect(await expectLedgerReplays(restored)).toBe(1);
    const [original, copy] = await Promise.all(
      [prisma, restored].map((client) =>
        client.ingredient.findFirstOrThrow({ select: { stockQty: true, avgUnitCost: true } }),
      ),
    );
    expect(copy?.stockQty.toFixed(4)).toBe(original?.stockQty.toFixed(4));
    expect(copy?.avgUnitCost?.toFixed(8)).toBe(original?.avgUnitCost?.toFixed(8));
    expect(readFileSync(path.join(restoredImages, "cookie-types", "plain.webp"))).toEqual(
      Buffer.from([0, 1, 2, 254, 255]),
    );
  }, 120_000);

  it("keeps the database guards: the restored ledger is still append-only", async () => {
    await expect(restored.$executeRaw`UPDATE stock_movements SET qty_delta = 0`).rejects.toThrow();
    await expect(restored.$executeRaw`DELETE FROM stock_movements`).rejects.toThrow();
  });

  it("restores over a database that already has data, moving existing images aside", async () => {
    await restored.$executeRaw`UPDATE users SET name = 'Changed after the backup'`;
    restore(backupDir);
    expect(await counts(restored)).toEqual(await counts(prisma));
    const names = async (client: PrismaClient) =>
      (await client.user.findMany({ select: { name: true }, orderBy: { id: "asc" } })).map(
        (user) => user.name,
      );
    expect(await names(restored)).toEqual(await names(prisma));
    expect(
      readdirSync(work).some((name) => name.startsWith("restored-images.before-restore-")),
    ).toBe(true);
  }, 120_000);

  it("refuses a damaged backup and changes nothing", async () => {
    const damaged = path.join(work, "damaged");
    mkdirSync(damaged);
    for (const file of readdirSync(backupDir)) {
      writeFileSync(path.join(damaged, file), readFileSync(path.join(backupDir, file)));
    }
    const dump = readFileSync(path.join(damaged, "database.dump"));
    dump[dump.length - 1] = (dump.at(-1) ?? 0) ^ 0xff;
    writeFileSync(path.join(damaged, "database.dump"), dump);
    const before = await counts(restored);
    expect(() => restore(damaged)).toThrow(/checksums don't match/);
    expect(await counts(restored)).toEqual(before);
  });
});
