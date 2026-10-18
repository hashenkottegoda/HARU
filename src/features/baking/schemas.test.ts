import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  cancelDraftSchema,
  createDraftSchema,
  updateDraftSchema,
  type CreateDraftFormInput,
} from "./schemas";

const V1 = "0199f0a0-0000-7000-8000-000000000001";
const V2 = "0199f0a0-0000-7000-8000-000000000002";
const KEY = "0199f0a0-0000-7000-8000-0000000000aa";

function form(overrides: Partial<CreateDraftFormInput> = {}): CreateDraftFormInput {
  return {
    idempotencyKey: KEY,
    bakedOn: "2026-10-18",
    ovenHours: "1",
    ovenMinutes: "30",
    items: [{ recipeVersionId: V1, cookieWeightG: "50", cookiesProduced: "24", wasteCount: "2" }],
    ...overrides,
  };
}

function errors(input: unknown, schema: z.ZodType = createDraftSchema) {
  const result = schema.safeParse(input);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [i.path.join("."), i.message]));
}

describe("createDraftSchema", () => {
  it("parses the editor's inputs and stores the oven time in minutes", () => {
    expect(createDraftSchema.parse(form({ notes: "  Two trays ", preheatMinutes: "10" }))).toEqual({
      idempotencyKey: KEY,
      bakedOn: "2026-10-18",
      ovenMinutes: 90,
      ovenTemperatureC: null,
      preheatMinutes: 10,
      notes: "Two trays",
      items: [
        { recipeVersionId: V1, cookieWeightG: "50.0000", cookiesProduced: 24, wasteCount: 2 },
      ],
    });
  });

  it("treats empty waste as none, and allows waste equal to cookies produced", () => {
    const items = createDraftSchema.parse(
      form({
        items: [
          { recipeVersionId: V1, cookieWeightG: "50", cookiesProduced: "12", wasteCount: "" },
          { recipeVersionId: V2, cookieWeightG: "50", cookiesProduced: "12", wasteCount: "12" },
        ],
      }),
    ).items;
    expect(items.map((i) => i.wasteCount)).toEqual([0, 12]);
  });

  it("allows no oven time and up to 24 hours", () => {
    expect(createDraftSchema.parse(form({ ovenHours: "0", ovenMinutes: "0" })).ovenMinutes).toBe(0);
    expect(createDraftSchema.parse(form({ ovenHours: "24", ovenMinutes: "0" })).ovenMinutes).toBe(
      1440,
    );
  });

  it.each([
    ["more waste than cookies", { wasteCount: "25" }, "items.0.wasteCount"],
    ["no cookies", { cookiesProduced: "0" }, "items.0.cookiesProduced"],
    ["too many cookies", { cookiesProduced: "100001" }, "items.0.cookiesProduced"],
    ["fractional cookies", { cookiesProduced: "1.5" }, "items.0.cookiesProduced"],
    ["a weight of 0", { cookieWeightG: "0" }, "items.0.cookieWeightG"],
    ["a weight with 5 decimals", { cookieWeightG: "50.00001" }, "items.0.cookieWeightG"],
    ["negative waste", { wasteCount: "-1" }, "items.0.wasteCount"],
    ["no cookie type", { recipeVersionId: "" }, "items.0.recipeVersionId"],
  ])("rejects an item with %s", (_, item, path) => {
    const base = {
      recipeVersionId: V1,
      cookieWeightG: "50",
      cookiesProduced: "24",
      wasteCount: "2",
    };
    expect(errors(form({ items: [{ ...base, ...item }] }))).toHaveProperty(path);
  });

  it.each([
    ["an invalid date", { bakedOn: "2026-02-30" }, "bakedOn"],
    ["a date before 2000", { bakedOn: "1999-12-31" }, "bakedOn"],
    ["60 minutes", { ovenMinutes: "60" }, "ovenMinutes"],
    ["more than 24 hours", { ovenHours: "24", ovenMinutes: "1" }, "ovenHours"],
    ["negative hours", { ovenHours: "-1" }, "ovenHours"],
    ["a temperature of 0", { ovenTemperatureC: "0" }, "ovenTemperatureC"],
    ["a temperature of 401", { ovenTemperatureC: "401" }, "ovenTemperatureC"],
    ["preheating above a day", { preheatMinutes: "1441" }, "preheatMinutes"],
    ["notes over 1000 characters", { notes: "x".repeat(1001) }, "notes"],
    ["no items", { items: [] }, "items"],
    ["a missing form key", { idempotencyKey: "" }, "idempotencyKey"],
  ])("rejects %s", (_, overrides, path) => {
    expect(errors(form(overrides))).toHaveProperty(path);
  });

  it("refuses the same recipe version twice, but takes two versions", () => {
    const item = { recipeVersionId: V1, cookieWeightG: "50", cookiesProduced: "12" };
    expect(errors(form({ items: [item, item] }))).toEqual({
      "items.1.recipeVersionId": "This recipe version is already in the session",
    });
    expect(errors(form({ items: [item, { ...item, recipeVersionId: V2 }] }))).toEqual({});
  });

  it("drops any totals the client sends", () => {
    const parsed = createDraftSchema.parse({ ...form(), ovenCost: "1", ovenRateSnapshot: "1" });
    expect(parsed).not.toHaveProperty("ovenCost");
    expect(parsed).not.toHaveProperty("ovenRateSnapshot");
  });
});

describe("updateDraftSchema and cancelDraftSchema", () => {
  it("need the session and the lock version it was opened on", () => {
    const { idempotencyKey: _, ...fields } = form();
    expect(updateDraftSchema.parse({ ...fields, sessionId: V2, lockVersion: 3 })).toMatchObject({
      sessionId: V2,
      lockVersion: 3,
      ovenMinutes: 90,
    });
    expect(errors({ ...fields, sessionId: V2 }, updateDraftSchema)).toHaveProperty("lockVersion");
    expect(errors({ ...fields, sessionId: "x", lockVersion: 0 }, updateDraftSchema)).toHaveProperty(
      "sessionId",
    );
    expect(cancelDraftSchema.safeParse({ sessionId: V2, lockVersion: -1 }).success).toBe(false);
    expect(cancelDraftSchema.safeParse({ sessionId: V2, lockVersion: 0.5 }).success).toBe(false);
  });
});
