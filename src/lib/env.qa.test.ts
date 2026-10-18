// QA: env.ts edge cases (M0 "env var validation"; ARCH §9 "env.ts validates them at startup").
import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

// Valid auth keys (added in M1), so each case only exercises the key it names.
const auth = { BETTER_AUTH_SECRET: "a".repeat(32), BETTER_AUTH_URL: "http://localhost:3000" };

describe("parseEnv edge cases", () => {
  it.each([
    ["empty", ""],
    ["whitespace", "   "],
    ["http URL", "http://localhost:5432/haru"],
    ["file URL", "file:./dev.db"],
    ["plain text", "haru"],
  ])("rejects a %s DATABASE_URL", (_label, value) => {
    expect(() => parseEnv({ ...auth, DATABASE_URL: value })).toThrow(/DATABASE_URL/);
  });

  it.each([
    ["postgres://localhost/haru"],
    ["postgresql://u:p@db.example:6543/haru?sslmode=require"],
  ])("accepts %s", (value) => {
    expect(parseEnv({ ...auth, DATABASE_URL: value }).DATABASE_URL).toBe(value);
  });

  it.each([
    ["no host and no database", "postgresql://"],
    ["no slashes at all", "postgresql:haru"],
  ])("rejects a Postgres URL with %s", (_label, value) => {
    expect(() => parseEnv({ ...auth, DATABASE_URL: value })).toThrow(/DATABASE_URL/);
  });

  it("rejects an unknown NODE_ENV and names only the key", () => {
    expect(() =>
      parseEnv({ ...auth, DATABASE_URL: "postgresql://localhost/haru", NODE_ENV: "staging" }),
    ).toThrow(/^Invalid environment variables: NODE_ENV\./);
  });

  it("lists every invalid key at once", () => {
    expect(() => parseEnv({ ...auth, NODE_ENV: "staging" })).toThrow(
      /NODE_ENV, DATABASE_URL|DATABASE_URL, NODE_ENV/,
    );
  });

  it("never echoes credentials from a rejected URL", () => {
    const run = () =>
      parseEnv({ ...auth, DATABASE_URL: "mysql://admin:hunter2-s3cr3t@localhost/haru" });
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).toThrow(
      expect.objectContaining({ message: expect.not.stringMatching(/hunter2|admin/) }),
    );
  });

  it("returns only the known keys (nothing else from process.env leaks through)", () => {
    const env = parseEnv({
      ...auth,
      DATABASE_URL: "postgresql://localhost/haru",
      DATABASE_URL_TEST: "postgresql://localhost/haru_test",
      SOME_SECRET: "x",
    });
    expect(Object.keys(env).sort()).toEqual([
      "BETTER_AUTH_SECRET",
      "BETTER_AUTH_URL",
      "DATABASE_URL",
      "NODE_ENV",
    ]);
  });
});
