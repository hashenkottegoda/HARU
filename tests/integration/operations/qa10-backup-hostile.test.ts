// QA10 (M11, independent): hostile arguments and hostile backup folders for scripts/backup.sh and
// scripts/restore.sh (ARCH §9 Backups, docs/OPERATIONS.md §4-5). A refused run changes nothing,
// shell metacharacters in paths are data (never executed), passwords are never printed, and a
// tampered images.tar.gz can't write outside the image folder.
// Uses haru_test (source) and a scratch haru_qa10_restore_test only: DATABASE_URL is always set
// explicitly so the scripts never fall back to .env.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createTestPrisma, testDatabaseUrl } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, makeIngredient } from "../../helpers/inventory";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const SCRIPTS = path.resolve(import.meta.dirname, "../../../scripts");
const prisma = createTestPrisma();
const SCRATCH = "haru_qa10_restore_test";
const scratchUrl = (() => {
  const url = new URL(testDatabaseUrl());
  url.pathname = `/${SCRATCH}`;
  return url.toString();
})();
const scratch = new PrismaClient({ adapter: new PrismaPg({ connectionString: scratchUrl }) });
const work = mkdtempSync(path.join(tmpdir(), "haru-qa10-backup-"));
const sourceImages = path.join(work, "src-images");
let backupDir = "";

function run(
  script: string,
  args: string[],
  env: Record<string, string>,
  input?: string,
): { status: number | null; out: string } {
  const result = spawnSync("bash", [path.join(SCRIPTS, script), ...args], {
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl(),
      IMAGE_STORAGE_DIR: sourceImages,
      ...env,
    },
    encoding: "utf8",
    input: input ?? "",
    cwd: work,
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

const restoreEnv = (images: string) => ({
  RESTORE_DATABASE_URL: scratchUrl,
  RESTORE_IMAGE_DIR: images,
  // A real URL, never empty: an empty value would make the script read .env (the dev database).
  DATABASE_URL: scratchUrl,
});

const userCount = () => scratch.user.count();

function copyBackup(name: string): string {
  const copy = path.join(work, name);
  mkdirSync(copy, { recursive: true });
  for (const file of readdirSync(backupDir)) {
    writeFileSync(path.join(copy, file), readFileSync(path.join(backupDir, file)));
  }
  return copy;
}

function resum(dir: string) {
  const line = (file: string) =>
    `${createHash("sha256")
      .update(readFileSync(path.join(dir, file)))
      .digest("hex")}  ${file}\n`;
  writeFileSync(path.join(dir, "SHA256SUMS"), line("database.dump") + line("images.tar.gz"));
}

beforeAll(async () => {
  const admin = await newAdmin({ name: "QA10 backup admin" });
  const flour = await makeIngredient(admin.id, { name: "QA10 Flour", category: "FLOUR_GRAIN" });
  await buy(admin.id, { ingredientId: flour, newPackSize: "1000", pricePerPack: "900" });
  mkdirSync(path.join(sourceImages, "cookie-types"), { recursive: true });
  writeFileSync(path.join(sourceImages, "cookie-types", "a.webp"), "image");

  await prisma.$executeRaw`DROP DATABASE IF EXISTS haru_qa10_restore_test WITH (FORCE)`;
  await prisma.$executeRaw`CREATE DATABASE haru_qa10_restore_test`;

  const made = run("backup.sh", [path.join(work, "backups")], {});
  if (made.status !== 0) throw new Error(`backup failed: ${made.out}`);
  const [name] = readdirSync(path.join(work, "backups"));
  backupDir = path.join(work, "backups", name ?? "");
  // A first good restore, so the scratch database has known rows to compare against.
  const first = run("restore.sh", [backupDir, "--yes"], restoreEnv(path.join(work, "img0")));
  if (first.status !== 0) throw new Error(`restore failed: ${first.out}`);
}, 180_000);

afterAll(async () => {
  await scratch.$disconnect();
  await prisma.$executeRaw`DROP DATABASE IF EXISTS haru_qa10_restore_test WITH (FORCE)`;
  await prisma.$disconnect();
  rmSync(work, { recursive: true, force: true });
});

describe("QA10 restore.sh refuses bad arguments and changes nothing", () => {
  it.each<[string, string[]]>([
    ["no arguments", []],
    ["a missing folder", ["/nonexistent/haru-backup"]],
    ["--yes before the folder", ["--yes", "PLACEHOLDER"]],
    ["an unknown option", ["PLACEHOLDER", "--force"]],
    ["an extra option that looks like yes", ["PLACEHOLDER", "--yes=1"]],
  ])("%s", async (_label, args) => {
    const before = await userCount();
    const images = path.join(work, `img-bad-${_label.replace(/\W/g, "")}`);
    const result = run(
      "restore.sh",
      args.map((a) => (a === "PLACEHOLDER" ? backupDir : a)),
      restoreEnv(images),
    );
    expect(result.status).not.toBe(0);
    expect(await userCount()).toBe(before);
    expect(existsSync(images)).toBe(false);
  });

  it("a folder that isn't a backup (no dump) is refused", async () => {
    const empty = path.join(work, "not-a-backup");
    mkdirSync(empty);
    const result = run("restore.sh", [empty, "--yes"], restoreEnv(path.join(work, "img-x")));
    expect(result.status).not.toBe(0);
    expect(result.out).toMatch(/no database\.dump/);
  });

  it("a wrong database name at the prompt cancels, and so does end of input", async () => {
    await scratch.$executeRaw`UPDATE users SET name = 'qa10 marker'`;
    for (const input of ["haru\n", "HARU_QA10_RESTORE_TEST\n", ""]) {
      const result = run("restore.sh", [backupDir], restoreEnv(path.join(work, "img-p")), input);
      expect(result.status, JSON.stringify(input)).not.toBe(0);
    }
    expect(await scratch.user.count({ where: { name: "qa10 marker" } })).toBeGreaterThan(0);
    expect(existsSync(path.join(work, "img-p"))).toBe(false);
  });

  it("an invalid RESTORE_DATABASE_URL is refused without printing it", () => {
    const secret = "s3cr3t-qa10-pw";
    for (const url of [
      `mysql://u:${secret}@localhost/haru`,
      `postgresql://u:${secret}@localhost/`,
      "not a url",
    ]) {
      const result = run("restore.sh", [backupDir, "--yes"], {
        RESTORE_DATABASE_URL: url,
        DATABASE_URL: scratchUrl,
        RESTORE_IMAGE_DIR: path.join(work, "img-u"),
      });
      expect(result.status, url).not.toBe(0);
      expect(result.out).not.toContain(secret);
    }
  });
});

describe("QA10 shell metacharacters in paths are data", () => {
  it("backup and restore work with spaces, quotes and $(…) in the folder names", async () => {
    const marker = path.join(work, "pwned");
    const weird = path.join(work, `out dir $(touch ${marker}) ';x "q`);
    const made = run("backup.sh", [weird], {});
    expect(made.status, made.out).toBe(0);
    expect(existsSync(marker)).toBe(false);
    const [name] = readdirSync(weird);
    const images = path.join(work, `img $(touch ${marker}) 'q`);
    const restored = run("restore.sh", [path.join(weird, name ?? ""), "--yes"], restoreEnv(images));
    expect(restored.status, restored.out).toBe(0);
    expect(existsSync(marker)).toBe(false);
    expect(readFileSync(path.join(images, "cookie-types", "a.webp"), "utf8")).toBe("image");
  }, 120_000);
});

describe("QA10 backup.sh failures keep nothing and print no password", () => {
  it("an invalid DATABASE_URL is refused before anything is written", () => {
    const secret = "s3cr3t-qa10-pw";
    const out = path.join(work, "bad-url-backups");
    const result = run("backup.sh", [out], { DATABASE_URL: `mysql://u:${secret}@localhost/x` });
    expect(result.status).not.toBe(0);
    expect(result.out).not.toContain(secret);
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });

  it("a database that doesn't exist fails the backup and leaves no partial folder", () => {
    const url = new URL(testDatabaseUrl());
    url.pathname = "/haru_qa10_missing_test";
    const out = path.join(work, "missing-db-backups");
    const result = run("backup.sh", [out], { DATABASE_URL: url.toString() });
    expect(result.status).not.toBe(0);
    expect(result.out).not.toContain(url.password || "\u0000");
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  }, 60_000);
});

describe("QA10 a tampered images.tar.gz can't write outside the image folder", () => {
  function evilTar(dir: string, outside: string) {
    // Re-checksummed, so only the extraction itself protects us (SHA256SUMS is integrity only).
    execFileSync("python3", [
      "-I",
      "-c",
      `
import io, sys, tarfile
dest, outside = sys.argv[1], sys.argv[2]
with tarfile.open(dest, "w:gz") as t:
    def add(name, data=b"evil", kind=tarfile.REGTYPE, link=""):
        info = tarfile.TarInfo(name); info.type = kind; info.linkname = link
        info.size = 0 if kind != tarfile.REGTYPE else len(data)
        t.addfile(info, io.BytesIO(data) if kind == tarfile.REGTYPE else None)
    add("./cookie-types/ok.webp", b"fine")
    add("../escape-dotdot.txt")
    add(outside + "/escape-absolute.txt")
    add("./cookie-types/link", kind=tarfile.SYMTYPE, link=outside)
    add("./cookie-types/link/escape-symlink.txt")
`,
      path.join(dir, "images.tar.gz"),
      outside,
    ]);
    resum(dir);
  }

  it("refuses or neutralises ../, absolute and symlink entries", async () => {
    const outside = path.join(work, "outside");
    mkdirSync(outside);
    const evil = copyBackup("evil-backup");
    evilTar(evil, outside);
    const images = path.join(work, "img-evil", "images");
    run("restore.sh", [evil, "--yes"], restoreEnv(images));
    expect(readdirSync(outside)).toEqual([]);
    expect(existsSync(path.join(work, "img-evil", "escape-dotdot.txt"))).toBe(false);
    expect(existsSync(path.join(work, "escape-dotdot.txt"))).toBe(false);
  }, 120_000);
});

// QA10 defects (reported, not fixed here): these stay failing until restore.sh is changed.
describe("QA10 defects: restore.sh with a bad images archive", () => {
  function tarWith(dir: string, entries: string) {
    execFileSync("python3", [
      "-I",
      "-c",
      `
import io, sys, tarfile
with tarfile.open(sys.argv[1], "w:gz") as t:
    def add(name, data=b"x", link=None):
        info = tarfile.TarInfo(name)
        if link is None:
            info.size = len(data); t.addfile(info, io.BytesIO(data))
        else:
            info.type = tarfile.SYMTYPE; info.linkname = link; t.addfile(info)
${entries}
`,
      path.join(dir, "images.tar.gz"),
    ]);
    resum(dir);
  }

  it("QA10-D1: an image archive that fails to extract is reported by the script and leaves no staging folder", async () => {
    const bad = copyBackup("bad-images-backup");
    tarWith(bad, `    add("./cookie-types/ok.webp")\n    add("../escape.txt")`);
    const parent = path.join(work, "img-d1");
    const result = run("restore.sh", [bad, "--yes"], restoreEnv(path.join(parent, "images")));
    expect(result.status).not.toBe(0);
    // The script's own error line (like every other refusal), saying what state things are in.
    expect(result.out).toMatch(/✘/);
    expect(readdirSync(parent).filter((name) => name.includes(".restore."))).toEqual([]);
  }, 120_000);

  it("QA10-D2: a restored image folder holds only regular files (no symlinks to files outside it)", async () => {
    const bad = copyBackup("symlink-backup");
    tarWith(
      bad,
      `    add("./cookie-types/0199f0aa-1234-7abc-8def-0123456789ab.webp", link="/etc/passwd")`,
    );
    const images = path.join(work, "img-d2");
    run("restore.sh", [bad, "--yes"], restoreEnv(images));
    const linked = path.join(images, "cookie-types", "0199f0aa-1234-7abc-8def-0123456789ab.webp");
    const { lstatSync } = await import("node:fs");
    const isLink = (() => {
      try {
        return lstatSync(linked).isSymbolicLink();
      } catch {
        return false;
      }
    })();
    expect(isLink).toBe(false);
  }, 120_000);
});
