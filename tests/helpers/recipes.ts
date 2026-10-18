// Integration-test helpers for recipes: valid form inputs that go through the real schemas.
import { randomUUID } from "node:crypto";
import {
  createCookieTypeSchema,
  saveRecipeVersionSchema,
  type CreateCookieTypeFormInput,
  type SaveRecipeVersionFormInput,
} from "@/features/recipes/schemas";

type Line = CreateCookieTypeFormInput["lines"][number];

export function cookieTypeInput(lines: Line[], overrides: Partial<CreateCookieTypeFormInput> = {}) {
  return createCookieTypeSchema.parse({
    idempotencyKey: randomUUID(),
    name: `Cookie ${randomUUID().slice(0, 8)}`,
    standardCookieWeightG: "50",
    expectedYield: "12",
    lines,
    ...overrides,
  });
}

export function versionInput(
  recipeId: string,
  baseVersionId: string,
  lines: Line[],
  overrides: Partial<SaveRecipeVersionFormInput> = {},
) {
  return saveRecipeVersionSchema.parse({
    idempotencyKey: randomUUID(),
    recipeId,
    baseVersionId,
    standardCookieWeightG: "50",
    expectedYield: "12",
    lines,
    ...overrides,
  });
}
