import { describe, expect, it } from "vitest";
import { calculatorInputSchema, calculatorParamsSchema, expectedOvenMinutesField } from "./schemas";

const ID = "0195f0a0-0000-7000-8000-000000000001";

function issues(input: unknown) {
  const result = calculatorInputSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("calculatorInputSchema", () => {
  it("parses cookies as a whole number and the weight to 4 dp", () => {
    expect(calculatorInputSchema.parse({ cookies: " 12 ", cookieWeightG: "70" })).toEqual({
      cookies: 12,
      cookieWeightG: "70.0000",
    });
  });

  it.each([
    ["0", "50", "cookies"],
    ["1.5", "50", "cookies"],
    ["100001", "50", "cookies"],
    ["12", "0", "cookieWeightG"],
    ["12", "10000.0001", "cookieWeightG"],
    ["12", "1.00001", "cookieWeightG"],
    ["12", "", "cookieWeightG"],
  ])("rejects cookies %j × weight %j", (cookies, cookieWeightG, field) => {
    expect(issues({ cookies, cookieWeightG })).toEqual([field]);
  });
});

describe("calculatorParamsSchema", () => {
  it("keeps valid values and drops bad ones", () => {
    expect(
      calculatorParamsSchema.parse({ type: ID, version: "nope", cookies: "12", weight: ["a"] }),
    ).toEqual({ type: ID, version: undefined, cookies: "12", weight: undefined, costs: false });
    expect(calculatorParamsSchema.parse({ costs: "1" }).costs).toBe(true);
    expect(calculatorParamsSchema.parse({ costs: "yes" }).costs).toBe(false);
    expect(calculatorParamsSchema.parse({ cookies: "1".repeat(21) }).cookies).toBeUndefined();
  });
});

describe("expectedOvenMinutesField", () => {
  it("is optional: empty means no oven estimate", () => {
    expect(expectedOvenMinutesField.parse(undefined)).toBeNull();
    expect(expectedOvenMinutesField.parse("  ")).toBeNull();
    expect(expectedOvenMinutesField.parse(" 45 ")).toBe(45);
    expect(expectedOvenMinutesField.parse("0")).toBe(0);
    expect(expectedOvenMinutesField.parse("1440")).toBe(1440);
  });

  it.each(["1441", "1.5", "-1", "45m", "10000"])("rejects %j", (value) => {
    expect(expectedOvenMinutesField.safeParse(value).success).toBe(false);
  });
});
