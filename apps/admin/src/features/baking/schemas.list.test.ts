import { describe, expect, it } from "vitest";
import { sessionFiltersSchema } from "./schemas";

describe("sessionFiltersSchema", () => {
  it("keeps valid filters", () => {
    expect(
      sessionFiltersSchema.parse({ status: "DRAFT", from: "2026-10-01", to: "2026-10-18" }),
    ).toEqual({ status: "DRAFT", from: "2026-10-01", to: "2026-10-18" });
  });

  it("falls back to all for bad or missing values", () => {
    expect(sessionFiltersSchema.parse({ status: "draft", from: "2026-02-30", to: ["x"] })).toEqual(
      {},
    );
    expect(sessionFiltersSchema.parse({})).toEqual({});
  });
});
