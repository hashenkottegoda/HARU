import { afterEach, describe, expect, it, vi } from "vitest";
import { parseDatabaseEnv, parseEnv } from "./env";

const valid = {
  DATABASE_URL: "postgresql://haru:secret@localhost:5432/haru",
  BETTER_AUTH_SECRET: "a".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("parseEnv", () => {
  it("accepts a valid environment and defaults NODE_ENV", () => {
    expect(parseEnv(valid)).toEqual({ ...valid, NODE_ENV: "development" });
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects a missing or short BETTER_AUTH_SECRET", () => {
    const { BETTER_AUTH_SECRET: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/^Invalid environment variables: BETTER_AUTH_SECRET\./);
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "a".repeat(31) })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("rejects a missing BETTER_AUTH_URL", () => {
    const { BETTER_AUTH_URL: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/^Invalid environment variables: BETTER_AUTH_URL\./);
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3100", "https://admin.example.lk"])(
    "accepts BETTER_AUTH_URL %s",
    (url) => {
      expect(parseEnv({ ...valid, BETTER_AUTH_URL: url }).BETTER_AUTH_URL).toBe(url);
    },
  );

  it.each(["http://admin.example.lk", "http://192.168.1.10:3000", "ftp://localhost", "localhost"])(
    "rejects BETTER_AUTH_URL %s (plain http only on this machine)",
    (url) => {
      expect(() => parseEnv({ ...valid, BETTER_AUTH_URL: url })).toThrow(/BETTER_AUTH_URL/);
    },
  );

  it("never includes the secret in the error message", () => {
    const secret = "short-s3cr3t";
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: secret })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("s3cr3t") }),
    );
  });

  it("rejects a non-Postgres DATABASE_URL", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: "mysql://localhost/haru" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("never includes values in the error message", () => {
    const secret = "postgresql-but-not-a-url-s3cr3t";
    expect(() => parseEnv({ ...valid, DATABASE_URL: secret })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("s3cr3t") }),
    );
  });
});

describe("parseDatabaseEnv", () => {
  it("needs only the database keys, so next build works without the auth secret", () => {
    expect(parseDatabaseEnv({ DATABASE_URL: valid.DATABASE_URL })).toEqual({
      DATABASE_URL: valid.DATABASE_URL,
      NODE_ENV: "development",
    });
  });

  it("still validates DATABASE_URL", () => {
    expect(() => parseDatabaseEnv({ DATABASE_URL: "mysql://localhost/haru" })).toThrow(
      /^Invalid environment variables: DATABASE_URL\./,
    );
  });
});

describe("getEnv and getDatabaseEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("read process.env once and cache the result", async () => {
    for (const [key, value] of Object.entries(valid)) vi.stubEnv(key, value);
    const { getDatabaseEnv, getEnv } = await import("./env");
    expect(getEnv().BETTER_AUTH_URL).toBe(valid.BETTER_AUTH_URL);
    expect(getDatabaseEnv().DATABASE_URL).toBe(valid.DATABASE_URL);
    vi.stubEnv("BETTER_AUTH_URL", "https://changed.example.lk");
    expect(getEnv().BETTER_AUTH_URL).toBe(valid.BETTER_AUTH_URL);
    expect(getEnv()).toBe(getEnv());
    expect(getDatabaseEnv()).toBe(getDatabaseEnv());
  });
});
