import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fail, ok, validationFailed } from "./action-result";

describe("ActionResult helpers", () => {
  it("wraps data in a success result", () => {
    expect(ok({ id: "1" })).toEqual({ ok: true, data: { id: "1" } });
  });

  it("builds a failure without fieldErrors unless given", () => {
    expect(fail("NOT_FOUND", "Missing")).toEqual({
      ok: false,
      code: "NOT_FOUND",
      message: "Missing",
    });
    expect(fail("X", "y", { a: ["b"] })).toEqual({
      ok: false,
      code: "X",
      message: "y",
      fieldErrors: { a: ["b"] },
    });
  });

  it("turns a Zod error into per-field messages", () => {
    const schema = z.object({ name: z.string().min(1, "Enter a name"), age: z.number() });
    const parsed = schema.safeParse({ name: "" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const result = validationFailed(parsed.error);
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(result.ok === false && result.fieldErrors).toEqual({
      name: ["Enter a name"],
      age: [expect.any(String)],
    });
  });

  it("keys nested fields by their full path and skips form-level issues", () => {
    const schema = z.object({
      lines: z.array(z.object({ qty: z.string().min(1, "Enter a quantity") })),
    });
    const nested = schema.safeParse({ lines: [{ qty: "1" }, { qty: "" }] });
    if (nested.success) throw new Error("expected a failure");
    expect(validationFailed(nested.error)).toEqual({
      ok: false,
      code: "VALIDATION",
      message: "Check the highlighted fields and try again.",
      fieldErrors: { "lines.1.qty": ["Enter a quantity"] },
    });
    const formLevel = schema.refine(() => false, "Whole form").safeParse({ lines: [] });
    if (formLevel.success) throw new Error("expected a failure");
    expect(validationFailed(formLevel.error)).toMatchObject({ fieldErrors: {} });
  });
});
