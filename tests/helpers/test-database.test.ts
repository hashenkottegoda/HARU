import { describe, expect, it } from "vitest";
import { assertTestDatabaseUrl } from "./test-database";

describe("assertTestDatabaseUrl", () => {
  it("accepts a database whose name ends in _test", () => {
    const url = "postgresql://u:p@localhost:5432/haru_test?schema=public";
    expect(assertTestDatabaseUrl(url)).toBe(url);
  });

  it.each([
    ["the development database", "postgresql://u:p@localhost:5432/haru"],
    ["a name that only contains _test", "postgresql://u:p@localhost:5432/haru_test_copy"],
    ["no database name", "postgresql://u:p@localhost:5432"],
  ])("refuses %s", (_label, url) => {
    expect(() => assertTestDatabaseUrl(url)).toThrow(/must end in "_test"/);
  });

  it("refuses a missing or invalid URL", () => {
    expect(() => assertTestDatabaseUrl(undefined)).toThrow(/not set/);
    expect(() => assertTestDatabaseUrl("not a url")).toThrow(/not a valid URL/);
  });
});
