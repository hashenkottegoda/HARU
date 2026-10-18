// QA M7 (independent): server-side validation of the draft session schemas against hostile and
// boundary input (ARCH §4.1, §4.9, §9; D-44, D-45). Expected values derived from the plan, not
// from the implementation.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  cancelDraftSchema,
  createDraftSchema,
  sessionFiltersSchema,
  updateDraftSchema,
} from "./schemas";

const V1 = randomUUID();
const V2 = randomUUID();

const item = (overrides: Record<string, unknown> = {}) => ({
  recipeVersionId: V1,
  cookieWeightG: "50",
  cookiesProduced: "12",
  wasteCount: "0",
  ...overrides,
});

const form = (overrides: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  bakedOn: "2026-10-18",
  ovenHours: "1",
  ovenMinutes: "30",
  items: [item()],
  ...overrides,
});

const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  (result.error?.issues ?? []).map((issue) => issue.path.join("."));

describe("createDraftSchema: weight per cookie never goes through a float", () => {
  it.each([
    "1e5",
    "1E2",
    "NaN",
    "Infinity",
    "-5",
    "0",
    "0.0000",
    "12.34567",
    "0x10",
    "1,000",
    "",
    "  ",
    "10000.0001",
    "५०",
  ])("refuses %j", (cookieWeightG) => {
    const result = createDraftSchema.safeParse(form({ items: [item({ cookieWeightG })] }));
    expect(result.success).toBe(false);
    expect(paths(result)).toContain("items.0.cookieWeightG");
  });

  it.each([
    ["0.0001", "0.0001"],
    [" 50 ", "50.0000"],
    ["10000", "10000.0000"],
    ["33.3333", "33.3333"],
    ["0.1", "0.1000"],
  ])("accepts %j as the exact decimal string %j", (cookieWeightG, stored) => {
    const result = createDraftSchema.parse(form({ items: [item({ cookieWeightG })] }));
    expect(result.items[0]?.cookieWeightG).toBe(stored);
  });

  it("refuses a number instead of a string (no JS floats from the client)", () => {
    expect(
      createDraftSchema.safeParse(form({ items: [item({ cookieWeightG: 50.5 })] })).success,
    ).toBe(false);
  });
});

describe("createDraftSchema: counts", () => {
  it.each(["0", "-1", "1.5", "1e3", "NaN", "100001", " ", "abc"])(
    "refuses cookies produced %j",
    (cookiesProduced) => {
      const result = createDraftSchema.safeParse(form({ items: [item({ cookiesProduced })] }));
      expect(paths(result)).toContain("items.0.cookiesProduced");
    },
  );

  it.each(["-1", "1.5", "1e1", "NaN", "abc"])("refuses waste %j", (wasteCount) => {
    const result = createDraftSchema.safeParse(form({ items: [item({ wasteCount })] }));
    expect(paths(result)).toContain("items.0.wasteCount");
  });

  it("allows waste equal to produced (all wasted) and refuses one more", () => {
    expect(
      createDraftSchema.parse(form({ items: [item({ cookiesProduced: "12", wasteCount: "12" })] }))
        .items[0]?.wasteCount,
    ).toBe(12);
    const over = createDraftSchema.safeParse(
      form({ items: [item({ cookiesProduced: "12", wasteCount: "13" })] }),
    );
    expect(paths(over)).toEqual(["items.0.wasteCount"]);
  });

  it("treats an empty or missing waste as 0", () => {
    expect(
      createDraftSchema.parse(form({ items: [item({ wasteCount: "" })] })).items[0]?.wasteCount,
    ).toBe(0);
    const { wasteCount: _omit, ...noWaste } = item();
    expect(createDraftSchema.parse(form({ items: [noWaste] })).items[0]?.wasteCount).toBe(0);
  });

  it("accepts the maximum of 100,000 cookies", () => {
    expect(
      createDraftSchema.parse(form({ items: [item({ cookiesProduced: "100000" })] })).items[0]
        ?.cookiesProduced,
    ).toBe(100000);
  });
});

describe("createDraftSchema: oven time", () => {
  it.each([
    ["0", "0", 0],
    ["1", "30", 90],
    ["0", "45", 45],
    ["24", "0", 1440],
    ["23", "59", 1439],
  ])("%s h %s min is %i minutes", (ovenHours, ovenMinutes, minutes) => {
    expect(createDraftSchema.parse(form({ ovenHours, ovenMinutes })).ovenMinutes).toBe(minutes);
  });

  it.each([
    ["24", "1"],
    ["25", "0"],
    ["0", "60"],
    ["-1", "0"],
    ["1.5", "0"],
    ["", "30"],
    ["1", ""],
    ["1e1", "0"],
  ])("refuses %j h %j min", (ovenHours, ovenMinutes) => {
    expect(createDraftSchema.safeParse(form({ ovenHours, ovenMinutes })).success).toBe(false);
  });
});

describe("createDraftSchema: items", () => {
  it("refuses the same recipe version twice, on the second item", () => {
    const result = createDraftSchema.safeParse(
      form({ items: [item(), item({ cookieWeightG: "70" })] }),
    );
    expect(paths(result)).toEqual(["items.1.recipeVersionId"]);
  });

  it("allows two different versions (e.g. v1 and v2 of one type)", () => {
    expect(
      createDraftSchema.safeParse(form({ items: [item(), item({ recipeVersionId: V2 })] })).success,
    ).toBe(true);
  });

  it("refuses no items, more than 20 items and a non-uuid version", () => {
    expect(createDraftSchema.safeParse(form({ items: [] })).success).toBe(false);
    const many = Array.from({ length: 21 }, () => item({ recipeVersionId: randomUUID() }));
    expect(createDraftSchema.safeParse(form({ items: many })).success).toBe(false);
    expect(createDraftSchema.safeParse(form({ items: many.slice(0, 20) })).success).toBe(true);
    expect(
      paths(createDraftSchema.safeParse(form({ items: [item({ recipeVersionId: "1 OR 1=1" })] }))),
    ).toContain("items.0.recipeVersionId");
  });
});

describe("createDraftSchema: session details", () => {
  it.each([
    "2026-02-30",
    "2026-13-01",
    "1999-12-31",
    "2100-01-01",
    "18/10/2026",
    "",
    "2026-10-18T00:00",
  ])("refuses the date %j", (bakedOn) => {
    expect(paths(createDraftSchema.safeParse(form({ bakedOn })))).toContain("bakedOn");
  });

  it.each(["2000-01-01", "2099-12-31", "2028-02-29"])("accepts the date %j", (bakedOn) => {
    expect(createDraftSchema.parse(form({ bakedOn })).bakedOn).toBe(bakedOn);
  });

  it("bounds temperature (1–400 °C) and preheating (0–1440 min); empty is none", () => {
    expect(createDraftSchema.parse(form({ ovenTemperatureC: "" })).ovenTemperatureC).toBeNull();
    expect(createDraftSchema.parse(form({ ovenTemperatureC: "400" })).ovenTemperatureC).toBe(400);
    expect(createDraftSchema.parse(form({ preheatMinutes: "0" })).preheatMinutes).toBe(0);
    expect(createDraftSchema.parse(form({ preheatMinutes: "1440" })).preheatMinutes).toBe(1440);
    for (const ovenTemperatureC of ["0", "401", "-5", "180.5", "1e2"]) {
      expect(createDraftSchema.safeParse(form({ ovenTemperatureC })).success).toBe(false);
    }
    for (const preheatMinutes of ["1441", "-1", "1.5"]) {
      expect(createDraftSchema.safeParse(form({ preheatMinutes })).success).toBe(false);
    }
  });

  it("trims notes, stores whitespace-only notes as none, and caps them at 1000 characters", () => {
    expect(createDraftSchema.parse(form({ notes: "   " })).notes).toBeNull();
    expect(createDraftSchema.parse(form({ notes: "  hi  " })).notes).toBe("hi");
    expect(createDraftSchema.parse(form({ notes: "x".repeat(1000) })).notes).toHaveLength(1000);
    expect(paths(createDraftSchema.safeParse(form({ notes: "x".repeat(1001) })))).toContain(
      "notes",
    );
  });

  it("needs a uuid form key", () => {
    expect(createDraftSchema.safeParse(form({ idempotencyKey: "abc" })).success).toBe(false);
    expect(createDraftSchema.safeParse(form({ idempotencyKey: undefined })).success).toBe(false);
  });

  it("drops anything the client adds (totals, rate, status)", () => {
    const parsed = createDraftSchema.parse({
      ...form(),
      ovenRateSnapshot: "1",
      ovenCost: "0",
      status: "CONFIRMED",
      lockVersion: 99,
    });
    expect(Object.keys(parsed).sort()).toEqual(
      [
        "bakedOn",
        "idempotencyKey",
        "items",
        "notes",
        "ovenMinutes",
        "ovenTemperatureC",
        "preheatMinutes",
      ].sort(),
    );
    expect(Object.keys(parsed.items[0] ?? {}).sort()).toEqual(
      ["cookieWeightG", "cookiesProduced", "recipeVersionId", "wasteCount"].sort(),
    );
  });
});

describe("updateDraftSchema and cancelDraftSchema: the lock version", () => {
  const update = (lockVersion: unknown) =>
    updateDraftSchema.safeParse({ ...form(), sessionId: randomUUID(), lockVersion });

  it("accepts a whole number ≥ 0 only", () => {
    expect(update(0).success).toBe(true);
    expect(update(7).success).toBe(true);
    for (const bad of [-1, 1.5, "0", null, undefined, Number.NaN, Infinity]) {
      expect(update(bad).success).toBe(false);
      expect(
        cancelDraftSchema.safeParse({ sessionId: randomUUID(), lockVersion: bad }).success,
      ).toBe(false);
    }
  });

  it("needs a uuid session id", () => {
    expect(updateDraftSchema.safeParse({ ...form(), sessionId: "x", lockVersion: 0 }).success).toBe(
      false,
    );
    expect(cancelDraftSchema.safeParse({ sessionId: "", lockVersion: 0 }).success).toBe(false);
  });

  it("validates the same rules as create (waste, duplicate versions)", () => {
    const result = updateDraftSchema.safeParse({
      ...form({ items: [item({ wasteCount: "13" }), item()] }),
      sessionId: randomUUID(),
      lockVersion: 0,
    });
    expect(paths(result).sort()).toEqual(["items.0.wasteCount", "items.1.recipeVersionId"]);
  });
});

describe("sessionFiltersSchema", () => {
  it("falls back to all for bad values and keeps good ones", () => {
    expect(sessionFiltersSchema.parse({ status: "DELETED", from: "2026-02-30", to: "x" })).toEqual({
      status: undefined,
      from: undefined,
      to: undefined,
    });
    expect(sessionFiltersSchema.parse({ status: "CANCELLED", from: "2026-01-01" })).toMatchObject({
      status: "CANCELLED",
      from: "2026-01-01",
    });
    // An array (e.g. ?status=A&status=B) is not a status.
    expect(sessionFiltersSchema.parse({ status: ["DRAFT", "CANCELLED"] }).status).toBeUndefined();
  });
});
