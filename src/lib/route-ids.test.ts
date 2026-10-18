import { describe, expect, it } from "vitest";
import { hasMalformedId } from "./route-ids";

const ID = "01a14f16-fa63-754b-a04a-f9a039c5bf2a";

describe("hasMalformedId", () => {
  it.each([
    "/inventory/does-not-exist",
    "/inventory/123",
    "/inventory/x/edit",
    "/inventory/x/stock",
    `/inventory/${ID}/options/nope/edit`,
    `/inventory/nope/options/${ID}/edit`,
    "/inventory/purchases/nope/reverse",
    "/inventory/%E0%A4%A/edit",
    "/recipes/nope",
    "/recipes/nope/edit",
    "/recipes/nope/versions/new",
    `/recipes/${ID}/versions/nope`,
    `/recipes/nope/versions/${ID}`,
    "/calculator/nope",
    "/calculator/nope/print",
    "/baking/nope",
    "/baking/nope/edit",
  ])("flags %s", (path) => {
    expect(hasMalformedId(path)).toBe(true);
  });

  it.each([
    "/",
    "/inventory",
    "/inventory/new",
    "/inventory/purchases/new",
    `/inventory/${ID}`,
    `/inventory/${ID.toUpperCase()}/`,
    `/inventory/${ID}/edit`,
    `/inventory/${ID}/stock`,
    `/inventory/${ID}/options/${ID}/edit`,
    `/inventory/purchases/${ID}/reverse`,
    "/recipes",
    "/recipes/new",
    `/recipes/${ID}`,
    `/recipes/${ID}/edit`,
    `/recipes/${ID}/versions/new`,
    `/recipes/${ID}/versions/${ID}`,
    "/calculator",
    "/calculator/saved",
    "/calculator/print",
    `/calculator/${ID}/print`,
    `/calculator/${ID}`,
    "/baking",
    "/baking/new",
    `/baking/${ID}`,
    `/baking/${ID}/edit`,
    // Not an id route at all: Next's own routing answers 404.
    "/inventory/x/unknown",
    "/settings/x/y",
  ])("leaves %s alone", (path) => {
    expect(hasMalformedId(path)).toBe(false);
  });
});
