// QA M8 (independent): server-side validation of the confirm, reverse and duplicate inputs
// (CLAUDE.md security rules). Only edges not already covered by confirm.test.ts.
import { describe, expect, it } from "vitest";
import { confirmSessionSchema, duplicateSessionSchema, reverseSessionSchema } from "./schemas";

const id = "0199f2a0-0000-7000-8000-000000000001";

describe("QA8 confirm/reverse/duplicate schemas", () => {
  it("refuses a lock version that isn't a whole number ≥ 0, and an id that isn't a UUID", () => {
    for (const lockVersion of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "0", null]) {
      expect(confirmSessionSchema.safeParse({ sessionId: id, lockVersion }).success).toBe(false);
    }
    for (const sessionId of ["", "1", "../etc", `${id} `, 42]) {
      expect(confirmSessionSchema.safeParse({ sessionId, lockVersion: 0 }).success).toBe(false);
      expect(duplicateSessionSchema.safeParse({ sessionId }).success).toBe(false);
    }
  });

  it("drops client-sent totals instead of trusting them", () => {
    const parsed = confirmSessionSchema.parse({ sessionId: id, lockVersion: 0, totalCost: "1" });
    expect(parsed).toEqual({ sessionId: id, lockVersion: 0 });
  });

  it("takes a 500-character reason, refuses 501 characters and a NUL character", () => {
    expect(reverseSessionSchema.safeParse({ sessionId: id, reason: "a".repeat(500) }).success).toBe(
      true,
    );
    expect(reverseSessionSchema.safeParse({ sessionId: id, reason: "a".repeat(501) }).success).toBe(
      false,
    );
    expect(reverseSessionSchema.safeParse({ sessionId: id, reason: "bad\u0000tray" }).success).toBe(
      false,
    );
    expect(reverseSessionSchema.safeParse({ sessionId: id, reason: "\n\t " }).success).toBe(false);
    expect(reverseSessionSchema.parse({ sessionId: id, reason: "Wrong\n\ntray" }).reason).toBe(
      "Wrong tray",
    );
  });
});
