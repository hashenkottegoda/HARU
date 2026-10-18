import { describe, expect, it } from "vitest";
import { ok } from "./action-result";
import { DomainError, catchDomainError } from "./domain-error";

describe("DomainError", () => {
  it("becomes a failed ActionResult", async () => {
    const result = await catchDomainError(async () => {
      throw new DomainError("INSUFFICIENT_STOCK", "Only 5 g in stock.", { qty: ["Only 5 g"] });
    });
    expect(result).toEqual({
      ok: false,
      code: "INSUFFICIENT_STOCK",
      message: "Only 5 g in stock.",
      fieldErrors: { qty: ["Only 5 g"] },
    });
  });

  it("passes successful results through", async () => {
    expect(await catchDomainError(async () => ok(1))).toEqual({ ok: true, data: 1 });
  });

  it("rethrows unexpected errors", async () => {
    await expect(
      catchDomainError(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });
});
