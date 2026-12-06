// M12: the server-side guards of the deployment scripts (docs/DEPLOYMENT.md). The Compose mode
// of backup/restore itself was exercised against a real docker-compose.prod.yml stack; these
// tests pin what must be refused without touching any database or the repo's .env.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The repo root: the deployment scripts and .env live there, not in apps/admin.
const ROOT = path.resolve(import.meta.dirname, "../../../../..");

function run(script: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync("bash", [path.join(ROOT, "scripts", script), ...args], {
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe("backup and restore in Compose mode", () => {
  it("refuses a Compose file that doesn't exist", () => {
    const { status, output } = run("backup.sh", ["/nonexistent"], {
      HARU_COMPOSE_FILE: "no-such-compose.yml",
    });
    expect(status).not.toBe(0);
    expect(output).toContain("HARU_COMPOSE_FILE names a file that doesn't exist.");
  });

  it("refuses a restore target name that isn't a plain database name", () => {
    // A folder that passes the file and checksum checks, so the name check is what refuses.
    const backup = mkdtempSync(path.join(tmpdir(), "haru-fake-backup-"));
    try {
      writeFileSync(path.join(backup, "database.dump"), "PGDMP");
      writeFileSync(path.join(backup, "images.tar.gz"), "");
      const sums = ["database.dump", "images.tar.gz"].map(
        (name) =>
          `${createHash("sha256")
            .update(readFileSync(path.join(backup, name)))
            .digest("hex")}  ${name}`,
      );
      writeFileSync(path.join(backup, "SHA256SUMS"), `${sums.join("\n")}\n`);
      const { status, output } = run("restore.sh", [backup, "--yes"], {
        HARU_COMPOSE_FILE: "docker-compose.prod.yml",
        RESTORE_DATABASE_NAME: "haru; DROP DATABASE haru",
      });
      expect(status).not.toBe(0);
      expect(output).toContain("The database name must be lower-case letters, digits and _.");
    } finally {
      rmSync(backup, { recursive: true, force: true });
    }
  });
});

describe("init-server-env.sh", () => {
  it("only accepts an https address", () => {
    for (const url of [
      "",
      "http://haru.example.com",
      "https://x.example.com/path",
      "https://a b",
    ]) {
      const { status, output } = run("init-server-env.sh", url ? [url] : []);
      expect(status, url).not.toBe(0);
      expect(output).toContain("Usage:");
    }
  });

  it("never overwrites an existing .env", () => {
    const envFile = path.join(ROOT, ".env");
    if (!existsSync(envFile)) return; // nothing to protect on a fresh clone
    const before = { body: readFileSync(envFile), mtime: statSync(envFile).mtimeMs };
    const { status, output } = run("init-server-env.sh", ["https://haru.example.com"]);
    expect(status).not.toBe(0);
    expect(output).toContain(".env already exists");
    expect(readFileSync(envFile)).toEqual(before.body);
    expect(statSync(envFile).mtimeMs).toBe(before.mtime);
  });
});

describe("smoke.sh", () => {
  it("needs a bare origin", () => {
    for (const url of ["", "haru.example.com", "https://haru.example.com/login"]) {
      expect(run("smoke.sh", url ? [url] : []).status, url).toBe(2);
    }
  });
});
