// QA: the "health check or equivalent basic verification" (owner request; ARCH §10 D-16):
// `pnpm health [url]` checks env, DB connection and pending migrations and exits non-zero on
// failure, without printing secrets. Runs against haru_test only.
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../helpers/db";

const root = path.resolve(import.meta.dirname, "../..");

function health(databaseUrl: string, ...args: string[]) {
  const result = spawnSync("pnpm", ["-s", "health", ...args], {
    cwd: root,
    // dotenv never overrides variables that are already set, so this wins over .env.
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

describe("pnpm health", () => {
  it("passes against a migrated database", () => {
    const { code, out } = health(testDatabaseUrl());
    expect(out).toMatch(/✔ environment: valid/);
    expect(out).toMatch(/✔ database: connected to "haru_test"/);
    expect(out).toMatch(/✔ migrations: \d+ applied, none pending/);
    expect(code).toBe(0);
  });

  it("fails on an invalid DATABASE_URL without echoing it", () => {
    const { code, out } = health("mysql://admin:hunter2-s3cr3t@localhost/haru");
    expect(code).toBe(1);
    expect(out).toMatch(/✘ environment: Invalid environment variables: DATABASE_URL/);
    expect(out).not.toMatch(/hunter2|s3cr3t/);
  });

  it("fails when the database refuses the connection, without echoing the password", () => {
    const url = new URL(testDatabaseUrl());
    url.password = "wrong-pw-s3cr3t";
    const { code, out } = health(url.toString());
    expect(code).toBe(1);
    expect(out).toMatch(/✘ database:/);
    expect(out).not.toContain("wrong-pw-s3cr3t");
  });

  it("fails when the app URL is unreachable", () => {
    const { code, out } = health(testDatabaseUrl(), "http://127.0.0.1:9");
    expect(code).toBe(1);
    expect(out).toMatch(/✘ app:/);
  });

  it("refuses an app URL with credentials, without echoing them", () => {
    const { code, out } = health(testDatabaseUrl(), "http://admin:app-pw-s3cr3t@127.0.0.1:9");
    expect(code).toBe(1);
    expect(out).toMatch(/✘ app: expected an http\(s\) URL without credentials/);
    expect(out).not.toContain("app-pw-s3cr3t");
  });

  it("gives up on an app that accepts the connection but never answers", async () => {
    // The kernel completes the TCP handshake even while spawnSync blocks this event loop.
    const server = createServer(() => {});
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const { code, out } = health(testDatabaseUrl(), `http://127.0.0.1:${port}`);
      expect(code).toBe(1);
      expect(out).toMatch(/✘ app:.*(?:timeout|aborted)/i);
    } finally {
      server.close();
    }
  }, 30_000);
});
