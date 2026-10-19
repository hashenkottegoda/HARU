import { describe, expect, it } from "vitest";
import { adminCredentialsSchema } from "./schemas";

describe("adminCredentialsSchema", () => {
  const valid = { name: "Owner", email: " Owner@Example.com ", password: "a".repeat(12) };

  it("accepts a valid admin and lower-cases the email", () => {
    expect(adminCredentialsSchema.parse(valid).email).toBe("owner@example.com");
  });

  it("refuses a NUL character in the name (Postgres text can't hold it)", () => {
    const result = adminCredentialsSchema.safeParse({ ...valid, name: "Own\u0000er" });
    expect(result.success).toBe(false);
  });
});
