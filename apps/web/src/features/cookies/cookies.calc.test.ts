import { describe, expect, it } from "vitest";
import { SUMMARY_MAX, cookieImageUrl, summarise, toCookieCard } from "./cookies.calc";

const ID = "0190f3a2-6c1e-7b3a-9f00-5a1b2c3d4e5f";

describe("summarise", () => {
  it("keeps a short description as it is, with whitespace tidied", () => {
    expect(summarise("  Golden edges,\n soft middle.  ")).toBe("Golden edges, soft middle.");
  });

  it("returns an empty string when there is no description", () => {
    expect(summarise(null)).toBe("");
    expect(summarise("   ")).toBe("");
  });

  it("cuts a long description at a word boundary and adds an ellipsis", () => {
    const long = `${"chocolate ".repeat(30)}end`;
    const result = summarise(long);
    expect(result.length).toBeLessThanOrEqual(SUMMARY_MAX);
    expect(result.endsWith("chocolate…")).toBe(true);
  });

  it("drops trailing punctuation before the ellipsis", () => {
    expect(summarise("Crunchy, golden, buttery biscuits", 18)).toBe("Crunchy, golden…");
  });

  it("cuts inside a word only when there is no space to cut at", () => {
    expect(summarise("Supercalifragilistic", 6)).toBe("Super…");
  });
});

describe("toCookieCard", () => {
  it("links the photo only when the cookie has one", () => {
    const row = { id: ID, name: "Choco Overload", description: "Rich.", imagePath: "x.webp" };
    expect(toCookieCard(row)).toEqual({
      id: ID,
      name: "Choco Overload",
      summary: "Rich.",
      imageUrl: cookieImageUrl(ID),
    });
    expect(toCookieCard({ ...row, imagePath: null }).imageUrl).toBeNull();
  });

  it("serves photos from a folder URL, like every page of the site", () => {
    expect(cookieImageUrl(ID)).toBe(`/cookies/${ID}/image/`);
  });
});
